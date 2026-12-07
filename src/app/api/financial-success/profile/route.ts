import { parseAssessment } from '@/lib/financial-success';
import { boundedJson, financialContext, financialFailure, financialReply, validSameOrigin } from '@/lib/financial-success/server';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs';

export async function GET() {
  try {
    const { identity, client } = await financialContext();
    const { data, error } = await client.from('financial_success_profiles').select('assessment,roadmap,goal,updated_at').eq('user_id', identity.userId).maybeSingle();
    if (error) throw error;
    return financialReply({ ok: true, profile: data ?? null });
  } catch (error) { return financialFailure(error); }
}
export async function PUT(request: Request) {
  if (!validSameOrigin(request)) return financialReply({ ok: false, error: 'Invalid origin.' }, 403);
  try {
    const body = await boundedJson(request);
    const assessment = parseAssessment(body && typeof body === 'object' ? (body as Record<string, unknown>).assessment : null);
    if (!assessment) return financialReply({ ok: false, error: 'Invalid non-sensitive assessment.' }, 400);
    const { identity, client } = await financialContext();
    const { error } = await client.from('financial_success_profiles').upsert({ user_id: identity.userId, assessment, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (error) throw error;
    return financialReply({ ok: true });
  } catch (error) { return error instanceof RangeError || error instanceof SyntaxError ? financialReply({ ok: false, error: error instanceof RangeError ? 'Request too large.' : 'Invalid request body.' }, error instanceof RangeError ? 413 : 400) : financialFailure(error); }
}
