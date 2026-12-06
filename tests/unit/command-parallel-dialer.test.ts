import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ABANDON_RATE_LIMIT, SAFE_HARBOR_MESSAGE, abandonStats, classifyAnsweredBy, conferenceName, effectiveParallelLines, onAmdResult, onLeadAnswer,
  onLeadStatus, onOptOut, parallelDialingFlag, slotsToFill,
} from '../../src/lib/command-crm/dialer/parallel';
import { agentConferenceTwiml, leadJoinTwiml, optOutTwiml, safeHarborTwiml } from '../../src/lib/command-crm/dialer/parallel-server';
import { parallelPopEntry, refillKey, shouldAutoRefill } from '../../src/lib/command-crm/dialer/parallel-view';
import { FakeStore, FakeTwilio, SESSION, sid } from '../support/parallel-fake';

test('flag is off unless COMMAND_PARALLEL_DIALING_ENABLED is exactly "true"', () => {
  assert.equal(parallelDialingFlag({}), false);
  assert.equal(parallelDialingFlag({ COMMAND_PARALLEL_DIALING_ENABLED: '1' }), false);
  assert.equal(parallelDialingFlag({ COMMAND_PARALLEL_DIALING_ENABLED: 'TRUE' }), false);
  assert.equal(parallelDialingFlag({ COMMAND_PARALLEL_DIALING_ENABLED: 'true' }), true);
});

test('AMD classification: machines and fax are machines; unknown is never treated as a machine', () => {
  for (const v of ['machine_start', 'machine_end_beep', 'machine_end_silence', 'machine_end_other', 'fax']) assert.equal(classifyAnsweredBy(v), 'machine', v);
  assert.equal(classifyAnsweredBy('human'), 'human');
  assert.equal(classifyAnsweredBy('unknown'), 'unknown');
  assert.equal(classifyAnsweredBy(undefined), 'unknown');
});

test('30-day abandonment rate and automatic drop to 1 line above 3%', () => {
  assert.deepEqual(abandonStats([]), { answered: 0, abandoned: 0, rate: null });
  const s = abandonStats([...Array(97).fill('bridged'), ...Array(3).fill('abandoned'), 'voicemail', 'no_answer']);
  assert.equal(s.answered, 100);
  assert.equal(s.abandoned, 3);
  assert.equal(s.rate, 0.03);
  assert.equal(effectiveParallelLines(3, s), 3, 'exactly 3% keeps 3 lines');
  const over = abandonStats([...Array(96).fill('bridged'), ...Array(4).fill('abandoned')]);
  assert.ok(over.rate! > ABANDON_RATE_LIMIT);
  assert.equal(effectiveParallelLines(3, over), 1);
  assert.equal(effectiveParallelLines(3, abandonStats([])), 3);
  assert.equal(effectiveParallelLines(9, abandonStats([])), 3, 'never more than 3 lines');
});

test('slots: never dial while a lead is bridged; fill up to the effective lines', () => {
  assert.equal(slotsToFill(3, []), 3);
  assert.equal(slotsToFill(3, ['ringing', 'no_answer']), 2);
  assert.equal(slotsToFill(3, ['bridged', 'idle', 'idle']), 0);
  assert.equal(slotsToFill(1, ['ringing']), 0);
  assert.equal(slotsToFill(1, ['completed', 'busy']), 1);
});

test('race: the first human answer joins the agent conference, others are cancelled, the agent gets an instant push', async () => {
  const store = new FakeStore();
  const tel = new FakeTwilio();
  store.addLead(1); store.addLead(2); store.addLead(3);
  const r = await onLeadAnswer(store, tel, sid(2), 0);
  assert.equal(r.action, 'join');
  if (r.action !== 'join') return;
  assert.equal(r.conference, conferenceName(SESSION));
  await r.after();
  assert.deepEqual(tel.ended.sort(), [sid(1), sid(3)]);
  assert.deepEqual(tel.messages, [{ to: sid(999), content: { type: 'bridged', entryId: 'entry-2', line: 2 } }]);
  assert.equal(store.attempts.get(sid(2))!.outcome, 'bridged');
  assert.equal(store.lines.get(2)!.state, 'bridged');
  // The cancelled legs report "canceled": re-queued with no disposition and no penalty gap.
  assert.equal(await onLeadStatus(store, sid(1), 'canceled'), 'requeued');
  assert.deepEqual(store.released.at(-1), { entryId: 'entry-1', how: { requeue: true } });
});

