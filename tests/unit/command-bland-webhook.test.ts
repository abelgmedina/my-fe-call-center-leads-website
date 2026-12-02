import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { type BlandAdmin, BlandWebhookError, handleBlandWebhook, normalizedStatus, parseBlandPayload, verifyBlandSignature } from '../../src/lib/command-crm/bland-webhook';

const env = { NODE_ENV: 'test', VERCEL_ENV: 'preview', UPLINE_COMMAND_SUPABASE_ENABLED: 'true', NEXT_PUBLIC_SUPABASE_URL: 'https://preview.example', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', BLAND_WEBHOOK_SECRET: 'test-secret-not-real' } as NodeJS.ProcessEnv;
const payload = { call_id: 'call-1', inbound: true, from: '(202) 555-0101', to: '+12025550199', call_length: 1.5, started_at: '2026-12-01T18:00:00Z', status: 'completed', recording_url: 'https://example.invalid/recording', transcripts: [{ speaker: 'agent', text: 'Hello' }, { speaker: 'lead', text: 'Hi' }], api_key: 'strip-me', nested: { token: 'strip-me-too', allowed: 'keep' }, metadata: { campaign: 'fictional', call_type: 'inbound' }, summary: 'A fictional summary' };
function signed(raw: string) { return createHmac('sha256', env.BLAND_WEBHOOK_SECRET!).update(raw).digest('hex'); }
function fakeAdmin(matchId: string | null = '00000000-0000-4000-8000-000000000101') {
  const calls: Array<Record<string, unknown>> = []; let previous: Record<string, unknown> | null = null; const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const admin: BlandAdmin = {
    rpc: async (name, args) => { rpcCalls.push({ name, args }); return { data: matchId, error: null }; },
    from(table) {
      if (table !== 'call_logs') throw new Error('contact table must not be scanned');
      return {
        select() { return { eq() { return { maybeSingle: async () => ({ data: previous, error: null }) }; } }; },
        async upsert(row) { previous = { ...previous, ...row, id: '00000000-0000-4000-8000-000000000201' }; calls.push(previous); return { data: null, error: null }; },
      };
    },
  };
  return { calls, rpcCalls, admin };
}

test('accepts raw signed payload and supports JSON stringify fallback', () => { const raw = JSON.stringify(payload); assert.equal(verifyBlandSignature(raw, payload, signed(raw), env.BLAND_WEBHOOK_SECRET!), true); const pretty = JSON.stringify(payload, null, 2); assert.equal(verifyBlandSignature(pretty, payload, signed(JSON.stringify(payload)), env.BLAND_WEBHOOK_SECRET!), true); const tampered = { ...payload, call_id: 'tampered' }; assert.equal(verifyBlandSignature(JSON.stringify(tampered), tampered, signed(raw), env.BLAND_WEBHOOK_SECRET!), false); assert.equal(verifyBlandSignature(raw, payload, 'abcd', env.BLAND_WEBHOOK_SECRET!), false); });
test('maps call payload, strips credential-like fields, and normalizes phone', () => { const call = parseBlandPayload(payload); assert.equal(call.direction, 'inbound'); assert.equal(call.duration_seconds, 90); assert.equal(call.recording_url, 'https://example.invalid/recording'); assert.equal(call.transcript, 'agent: Hello\nlead: Hi'); assert.equal(call.raw_payload.api_key, undefined); assert.equal((call.raw_payload.nested as Record<string, unknown>).token, undefined); assert.equal(parseBlandPayload({ ...payload, from: '1 (202) 555-0101' }).from_number, '+12025550101'); assert.equal(parseBlandPayload({ ...payload, recording_url: 'http://bad.example' }).recording_url, null); });
test('normalizes terminal and non-answer statuses before generic answered states', () => {
  const expected: Record<string, string> = { 'no-answer': 'abandoned', no_answer: 'abandoned', busy: 'busy', failed: 'failed', canceled: 'failed', voicemail: 'voicemail', 'in-progress': 'answered', completed: 'completed' };
  for (const [input, output] of Object.entries(expected)) assert.equal(normalizedStatus(input), output, input);
  for (const input of ['no-answer', 'no_answer', 'busy', 'failed', 'canceled', 'voicemail']) assert.notEqual(normalizedStatus(input), 'answered', input);
});
test('fails closed for preview gate, missing secret, malformed payload, bad json and oversized bodies', async () => { const raw = JSON.stringify(payload); for (const [body, signature, configuration, status] of [[raw, signed(raw), { ...env, VERCEL_ENV: 'production' }, 503], [raw, signed(raw), { ...env, BLAND_WEBHOOK_SECRET: '' }, 503], ['{', signed('{'), env, 400], [JSON.stringify({}), signed(JSON.stringify({})), env, 400], ['x'.repeat(512 * 1024 + 1), null, env, 413]] as const) await assert.rejects(handleBlandWebhook(body, signature, { env: configuration, admin: null }), (error: unknown) => error instanceof BlandWebhookError && error.status === status); });
test('partial retries preserve completed status and merge raw payload instead of replacing it', async () => {
  const fake = fakeAdmin(); const raw = JSON.stringify(payload);
  const first = await handleBlandWebhook(raw, signed(raw), { env, admin: fake.admin, workspaceId: async () => 'workspace-1' });
  assert.deepEqual(first, { ok: true, callLogId: '00000000-0000-4000-8000-000000000201', matched: true });
  const partial = JSON.stringify({ call_id: 'call-1', inbound: true, from: '2025550101' });
  await handleBlandWebhook(partial, signed(partial), { env, admin: fake.admin, workspaceId: async () => 'workspace-1' });
  const saved = fake.calls.at(-1)!;
  assert.equal(saved.status, 'completed');
  assert.equal(saved.summary, 'A fictional summary');
  assert.equal(saved.transcript, 'agent: Hello\nlead: Hi');
  const rawPayload = saved.raw_payload as Record<string, unknown>;
  assert.equal((rawPayload.metadata as Record<string, unknown>).campaign, 'fictional');
  assert.equal(rawPayload.inbound, true);
});
test('uses the service-only normalized phone match RPC and never scans contacts', async () => {
  for (const [matchId, matched] of [['00000000-0000-4000-8000-000000000101', true], [null, false], [null, false]] as const) {
    const fake = fakeAdmin(matchId); const raw = JSON.stringify(payload);
    const response = await handleBlandWebhook(raw, signed(raw), { env, admin: fake.admin, workspaceId: async () => 'workspace-1' });
    assert.equal(response.matched, matched);
    assert.deepEqual(fake.rpcCalls, [{ name: 'command_match_contact_by_phone', args: { p_workspace_id: 'workspace-1', p_phone_e164: '+12025550101' } }]);
  }
});
