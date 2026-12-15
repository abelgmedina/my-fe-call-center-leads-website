import assert from 'node:assert/strict';
import test from 'node:test';
import {
  asUuid, commandUserFromClient, guardLiveEntry, liveDialTwiml, liveRefusalTwiml, liveStatusEffect, parseLiveDialParams, refusalMessage,
  type LiveGuardInput,
} from '../../src/lib/command-crm/dialer/live';
import { commandTwilioStatus, twilioCallerId } from '../../src/lib/command-crm/twilio-status';

const USER = '11111111-2222-4333-8444-555555555555';
const SESSION = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const ENTRY = '99999999-8888-4777-8666-555555555555';
// Wednesday 2026-12-02 12:00 PST = 20:00Z, inside 8am–9pm for California.
const NOON_PT = new Date('2026-12-02T20:00:00Z');
const NIGHT_PT = new Date('2026-12-03T07:00:00Z'); // 11pm PST

const consent = { source: 'FB Instant Form', timestamp: '2026-12-01T10:00:00Z', text: 'I agree to be called', url: null };
function input(overrides: Partial<LiveGuardInput> = {}): LiveGuardInput {
  return {
    list: { mode: 'power3', max_daily_attempts: 3, max_total_attempts: 6, min_attempt_gap_minutes: 240 },
    entry: { id: ENTRY, attempts: 0, last_disposition: null },
    lead: { profile: { state_or_region: 'CA', postal_code: '95814' }, consent, rawPhone: '+12025550142' },
    pastAttempts: [],
    suppressedPhones: new Set<string>(),
    now: NOON_PT,
    ...overrides,
  };
}

test('only a Command browser identity can start a live dial', () => {
  assert.equal(commandUserFromClient(`client:command_${USER}`), USER);
  assert.equal(commandUserFromClient('client:agent_abel'), null);
  assert.equal(commandUserFromClient(`command_${USER}`), null);
  assert.equal(commandUserFromClient('+12025550142'), null);
  assert.equal(commandUserFromClient(undefined), null);
  assert.equal(commandUserFromClient('client:command_not-a-uuid-at-all-not-a-uuid-xxxxxx'), null);
});

test('dial parameters need a session and entry id; a destination number is never read', () => {
  const ok = parseLiveDialParams(new URLSearchParams({ sessionId: SESSION, entryId: ENTRY, To: '+19995550100' }));
  assert.deepEqual(ok, { sessionId: SESSION, entryId: ENTRY });
  assert.equal(parseLiveDialParams(new URLSearchParams({ To: '+12025550142' })), null);
  assert.equal(parseLiveDialParams(new URLSearchParams({ sessionId: 'x', entryId: ENTRY })), null);
  assert.equal(asUuid(`${SESSION}; drop table`), null);
});

test('guard allows a consented lead inside the calling window and normalizes the phone', () => {
  const result = guardLiveEntry(input());
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.phone, '+12025550142');
});

test('guard refuses: no consent, DNC, outside hours, daily cap, total cap, closed, bad phone, unknown zone', () => {
  const reason = (r: ReturnType<typeof guardLiveEntry>) => (r.ok ? 'ok' : r.decision.reason);
  assert.equal(reason(guardLiveEntry(input({ lead: { profile: { state_or_region: 'CA' }, consent: null, rawPhone: '+12025550142' } }))), 'consent_required');
  assert.equal(reason(guardLiveEntry(input({ suppressedPhones: new Set(['+12025550142']) }))), 'suppressed');
  assert.equal(reason(guardLiveEntry(input({ now: NIGHT_PT }))), 'outside_calling_window');
  const today = ['2026-12-02T17:00:00Z', '2026-12-02T18:00:00Z', '2026-12-02T19:00:00Z'];
  assert.equal(reason(guardLiveEntry(input({ pastAttempts: [...today].reverse(), now: new Date('2026-12-02T23:30:00Z') }))), 'daily_attempt_limit');
  assert.equal(reason(guardLiveEntry(input({ entry: { id: ENTRY, attempts: 6, last_disposition: null } }))), 'total_attempt_limit');
  assert.equal(reason(guardLiveEntry(input({ entry: { id: ENTRY, attempts: 1, last_disposition: 'dnc' } }))), 'terminal_disposition');
  assert.equal(reason(guardLiveEntry(input({ lead: { profile: { state_or_region: 'CA' }, consent, rawPhone: 'not a phone' } }))), 'invalid_phone');
  assert.equal(reason(guardLiveEntry(input({ lead: undefined }))), 'invalid_phone');
  assert.equal(reason(guardLiveEntry(input({ lead: { profile: {}, consent, rawPhone: '+19995550100' } }))), 'timezone_unknown');
});

