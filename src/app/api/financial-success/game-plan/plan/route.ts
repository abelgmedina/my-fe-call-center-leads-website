import { isUuid } from '@/lib/financial-success/game-plan';
import { buildThePersonEnabled } from '@/lib/financial-success/game-plan-flag';
import { boundedJson, financialContext, financialFailure, financialReply, validSameOrigin } from '@/lib/financial-success/server';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs';
export async function PUT(request: Request) {
  if (!buildThePersonEnabled()) return financialReply({ ok: false, error: 'Not found.' }, 404);
  if (!validSameOrigin(request)) return financialReply({ ok: false, error: 'Invalid origin.' }, 403);
  try {
    const body = await boundedJson(request); if (!body || typeof body !== 'object') return financialReply({ ok: false, error: 'Invalid request body.' }, 400);
    const input = body as Record<string, unknown>; const changes: Record<string, unknown> = {};
    if ('focusTrackId' in input) { if (input.focusTrackId !== null && !isUuid(input.focusTrackId)) return financialReply({ ok: false, error: 'Invalid focus track.' }, 400); changes.focus_track_id = input.focusTrackId; }
    if ('weeklyCommitmentMinutes' in input) { if (input.weeklyCommitmentMinutes !== null && ![15, 30, 60].includes(input.weeklyCommitmentMinutes as number)) return financialReply({ ok: false, error: 'Invalid weekly commitment.' }, 400); changes.weekly_commitment_minutes = input.weeklyCommitmentMinutes; }
    if ('shareProgressWithManager' in input) { if (typeof input.shareProgressWithManager !== 'boolean') return financialReply({ ok: false, error: 'Invalid sharing setting.' }, 400); changes.share_progress_with_manager = input.shareProgressWithManager; }
    if ('shareNotesWithManager' in input) { if (typeof input.shareNotesWithManager !== 'boolean') return financialReply({ ok: false, error: 'Invalid sharing setting.' }, 400); changes.share_notes_with_manager = input.shareNotesWithManager; }
    if (!Object.keys(changes).length) return financialReply({ ok: false, error: 'No supported update.' }, 400);
    const { identity, client } = await financialContext();
    if (typeof changes.focus_track_id === 'string') { const { data, error } = await client.from('btp_tracks').select('id').eq('agency_id', identity.agencyId).eq('id', changes.focus_track_id).maybeSingle(); if (error) throw error; if (!data) return financialReply({ ok: false, error: 'Focus track not found.' }, 404); }
    const { error } = await client.from('btp_agent_plans').upsert({ agency_id: identity.agencyId, user_id: identity.userId, ...changes, updated_at: new Date().toISOString() }, { onConflict: 'agency_id,user_id' }); if (error) throw error;
    return financialReply({ ok: true });
  } catch (error) { return error instanceof RangeError || error instanceof SyntaxError ? financialReply({ ok: false, error: error instanceof RangeError ? 'Request too large.' : 'Invalid request body.' }, error instanceof RangeError ? 413 : 400) : financialFailure(error); }
}
