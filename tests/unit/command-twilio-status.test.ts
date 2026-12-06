import assert from 'node:assert/strict';
import test from 'node:test';
import { commandTwilioStatus, twilioCallerId, twilioLiveDialingEnabled, LIVE_DIALING_DISABLED } from '../../src/lib/command-crm/twilio-status';

const base = {
  TWILIO_ACCOUNT_SID: 'AC-test',
  TWILIO_AUTH_TOKEN: 'auth-test',
  TWILIO_API_KEY_SID: 'SK-test',
  TWILIO_API_KEY_SECRET: 'secret-test',
  TWILIO_TWIML_APP_SID: 'AP-test',
  TWILIO_CALLER_ID: '+15005550006',
};

test('caller ID prefers TWILIO_CALLER_ID and falls back to TWILIO_SMS_FROM', () => {
  assert.equal(twilioCallerId({ TWILIO_CALLER_ID: '+15005550006', TWILIO_SMS_FROM: '+15005550001' }), '+15005550006');
  assert.equal(twilioCallerId({ TWILIO_SMS_FROM: '+15005550001' }), '+15005550001');
  assert.equal(twilioCallerId({ TWILIO_CALLER_ID: '  ', TWILIO_SMS_FROM: '+15005550001' }), '+15005550001');
  assert.equal(twilioCallerId({}), '');
});

test('configured needs every Twilio var plus a caller ID; live dialing stays off without both flags', () => {
  assert.deepEqual(commandTwilioStatus(base), { configured: true, liveDialing: false, parallelDialing: false });
  assert.deepEqual(commandTwilioStatus({ ...base, TWILIO_CALLER_ID: undefined, TWILIO_SMS_FROM: '+15005550001' }), { configured: true, liveDialing: false, parallelDialing: false });
  for (const name of Object.keys(base)) {
    assert.equal(commandTwilioStatus({ ...base, [name]: '' }).configured, false, name);
  }
  assert.equal(twilioLiveDialingEnabled({ ...base, COMMAND_LIVE_DIALING_ENABLED: 'true' }), false);
  assert.equal(twilioLiveDialingEnabled({ ...base, COMMAND_DIALER_PROVIDER: 'twilio' }), false);
  assert.equal(twilioLiveDialingEnabled({ ...base, COMMAND_DIALER_PROVIDER: 'twilio', COMMAND_LIVE_DIALING_ENABLED: '1' }), false);
  assert.equal(twilioLiveDialingEnabled({ COMMAND_DIALER_PROVIDER: 'twilio', COMMAND_LIVE_DIALING_ENABLED: 'true' }), false);
  assert.equal(twilioLiveDialingEnabled({ ...base, COMMAND_DIALER_PROVIDER: 'twilio', COMMAND_LIVE_DIALING_ENABLED: 'true' }), true);
});

test('status exposes booleans only, never values', () => {
  const status = commandTwilioStatus({ ...base, COMMAND_DIALER_PROVIDER: 'twilio', COMMAND_LIVE_DIALING_ENABLED: 'true' });
  assert.deepEqual(Object.keys(status).sort(), ['configured', 'liveDialing', 'parallelDialing']);
  for (const value of Object.values(status)) assert.equal(typeof value, 'boolean');
  const json = JSON.stringify(status);
  for (const secret of Object.values(base)) assert.equal(json.includes(secret), false);
  assert.equal(LIVE_DIALING_DISABLED.error, 'LIVE_DIALING_DISABLED');
});

test('parallel dialing needs live dialing AND COMMAND_PARALLEL_DIALING_ENABLED=true (default off)', () => {
  const live = { ...base, COMMAND_DIALER_PROVIDER: 'twilio', COMMAND_LIVE_DIALING_ENABLED: 'true' };
  assert.equal(commandTwilioStatus(live).parallelDialing, false);
  assert.equal(commandTwilioStatus({ ...live, COMMAND_PARALLEL_DIALING_ENABLED: '1' }).parallelDialing, false);
  assert.equal(commandTwilioStatus({ ...base, COMMAND_PARALLEL_DIALING_ENABLED: 'true' }).parallelDialing, false);
  assert.equal(commandTwilioStatus({ ...live, COMMAND_PARALLEL_DIALING_ENABLED: 'true' }).parallelDialing, true);
  // Single-line live dialing is unchanged by the parallel flag.
  assert.equal(commandTwilioStatus({ ...live, COMMAND_PARALLEL_DIALING_ENABLED: 'true' }).liveDialing, true);
  assert.equal(commandTwilioStatus(live).liveDialing, true);
});
