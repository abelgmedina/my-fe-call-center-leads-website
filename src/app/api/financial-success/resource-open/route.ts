import { incrementResourceOpens, parseAssessment, parseMilestoneCompletions } from '@/lib/financial-success';
import { financialContext, financialFailure, financialReply, validSameOrigin } from '@/lib/financial-success/server';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs';

export async function POST(request: Request) {
  if (!validSameOrigin(request)) return financialReply({ ok: false, error: 'Invalid origin.' }, 403);
  try {
    const { identity, client } = await financialContext();
    const { data: existing, error: readError } = await client.from('financial_success_profiles').select('assessment').eq('user_id', identity.userId).maybeSingle();
    if (readError) throw readError;
    const current = existing?.assessment && typeof existing.assessment === 'object' && !Array.isArray(existing.assessment) ? existing.assessment as Record<string, unknown> : {};
    const assessment = {
      ...(parseAssessment(current) ?? {}),
      resourceOpens: incrementResourceOpens(current.resourceOpens),
      milestoneCompletions: parseMilestoneCompletions(current.milestoneCompletions),
    };
    const { error } = existing
      ? await client.from('financial_success_profiles').update({ assessment, updated_at: new Date().toISOString() }).eq('user_id', identity.userId)
      : await client.from('financial_success_profiles').insert({ user_id: identity.userId, assessment });
    if (error) throw error;
    return financialReply({ ok: true });
  } catch (error) { return financialFailure(error); }
}
