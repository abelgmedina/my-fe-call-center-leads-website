// Imported only by the server route; kept dependency-injectable for unit testing.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { normalizeCommandPhone } from './intake-normalize';

const MAX_BODY_BYTES = 512 * 1024;
const REDACTED_KEY = /(?:authorization|api[_-]?key|token|secret)/i;
const MAX = { callId: 200, short: 240, summary: 20000, transcript: 200000, payload: 250000 };
export class BlandWebhookError extends Error { constructor(public readonly status: number, message: string) { super(message); this.name = 'BlandWebhookError'; } }
export type BlandCallLog = { provider_call_id: string; direction: 'inbound' | 'outbound'; from_number: string | null; to_number: string | null; started_at: string | null; ended_at: string | null; duration_seconds: number | null; answered_by: string | null; status: string; disposition: string | null; summary: string | null; transcript: string | null; recording_url: string | null; transferred_to: string | null; transferred_at: string | null; raw_payload: Record<string, unknown> };
type QueryResult = { data?: unknown; error?: unknown };
type BlandLogQuery = { select(columns: string): { eq(column: string, value: string): { maybeSingle(): Promise<QueryResult> } }; upsert(row: Record<string, unknown>, options: { onConflict: string }): Promise<QueryResult> };
export type BlandAdmin = { from(table: 'call_logs'): BlandLogQuery; rpc(name: string, args: Record<string, unknown>): Promise<QueryResult> };
export type BlandDeps = { env?: NodeJS.ProcessEnv; admin?: BlandAdmin | null; workspaceId?: () => Promise<string> };