test('race: two simultaneous human answers → exactly one bridged, the other hears the safe-harbor message (abandoned)', async () => {
  const store = new FakeStore();
  const tel = new FakeTwilio();
  store.addLead(1); store.addLead(2); store.addLead(3);
  const [a, b] = await Promise.all([onLeadAnswer(store, tel, sid(1), 0), onLeadAnswer(store, tel, sid(3), 0)]);
  const actions = [a.action, b.action].sort();
  assert.deepEqual(actions, ['join', 'safe_harbor']);
  const loser = a.action === 'safe_harbor' ? a : b;
  if (loser.action !== 'safe_harbor') return;
  assert.equal(loser.message, SAFE_HARBOR_MESSAGE);
  await loser.after();
  const loserSid = a.action === 'safe_harbor' ? sid(1) : sid(3);
  assert.equal(store.attempts.get(loserSid)!.outcome, 'abandoned');
  assert.equal(store.attempts.get(loserSid)!.disposition, 'abandoned');
  assert.equal(store.session.batchCount, 1, 'only one CAS succeeded');
  // A late answer from the same batch also loses.
  assert.equal((await onLeadAnswer(store, tel, sid(2), 0)).action, 'safe_harbor');
});

test('answer after the agent left (session paused) gets the safe-harbor message, never silence', async () => {
  const store = new FakeStore();
  store.addLead(1);
  store.session.status = 'paused';
  assert.equal((await onLeadAnswer(store, new FakeTwilio(), sid(1), 0)).action, 'safe_harbor');
});

test('stale batch number or unknown call is hung up', async () => {
  const store = new FakeStore();
  store.addLead(1);
  assert.equal((await onLeadAnswer(store, new FakeTwilio(), sid(1), 7)).action, 'hangup');
  assert.equal((await onLeadAnswer(store, new FakeTwilio(), sid(55), 0)).action, 'hangup');
});

test('AMD: a machine on the bridged leg is hung up, dispositioned voicemail, and the agent is freed', async () => {
  const store = new FakeStore();
  const tel = new FakeTwilio();
  store.addLead(1);
  await onLeadAnswer(store, tel, sid(1), 0);
  assert.equal(await onAmdResult(store, tel, sid(1), 'machine_start'), 'machine_hangup');
  assert.ok(tel.ended.includes(sid(1)));
  assert.equal(store.attempts.get(sid(1))!.outcome, 'voicemail');
  assert.equal(store.attempts.get(sid(1))!.disposition, 'voicemail');
  assert.equal(store.lines.get(1)!.state, 'voicemail');
  assert.deepEqual(store.released.at(-1), { entryId: 'entry-1', how: { disposition: 'voicemail' } });
  assert.equal(store.calls.get(sid(1))!.answeredBy, 'machine_start');
});

test('AMD: a machine on an abandoned leg is reclassified (does not count as abandonment); human is only noted', async () => {
  const store = new FakeStore();
  const tel = new FakeTwilio();
  store.addLead(1); store.addLead(2);
  await onLeadAnswer(store, tel, sid(1), 0);
  await onLeadAnswer(store, tel, sid(2), 0);
  assert.equal(store.attempts.get(sid(2))!.outcome, 'abandoned');
  assert.equal(await onAmdResult(store, tel, sid(2), 'machine_end_beep'), 'reclassified');
  assert.equal(store.attempts.get(sid(2))!.outcome, 'voicemail');
  assert.equal(await onAmdResult(store, tel, sid(1), 'human'), 'noted');
  assert.equal(store.attempts.get(sid(1))!.outcome, 'bridged');
  const s = abandonStats([...store.attempts.values()].map((a) => a.outcome));
  assert.equal(s.abandoned, 0);
});

