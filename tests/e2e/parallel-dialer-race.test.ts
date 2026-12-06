import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import twilio from 'twilio';
import { FakeStore, FakeTwilio, SESSION, sid } from '../support/parallel-fake';

/**
 * End-to-end Power3 race over the real signed-webhook handlers: Twilio-signed
 * form posts → signature check → race engine → TwiML, with an in-memory store
 * and a fake Twilio client. No database, no network, no calls.
 * The auth token here is a fixed fake used only inside this test process.
 */
const FAKE_TOKEN = 'e2e-fake-auth-token-not-a-secret';
const BASE = 'https://parallel-e2e.example.test';
type Handlers = typeof import('../../src/lib/command-crm/dialer/parallel-webhooks');
let h: Handlers;

before(async () => {
  process.env.TWILIO_AUTH_TOKEN = FAKE_TOKEN;
  process.env.PUBLIC_BASE_URL = BASE;
  h = await import('../../src/lib/command-crm/dialer/parallel-webhooks');
});

function signed(path: string, params: Record<string, string>, token = FAKE_TOKEN) {
  const url = `${BASE}${path}`;
  const signature = twilio.getExpectedTwilioSignature(token, url, params);
  return new Request(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': signature }, body: new URLSearchParams(params) });
}

function world(enabled = true) {
  const store = new FakeStore();
  const tel = new FakeTwilio();
  store.addLead(1); store.addLead(2); store.addLead(3);
  return { store, tel, deps: () => ({ store, tel, base: BASE, enabled }) };
}

test('race e2e: first human wins and joins the agent conference, other legs are cancelled, pop is pushed', async () => {
  const { store, tel, deps } = world();
  const res = await h.handleParallelAnswer(signed('/api/twilio/voice/parallel/answer?batch=0', { CallSid: sid(2), CallStatus: 'in-progress' }), deps);
  const twiml = await res.response.text();
  assert.match(twiml, new RegExp(`<Conference[^>]*>cmd-${SESSION}</Conference>`));
  assert.doesNotMatch(twiml, /<Say|<Number/);
  await res.afterWork!();
  assert.deepEqual(tel.ended.sort(), [sid(1), sid(3)]);
  assert.equal(tel.messages[0].content.entryId, 'entry-2');
  // Twilio then reports the cancelled legs.
  for (const n of [1, 3]) {
    const s = await h.handleParallelStatus(signed('/api/twilio/voice/parallel/status', { CallSid: sid(n), CallStatus: 'canceled' }), deps);
    assert.equal(((await s.response.json()) as { result: string }).result, 'requeued');
  }
  assert.equal(store.attempts.get(sid(2))!.outcome, 'bridged');
});

test('race e2e: two humans answer at the same moment → one bridged, one hears the abandonment message within the same response', async () => {
  const { store, deps } = world();
  const started = Date.now();
  const [a, b] = await Promise.all([
    h.handleParallelAnswer(signed('/api/twilio/voice/parallel/answer?batch=0', { CallSid: sid(1) }), deps),
    h.handleParallelAnswer(signed('/api/twilio/voice/parallel/answer?batch=0', { CallSid: sid(3) }), deps),
  ]);
  const elapsed = Date.now() - started;
  const bodies = [await a.response.text(), await b.response.text()];
  const joins = bodies.filter((x) => /<Conference/.test(x));
  const harbors = bodies.filter((x) => /<Gather/.test(x));
  assert.equal(joins.length, 1);
  assert.equal(harbors.length, 1);
  assert.match(harbors[0], /Upline A I/);
  assert.match(harbors[0], /9 1 6, 2 4 9, 0 8 4 9/);
  assert.match(harbors[0], /press 9/);
  assert.match(harbors[0], /<Hangup\/>/);
  assert.ok(elapsed < 2000, `answer TwiML must be returned well within 2s (took ${elapsed}ms)`);
  const outcomes = [store.attempts.get(sid(1))!.outcome, store.attempts.get(sid(3))!.outcome].sort();
  assert.deepEqual(outcomes, ['abandoned', 'bridged']);
  // The abandoned caller presses 9 → suppressed.
  const loser = store.attempts.get(sid(1))!.outcome === 'abandoned' ? sid(1) : sid(3);
  const opt = await h.handleParallelOptOut(signed('/api/twilio/voice/parallel/optout', { CallSid: loser, Digits: '9' }), deps);
  assert.match(await opt.response.text(), /do not call list/);
  assert.equal(store.suppressed.length, 1);
});

test('AMD e2e: machine on the connected leg is hung up and marked voicemail (No answer/VM)', async () => {
  const { store, tel, deps } = world();
  await h.handleParallelAnswer(signed('/api/twilio/voice/parallel/answer?batch=0', { CallSid: sid(1) }), deps);
  const amd = await h.handleParallelAmd(signed('/api/twilio/voice/parallel/amd', { CallSid: sid(1), AnsweredBy: 'machine_end_beep' }), deps);
  assert.equal(((await amd.response.json()) as { outcome: string }).outcome, 'machine_hangup');
  assert.ok(tel.ended.includes(sid(1)));
  assert.equal(store.attempts.get(sid(1))!.disposition, 'voicemail');
  assert.equal(store.lines.get(1)!.state, 'voicemail');
});

test('flag off e2e: a signed answer never bridges (person hears the message), and unsigned / wrongly signed webhooks are refused', async () => {
  const { store, deps } = world(false);
  const off = await h.handleParallelAnswer(signed('/api/twilio/voice/parallel/answer?batch=0', { CallSid: sid(1) }), deps);
  const body = await off.response.text();
  assert.doesNotMatch(body, /<Conference|<Dial/);
  assert.match(body, /<Gather/);
  assert.equal(store.session.batchCount, 0);
  const forged = await h.handleParallelAnswer(signed('/api/twilio/voice/parallel/answer?batch=0', { CallSid: sid(1) }, 'wrong-token'), deps);
  assert.equal(forged.response.status, 403);
  const tampered = signed('/api/twilio/voice/parallel/answer?batch=0', { CallSid: sid(1) });
  const moved = new Request(`${BASE}/api/twilio/voice/parallel/answer?batch=5`, { method: 'POST', headers: tampered.headers, body: await tampered.text() });
  assert.equal((await h.handleParallelAnswer(moved, deps)).response.status, 403, 'the batch query is covered by the signature');
  const unsigned = new Request(`${BASE}/api/twilio/voice/parallel/amd`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ CallSid: sid(1), AnsweredBy: 'machine_start' }) });
  assert.equal((await h.handleParallelAmd(unsigned, deps)).response.status, 403);
});

test('agent leaves → conference end pauses the session and cancels ringing legs', async () => {
  const { store, tel } = world();
  let paused = '';
  const deps = () => ({ store, tel, base: BASE, enabled: true, async pauseSession(id: string) { paused = id; store.session.status = 'paused'; } });
  const res = await h.handleParallelConference(signed('/api/twilio/voice/parallel/conference', { FriendlyName: `cmd-${SESSION}`, StatusCallbackEvent: 'conference-end' }), deps);
  await res.afterWork!();
  assert.equal(paused, SESSION);
  assert.deepEqual(tel.ended.sort(), [sid(1), sid(2), sid(3)]);
  // A lead answering after that hears the message instead of an empty conference.
  const late = await h.handleParallelAnswer(signed('/api/twilio/voice/parallel/answer?batch=0', { CallSid: sid(2) }), () => ({ store, tel, base: BASE, enabled: true }));
  assert.match(await late.response.text(), /<Gather/);
});