function text(value: unknown, max: number) { if (typeof value !== 'string') return null; const trimmed = value.trim(); return trimmed ? trimmed.slice(0, max) : null; }
function record(value: unknown): Record<string, unknown> { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function date(value: unknown) { const raw = text(value, 80); if (!raw) return null; const parsed = new Date(raw); return Number.isNaN(parsed.valueOf()) ? null : parsed.toISOString(); }
function seconds(value: unknown) { const n = typeof value === 'number' ? value : Number(value); return Number.isFinite(n) && n >= 0 ? Math.round(n) : null; }
export function normalizedStatus(value: unknown) {
  const raw = text(value, MAX.short)?.toLowerCase() || 'unknown';
  if (/no[\s_-]?answer|miss/.test(raw)) return 'abandoned';
  if (/busy/.test(raw)) return 'busy';
  if (/fail|error|cancel/.test(raw)) return 'failed';
  if (/voicemail|(?:^|[\s_-])vm(?:$|[\s_-])/.test(raw)) return 'voicemail';
  if (/abandon/.test(raw)) return 'abandoned';
  if (/transfer/.test(raw)) return 'transferred';
  if (/complete|ended|finish/.test(raw)) return 'completed';
  if (/answer|connect|progress/.test(raw)) return 'answered';
  return raw;
}
function sanitize(value: unknown, depth = 0): unknown { if (depth > 8) return null; if (Array.isArray(value)) return value.slice(0, 200).map(item => sanitize(item, depth + 1)); const input = record(value); if (Object.keys(input).length) { const output: Record<string, unknown> = {}; for (const [key, item] of Object.entries(input)) if (!REDACTED_KEY.test(key)) output[key] = sanitize(item, depth + 1); return output; } if (typeof value === 'string') return value.slice(0, MAX.payload); if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value; return null; }

export function verifyBlandSignature(raw: string, parsed: unknown, signature: string | null, secret: string) {
  if (!signature || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const expected = (body: string) => createHmac('sha256', secret).update(body).digest('hex');
  const equal = (candidate: string) => candidate.length === signature.length && timingSafeEqual(Buffer.from(candidate, 'utf8'), Buffer.from(signature, 'utf8'));
  // Bland documents signing the request body, while examples serialize req.body. Support both representations without weakening comparison.
  return equal(expected(raw)) || equal(expected(JSON.stringify(parsed)));
}
export function parseBlandPayload(input: unknown): BlandCallLog {
  const payload = record(input); const callId = text(payload.call_id, MAX.callId); if (!callId) throw new BlandWebhookError(400, 'Invalid call event.');
  const explicit = text(payload.direction, 30)?.toLowerCase(); const direction = explicit === 'inbound' || payload.inbound === true ? 'inbound' : 'outbound';
  const explicitDuration = seconds(payload.duration_seconds); const rawMinutes = typeof payload.call_length === 'number' ? payload.call_length : Number(payload.call_length); const duration = explicitDuration ?? (Number.isFinite(rawMinutes) && rawMinutes >= 0 ? Math.round(rawMinutes * 60) : null);
  const started = date(payload.started_at ?? payload.created_at); const ended = date(payload.end_at ?? payload.ended_at ?? payload.completed_at) || (started && duration !== null ? new Date(new Date(started).valueOf() + duration * 1000).toISOString() : null);
  const transcriptRows = Array.isArray(payload.transcripts) ? payload.transcripts.map(item => { const row = record(item); const speaker = text(row.speaker ?? row.role, 80); const body = text(row.text ?? row.transcript, 4000); return body ? (speaker ? speaker + ': ' : '') + body : ''; }).filter(Boolean) : [];
  const transcript = text(payload.concatenated_transcript, MAX.transcript) || (transcriptRows.length ? transcriptRows.join('\n').slice(0, MAX.transcript) : null); const recording = text(payload.recording_url, 2048);
  return { provider_call_id: callId, direction, from_number: tryPhone(payload.from), to_number: tryPhone(payload.to), started_at: started, ended_at: ended, duration_seconds: duration, answered_by: text(payload.answered_by, 160), status: normalizedStatus(payload.status ?? (payload.completed ? 'completed' : undefined)), disposition: text(payload.disposition_tag ?? payload.disposition, MAX.short), summary: text(payload.summary, MAX.summary), transcript, recording_url: recording?.startsWith('https://') ? recording : null, transferred_to: text(payload.transferred_to, 160), transferred_at: date(payload.transferred_at), raw_payload: sanitize(payload) as Record<string, unknown> };
}
function tryPhone(value: unknown) { try { return normalizeCommandPhone(value); } catch { return null; } }
function nonEmpty(value: unknown) { return value !== null && value !== undefined && value !== ''; }
function deepMergePayload(current: unknown, next: unknown): Record<string, unknown> {
  const output: Record<string, unknown> = { ...record(current) };
  for (const [key, value] of Object.entries(record(next))) {
    if (!nonEmpty(value)) continue;
    if (Object.keys(record(value)).length) output[key] = deepMergePayload(output[key], value);
    else if (!Array.isArray(value) || value.length) output[key] = value;
  }
  return output;
}
function statusRank(status: unknown) {
  switch (String(status || '').toLowerCase()) {
    case 'unknown': return 0;
    case 'answered': return 1;
    case 'completed': case 'transferred': case 'abandoned': case 'busy': case 'failed': case 'voicemail': return 2;
    default: return status ? 1 : 0;
  }
}
function hasProviderDirection(payload: Record<string, unknown>) { return typeof payload.inbound === 'boolean' || typeof payload.direction === 'string'; }
function merged(current: Record<string, unknown> | null, next: BlandCallLog, workspaceId: string, leadId: string | null) {
  const output: Record<string, unknown> = { ...(current || {}) };
  for (const [key, value] of Object.entries(next)) {
    if (key === 'raw_payload') { output.raw_payload = deepMergePayload(current?.raw_payload, value); continue; }
    if (key === 'status') { if (nonEmpty(value) && (statusRank(value) >= statusRank(current?.status)) && !(value === 'unknown' && nonEmpty(current?.status))) output.status = value; continue; }
    if (key === 'direction' && !hasProviderDirection(next.raw_payload)) continue;
    if (nonEmpty(value)) output[key] = value;
  }
  output.workspace_id = workspaceId; output.lead_id = leadId ?? current?.lead_id ?? null; output.provider = 'bland'; return output;
}
export function hasPreviewAdmin(env: NodeJS.ProcessEnv) { return env.VERCEL_ENV === 'preview' && env.UPLINE_COMMAND_SUPABASE_ENABLED === 'true' && Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY && env.SUPABASE_SERVICE_ROLE_KEY); }
export async function handleBlandWebhook(raw: string, signature: string | null, deps: BlandDeps = {}) {
  const env = deps.env ?? process.env; if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) throw new BlandWebhookError(413, 'Request too large.'); if (!hasPreviewAdmin(env)) throw new BlandWebhookError(503, 'Voice callbacks are unavailable.'); const secret = env.BLAND_WEBHOOK_SECRET?.trim(); if (!secret) throw new BlandWebhookError(503, 'Voice callbacks are unavailable.');
  let payload: unknown; try { payload = JSON.parse(raw); } catch { throw new BlandWebhookError(400, 'Invalid JSON.'); } if (!verifyBlandSignature(raw, payload, signature, secret)) throw new BlandWebhookError(401, 'Unauthorized.');
  const call = parseBlandPayload(payload); const admin = deps.admin ?? (await import('./supabase')).getCommandAdminClient() as unknown as BlandAdmin | null; if (!admin) throw new BlandWebhookError(503, 'Voice callbacks are unavailable.'); let workspaceId: string; try { workspaceId = await (deps.workspaceId ?? (await import('./intake')).commandWorkspaceForUplineAgency)(); } catch { throw new BlandWebhookError(503, 'Voice callbacks are unavailable.'); }
  const phone = call.direction === 'inbound' ? call.from_number : call.to_number; let leadId: string | null = null; if (phone) { const match = await admin.rpc('command_match_contact_by_phone', { p_workspace_id: workspaceId, p_phone_e164: phone }); if (match.error) throw new BlandWebhookError(503, 'Voice callbacks are unavailable.'); leadId = text(match.data, 80); }
  const logs = admin.from('call_logs'); const priorResult = await logs.select('*').eq('provider_call_id', call.provider_call_id).maybeSingle(); if (priorResult.error) throw new BlandWebhookError(503, 'Voice callbacks are unavailable.'); const saved = await logs.upsert(merged(record(priorResult.data), call, workspaceId, leadId), { onConflict: 'provider_call_id' }); if (saved.error) throw new BlandWebhookError(503, 'Voice callbacks are unavailable.'); const savedRow = await logs.select('id').eq('provider_call_id', call.provider_call_id).maybeSingle(); const callLogId = !savedRow.error ? text(record(savedRow.data).id, 80) : null; if (!callLogId) throw new BlandWebhookError(503, 'Voice callbacks are unavailable.'); return { ok: true, callLogId, matched: Boolean(leadId) };
}
