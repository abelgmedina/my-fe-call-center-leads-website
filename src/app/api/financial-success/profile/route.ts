import { mergeMilestoneCompletions, parseAssessment, parseMilestoneCompletions, parseResourceOpens, parseRoadmap, safeText } from '@/lib/financial-success';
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
    if (!body || typeof body !== 'object') return financialReply({ ok: false, error: 'Invalid request body.' }, 400);
    const input = body as Record<string, unknown>; const changes: Record<string, unknown> = {};
    const nextAssessment = 'assessment' in input ? parseAssessment(input.assessment) : undefined;
    if (nextAssessment === null) return financialReply({ ok: false, error: 'Invalid non-sensitive assessment.' }, 400);
    const nextRoadmap = 'roadmap' in input ? parseRoadmap(input.roadmap) : undefined;
    if (nextRoadmap === null) return financialReply({ ok: false, error: 'Invalid non-sensitive roadmap.' }, 400);
    if ('goal' in input) { const goal = input.goal === null ? null : safeText(input.goal, 140); if (input.goal !== null && !goal) return financialReply({ ok: false, error: 'Invalid non-sensitive goal.' }, 400); changes.goal = goal; }
    if (nextAssessment === undefined && nextRoadmap === undefined && !Object.keys(changes).length) return financialReply({ ok: false, error: 'No supported update.' }, 400);

    const { identity, client } = await financialContext();
    const { data: existing, error: existingError } = await client.from('financial_success_profiles').select('assessment').eq('user_id', identity.userId).maybeSingle();
    if (existingError) throw existingError;
    const existingAssessment = existing?.assessment && typeof existing.assessment === 'object' && !Array.isArray(existing.assessment) ? existing.assessment as Record<string, unknown> : {};
    const existingCore = parseAssessment(existingAssessment);
    const existingCompletions = parseMilestoneCompletions(existingAssessment.milestoneCompletions);

    if (nextRoadmap !== undefined) changes.roadmap = nextRoadmap;
    if (nextAssessment !== undefined || nextRoadmap !== undefined) {
      const assessment = nextAssessment ?? existingCore;
      const milestoneCompletions = nextRoadmap === undefined ? existingCompletions : mergeMilestoneCompletions(existingCompletions, nextRoadmap);
      changes.assessment = {
        ...(assessment ?? {}),
        resourceOpens: parseResourceOpens(existingAssessment.resourceOpens),
        milestoneCompletions,
      };
    }
    const { error } = await client.from('financial_success_profiles').upsert({ user_id: identity.userId, ...changes, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (error) throw error;
    return financialReply({ ok: true });
  } catch (error) { return error instanceof RangeError || error instanceof SyntaxError ? financialReply({ ok: false, error: error instanceof RangeError ? 'Request too large.' : 'Invalid request body.' }, error instanceof RangeError ? 413 : 400) : financialFailure(error); }
}