test('status: unanswered legs get automatic no-answer / busy; a finished bridged call waits for the agent', async () => {
  const store = new FakeStore();
  store.addLead(1); store.addLead(2); store.addLead(3);
  assert.equal(await onLeadStatus(store, sid(1), 'ringing'), 'ringing');
  assert.equal(store.lines.get(1)!.state, 'ringing');
  assert.equal(await onLeadStatus(store, sid(1), 'no-answer'), 'no_answer');
  assert.equal(await onLeadStatus(store, sid(2), 'busy'), 'busy');
  await onLeadAnswer(store, new FakeTwilio(), sid(3), 0);
  assert.equal(await onLeadStatus(store, sid(3), 'completed', 42), 'final');
  assert.equal(store.lines.get(3)!.state, 'completed');
  assert.equal(store.attempts.get(sid(3))!.disposition, null, 'agent still dispositions');
});

test('a late callback never overwrites a line that was reused for a new call', async () => {
  const store = new FakeStore();
  store.addLead(1);
  const old = store.attempts.get(sid(1))!;
  // Line 1 is reused by a new call before the old cancel callback lands.
  store.lines.set(1, { state: 'dialing', callSid: sid(77) });
  store.attempts.set(sid(77), { ...old, id: 'att-77', callSid: sid(77), entryId: 'entry-77' });
  await onLeadStatus(store, sid(1), 'canceled');
  assert.equal(store.lines.get(1)!.state, 'dialing');
});

test('opt-out: pressing 9 on the safe-harbor message adds the number to suppression; other keys do nothing', async () => {
  const store = new FakeStore();
  store.addLead(1);
  assert.equal(await onOptOut(store, sid(1), '5'), 'ignored');
  assert.equal(await onOptOut(store, sid(1), '9'), 'opted_out');
  assert.deepEqual(store.suppressed, ['+19165550001']);
});

test('TwiML: silent unrecorded conference, safe harbor identifies Upline AI + callback number + press 9', () => {
  const agent = agentConferenceTwiml(SESSION, 'https://example.test/api/twilio/voice/parallel/conference');
  assert.match(agent, /<Conference[^>]*beep="false"/);
  assert.match(agent, /endConferenceOnExit="true"/);
  assert.match(agent, /waitUrl=""/);
  assert.match(agent, /record="do-not-record"/);
  assert.match(agent, new RegExp(`>cmd-${SESSION}</Conference>`));
  const lead = leadJoinTwiml(SESSION);
  assert.match(lead, /record="do-not-record"/);
  assert.doesNotMatch(lead + agent, /<Record|<Number/);
  const harbor = safeHarborTwiml('https://example.test/api/twilio/voice/parallel/optout');
  assert.match(harbor, /<Gather[^>]*numDigits="1"[^>]*action="https:\/\/example.test\/api\/twilio\/voice\/parallel\/optout"/);
  assert.match(harbor, /Upline A I/);
  assert.match(harbor, /9 1 6, 2 4 9, 0 8 4 9/);
  assert.match(harbor, /press 9/);
  assert.match(harbor, /<Hangup\/>/);
  assert.doesNotMatch(harbor, /<Dial|<Record/);
  assert.match(optOutTwiml(true), /do not call list/);
  assert.doesNotMatch(optOutTwiml(false), /<Say/);
});

test('view helpers: pop the bridged lead once; auto-continue refills only when lines are done', () => {
  const lines = [
    { line: 1, state: 'dropped', entryId: 'a' },
    { line: 2, state: 'bridged', entryId: 'b' },
    { line: 3, state: 'no_answer', entryId: 'c' },
  ];
  assert.equal(parallelPopEntry(lines, new Set())?.entryId, 'b');
  assert.equal(parallelPopEntry(lines, new Set(['b'])), null);
  assert.equal(shouldAutoRefill(lines, false), false);
  const done = lines.map((l) => (l.line === 2 ? { ...l, state: 'idle', entryId: null } : l));
  assert.equal(shouldAutoRefill(done, false), true);
  assert.equal(shouldAutoRefill(done, true), false);
  assert.equal(shouldAutoRefill([{ line: 1, state: 'ringing', entryId: 'x' }, { line: 2, state: 'no_answer', entryId: 'y' }], false), false);
  assert.notEqual(refillKey(done), refillKey(lines));
});
