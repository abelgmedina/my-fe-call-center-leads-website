import { isGamePlanStatus, isRealDate, isSafeGamePlanText, isUuid } from '@/lib/financial-success/game-plan';
import { buildThePersonEnabled } from '@/lib/financial-success/game-plan-flag';
import { boundedJson, financialContext, financialFailure, financialReply, validSameOrigin } from '@/lib/financial-success/server';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs';
export async function POST(request: Request) {
  if (!buildThePersonEnabled()) return financialReply({ ok: false, error: 'Not found.' }, 404);
  if (!validSameOrigin(request)) return financialReply({ ok: false, error: 'Invalid origin.' }, 403);
  try {
    const body = await boundedJson(request); if (!body || typeof body !== 'object') return financialReply({ ok: false, error: 'Invalid request body.' }, 400);
    const input = body as Record<string, unknown>; if (!isUuid(input.stepTemplateId)) return financialReply({ ok: false, error: 'Invalid step.' }, 400);
    if (input.status !== undefined && !isGamePlanStatus(input.status)) return financialReply({ ok: false, error: 'Invalid status.' }, 400);
    if (input.dueDate !== undefined && input.dueDate !== null && !isRealDate(input.dueDate)) return financialReply({ ok: false, error: 'Invalid due date.' }, 400);
    if (input.agentNote !== undefined && input.agentNote !== null && !isSafeGamePlanText(input.agentNote, 500)) return financialReply({ ok: false, error: 'Notes must be non-sensitive and cannot contain dash characters.' }, 400);
    const { identity, client } = await financialContext();
    const { data: template, error: templateError } = await client.from('btp_step_templates').select('id').eq('agency_id', identity.agencyId).eq('id', input.stepTemplateId).eq('is_active', true).maybeSingle();
    if (templateError) throw templateError; if (!template) return financialReply({ ok: false, error: 'Step not found.' }, 404);
    const { data: existing, error: existingError } = await client.from('btp_step_progress').select('started_at').eq('agency_id', identity.agencyId).eq('user_id', identity.userId).eq('step_template_id', input.stepTemplateId).maybeSingle();
    if (existingError) throw existingError;
    const now = new Date().toISOString(); const change: Record<string, unknown> = { agency_id: identity.agencyId, user_id: identity.userId, step_template_id: input.stepTemplateId, updated_at: now };
    if (input.status !== undefined) { change.status = input.status; change.completed_at = input.status === 'done' ? now : null; if (input.status === 'in_progress' && !existing?.started_at) change.started_at = now; }
    if (input.dueDate !== undefined) change.due_date = input.dueDate;
    if (input.agentNote !== undefined) change.agent_note = input.agentNote === null ? null : (input.agentNote as string).trim();
    const { error } = await client.from('btp_step_progress').upsert(change, { onConflict: 'agency_id,user_id,step_template_id' }); if (error) throw error;
    return financialReply({ ok: true });
  } catch (error) { return error instanceof RangeError || error instanceof SyntaxError ? financialReply({ ok: false, error: error instanceof RangeError ? 'Request too large.' : 'Invalid request body.' }, error instanceof RangeError ? 413 : 400) : financialFailure(error); }
}
