import { isUuid } from '@/lib/financial-success/game-plan';
import { buildThePersonEnabled } from '@/lib/financial-success/game-plan-flag';
import { boundedJson, financialContext, financialFailure, financialReply, validSameOrigin } from '@/lib/financial-success/server';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs';
export async function POST(request: Request) {
  if (!buildThePersonEnabled()) return financialReply({ ok: false, error: 'Not found.' }, 404);
  if (!validSameOrigin(request)) return financialReply({ ok: false, error: 'Invalid origin.' }, 403);
  try {
    const body = await boundedJson(request); if (!body || typeof body !== 'object') return financialReply({ ok: false, error: 'Invalid request body.' }, 400);
    const input = body as Record<string, unknown>; if (!isUuid(input.checklistTemplateId) || typeof input.completed !== 'boolean') return financialReply({ ok: false, error: 'Invalid checklist update.' }, 400);
    const { identity, client } = await financialContext();
    const { data: template, error: templateError } = await client.from('btp_checklist_templates').select('id').eq('agency_id', identity.agencyId).eq('id', input.checklistTemplateId).eq('is_active', true).maybeSingle();
    if (templateError) throw templateError; if (!template) return financialReply({ ok: false, error: 'Checklist item not found.' }, 404);
    const now = new Date().toISOString(); const { error } = await client.from('btp_checklist_progress').upsert({ agency_id: identity.agencyId, user_id: identity.userId, checklist_template_id: input.checklistTemplateId, completed: input.completed, completed_at: input.completed ? now : null, updated_at: now }, { onConflict: 'agency_id,user_id,checklist_template_id' }); if (error) throw error;
    return financialReply({ ok: true });
  } catch (error) { return error instanceof RangeError || error instanceof SyntaxError ? financialReply({ ok: false, error: error instanceof RangeError ? 'Request too large.' : 'Invalid request body.' }, error instanceof RangeError ? 413 : 400) : financialFailure(error); }
}
