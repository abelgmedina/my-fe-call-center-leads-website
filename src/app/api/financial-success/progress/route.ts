import { parseProgress } from '@/lib/financial-success';
import { boundedJson, financialContext, financialFailure, financialReply, validSameOrigin } from '@/lib/financial-success/server';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs';

export async function GET() {
  try {
    const { identity, client } = await financialContext();
    const { data, error } = await client.from('financial_success_progress').select('milestone_id,completed').eq('user_id', identity.userId).limit(12);
    if (error) throw error;
    return financialReply({ ok: true, progress: data ?? [] });
  } catch (error) { return financialFailure(error); }
}
export async function POST(request: Request) {
  if (!validSameOrigin(request)) return financialReply({ ok: false, error: 'Invalid origin.' }, 403);
  try {
    const progress = parseProgress(await boundedJson(request));
    if (!progress) return financialReply({ ok: false, error: 'Invalid non-sensitive progress update.' }, 400);
    const { identity, client } = await financialContext();
    // RLS binds user_id to auth.uid(); no agency user can write another agent's habit data.
    const { error } = await client.from('financial_success_progress').upsert({ user_id: identity.userId, milestone_id: progress.milestoneId, completed: progress.done, note: progress.note ?? null, updated_at: new Date().toISOString() }, { onConflict: 'user_id,milestone_id' });
    if (error) throw error;
    return financialReply({ ok: true });
  } catch (error) { return error instanceof RangeError || error instanceof SyntaxError ? financialReply({ ok: false, error: error instanceof RangeError ? 'Request too large.' : 'Invalid request body.' }, error instanceof RangeError ? 413 : 400) : financialFailure(error); }
}
