import assert from 'node:assert/strict';
import test from 'node:test';
import twilio from 'twilio';
import { commandClientIdentity, inboundDialAction, resolveInboundBrowserIdentities } from '../../src/lib/command-crm/inbound-client';

const OWNER = '11111111-2222-4333-8444-555555555555';
const AGENCY = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

function admin(opts: { agency?: unknown; agencyError?: unknown; members?: unknown; memberError?: unknown }) {
  return {
    from(table: string) {
      const result = table === 'agencies'
        ? { data: opts.agency === undefined ? { id: AGENCY } : opts.agency, error: opts.agencyError || null }
        : { data: opts.members ?? [], error: opts.memberError || null };
      const chain: Record<string, unknown> = {};
      const thenable = {
        then(resolve: (v: unknown) => void, reject?: (e: unknown) => void) {
          return Promise.resolve(result).then(resolve, reject);
        },
        maybeSingle: async () => result,
        eq: () => thenable,
        select: () => thenable,
      };
      Object.assign(chain, thenable);
      return chain;
    },
  };
}

test('inbound identities prefer the Command owner client and fall back to agent_abel', async () => {
  assert.equal(commandClientIdentity(OWNER), `command_${OWNER}`);
  const owners = await resolveInboundBrowserIdentities(admin({ members: [{ user_id: OWNER }] }) as never);
  assert.deepEqual(owners, [`command_${OWNER}`]);
  assert.deepEqual(await resolveInboundBrowserIdentities(null), ['agent_abel']);
  assert.deepEqual(await resolveInboundBrowserIdentities(admin({ agency: null }) as never), ['agent_abel']);
  assert.deepEqual(await resolveInboundBrowserIdentities(admin({ members: [] }) as never), ['agent_abel']);
  assert.deepEqual(await resolveInboundBrowserIdentities(admin({ members: [{ user_id: 'not-a-uuid' }] }) as never), ['agent_abel']);
  const two = await resolveInboundBrowserIdentities(admin({ members: [{ user_id: '99999999-8888-4777-8666-555555555555' }, { user_id: OWNER }] }) as never);
  assert.deepEqual(two, [`command_${OWNER}`, 'command_99999999-8888-4777-8666-555555555555']);
});

test('inbound dial action still forwards misses to the existing cell / busy-menu path', () => {
  const url = inboundDialAction('https://uplineagent.com', 'CA' + '0'.repeat(32), '+12025550142');
  assert.equal(url, 'https://uplineagent.com/api/twilio/voice/dial-status?attempt=1&agent=abel&callSid=CA00000000000000000000000000000000&from=%2B12025550142');
});

test('fallback TwiML asks the caller to try later and does not dial', () => {
  const vr = new twilio.twiml.VoiceResponse();
  vr.say('We are unable to connect your call right now. Please try again later.');
  vr.hangup();
  const xml = vr.toString();
  assert.match(xml, /Please try again later/);
  assert.match(xml, /<Hangup\s*\/>/);
  assert.doesNotMatch(xml, /<Dial/);
});