test('a manual list asks for acknowledgement when consent is missing, a power list never does', () => {
  const noConsent = { profile: { state_or_region: 'CA' }, consent: null, rawPhone: '+12025550142' };
  const manual = guardLiveEntry(input({ list: { mode: 'manual', max_daily_attempts: 3, max_total_attempts: 6, min_attempt_gap_minutes: 240 }, lead: noConsent }));
  assert.equal(manual.ok ? 'ok' : manual.decision.action, 'acknowledge');
  const acked = guardLiveEntry(input({ list: { mode: 'manual', max_daily_attempts: 3, max_total_attempts: 6, min_attempt_gap_minutes: 240 }, lead: noConsent, manualAcknowledged: true }));
  assert.equal(acked.ok, true);
  const power = guardLiveEntry(input({ lead: noConsent, manualAcknowledged: true }));
  assert.equal(power.ok, false);
  if (!power.ok) assert.equal(refusalMessage(power.decision), 'No consent on file');
});

test('Twilio leg statuses map to attempt outcomes; unanswered calls release the lead', () => {
  assert.deepEqual(liveStatusEffect('ringing', false)?.phase, 'ringing');
  const answered = liveStatusEffect('in-progress', false);
  assert.equal(answered?.outcome, 'bridged');
  assert.equal(answered?.autoDisposition, null);
  assert.equal(liveStatusEffect('completed', true)?.autoDisposition, null);
  assert.equal(liveStatusEffect('completed', false)?.autoDisposition, 'no_answer');
  assert.equal(liveStatusEffect('busy', false)?.autoDisposition, 'busy');
  assert.equal(liveStatusEffect('no-answer', false)?.autoDisposition, 'no_answer');
  assert.equal(liveStatusEffect('failed', false)?.outcome, 'failed');
  assert.equal(liveStatusEffect('canceled', false)?.autoDisposition, 'no_answer');
  assert.equal(liveStatusEffect('mystery', false), null);
  assert.equal(liveStatusEffect(undefined, false), null);
});

test('dial TwiML dials only the lead number with caller ID, no recording, and status events', () => {
  const xml = liveDialTwiml({ callerId: '+12025550100', phone: '+12025550142', statusUrl: 'https://example.test/api/twilio/voice/command-status' });
  assert.match(xml, /<Dial[^>]*callerId="\+12025550100"/);
  assert.match(xml, /answerOnBridge="true"/);
  assert.match(xml, /<Number[^>]*statusCallback="https:\/\/example\.test\/api\/twilio\/voice\/command-status"/);
  assert.match(xml, /statusCallbackEvent="initiated ringing answered completed"/);
  assert.match(xml, />\+12025550142<\/Number>/);
  assert.doesNotMatch(xml, /record/i);
  const refusal = liveRefusalTwiml('Not dialing. No consent on file.');
  assert.match(refusal, /<Say>Not dialing\. No consent on file\.<\/Say>/);
  assert.match(refusal, /<Hangup\/>/);
  assert.doesNotMatch(refusal, /<Dial/);
});

test('live dialing needs the provider flag AND the enable flag AND full Twilio configuration; caller ID comes from TWILIO_CALLER_ID', () => {
  const base = {
    TWILIO_ACCOUNT_SID: 'ACx', TWILIO_AUTH_TOKEN: 'x', TWILIO_API_KEY_SID: 'SKx', TWILIO_API_KEY_SECRET: 'x', TWILIO_TWIML_APP_SID: 'APx', TWILIO_CALLER_ID: '+12025550100',
  };
  assert.deepEqual(commandTwilioStatus(base), { configured: true, liveDialing: false, parallelDialing: false });
  assert.equal(commandTwilioStatus({ ...base, COMMAND_DIALER_PROVIDER: 'twilio' }).liveDialing, false);
  assert.equal(commandTwilioStatus({ ...base, COMMAND_LIVE_DIALING_ENABLED: 'true' }).liveDialing, false);
  assert.equal(commandTwilioStatus({ ...base, COMMAND_DIALER_PROVIDER: 'twilio', COMMAND_LIVE_DIALING_ENABLED: 'true' }).liveDialing, true);
  assert.equal(commandTwilioStatus({ COMMAND_DIALER_PROVIDER: 'twilio', COMMAND_LIVE_DIALING_ENABLED: 'true' }).liveDialing, false);
  assert.equal(twilioCallerId({ TWILIO_CALLER_ID: ' +12025550100 ', TWILIO_SMS_FROM: '+12025550111' }), '+12025550100');
});

import { liveScreenPopStatus } from '../../src/lib/command-crm/dialer/live-pop';

test('screen pop status is immediate from the claim or Voice SDK, and never waits on a poll', () => {
  // Claimed / connect started: show the card as Dialing… right away.
  assert.equal(liveScreenPopStatus('dialing', 'dialing'), 'Dialing…');
  assert.equal(liveScreenPopStatus('dialing', 'idle'), 'Dialing…');
  assert.equal(liveScreenPopStatus(null, 'dialing'), 'Dialing…');
  assert.equal(liveScreenPopStatus('ringing', 'dialing'), 'Ringing');
  assert.equal(liveScreenPopStatus(null, 'ringing'), 'Ringing');
  // Connected on Voice SDK accept even if the line has not been polled yet.
  assert.equal(liveScreenPopStatus('connected', 'dialing'), 'Connected');
  assert.equal(liveScreenPopStatus('connected', 'ringing'), 'Connected');
  // Or on the first bridged status, without a local accept event.
  assert.equal(liveScreenPopStatus('ringing', 'bridged'), 'Connected');
  assert.equal(liveScreenPopStatus(null, 'bridged'), 'Connected');
  // After a miss, hide the card.
  assert.equal(liveScreenPopStatus('dialing', 'no_answer'), null);
  assert.equal(liveScreenPopStatus('ringing', 'busy'), null);
  assert.equal(liveScreenPopStatus(null, 'idle'), null);
});

import { lineBlocksNext } from '../../src/lib/command-crm/dialer/live-pop';

test('a line that ended unanswered no longer blocks dialing the next lead', () => {
  assert.equal(lineBlocksNext(null), false);
  assert.equal(lineBlocksNext({ entry_id: null, state: 'dialing' }), false);
  assert.equal(lineBlocksNext({ entry_id: 'e', state: 'idle' }), false);
  assert.equal(lineBlocksNext({ entry_id: 'e', state: 'completed' }), false);
  assert.equal(lineBlocksNext({ entry_id: 'e', state: 'no_answer' }), false);
  assert.equal(lineBlocksNext({ entry_id: 'e', state: 'busy' }), false);
  // Still tied up: ringing, connected, or waiting on a disposition.
  assert.equal(lineBlocksNext({ entry_id: 'e', state: 'dialing' }), true);
  assert.equal(lineBlocksNext({ entry_id: 'e', state: 'ringing' }), true);
  assert.equal(lineBlocksNext({ entry_id: 'e', state: 'bridged' }), true);
});
