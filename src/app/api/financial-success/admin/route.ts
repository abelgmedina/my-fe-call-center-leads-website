import { parseAdminMessage, parseAssessment, parseContent, parseMilestoneCompletions, parsePublishUpdate, parseRoadmap, parseResourceOpens } from '@/lib/financial-success';
import { getCommandAdminClient } from '@/lib/command-crm/supabase';
import { boundedJson, financialContext, financialFailure, financialReply, validSameOrigin } from '@/lib/financial-success/server';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs';

/** Owner-only curated content and aggregate engagement. Never returns agent profiles, goals, assessment responses, roadmaps, or notes. */
export async function GET() {
  try {
    const { client } = await financialContext(true);
    const [{ data: content, error: contentError }, { data: programs, error: programsError }, { data: announcements, error: announcementsError }, { data: engagement, error: engagementError }] = await Promise.all([
      client.from('financial_success_content').select('id,title,summary,category,href,published,published_at').order('created_at', { ascending: false }).limit(100),
      client.from('financial_success_programs').select('id,title,body,published,created_at').order('created_at', { ascending: false }).limit(100),
      client.from('financial_success_announcements').select('id,title,body,published,created_at').order('created_at', { ascending: false }).limit(100),
      client.rpc('financial_success_engagement_aggregate'),
    ]);
    if (contentError || programsError || announcementsError || engagementError) throw contentError || programsError || announcementsError || engagementError;

    const rpcEngagement = Array.isArray(engagement) ? engagement[0] : null;
    // Source of truth for completions is financial_success_profiles.roadmap (plus the per-agent
    // completion memory kept in assessment.milestoneCompletions). Resource opens are counted in
    // assessment.resourceOpens. Both live in each agent's own profile row, so the owner totals are
    // computed here with the server-only service role client and only aggregate numbers are returned.
    let aggregateFromProfiles: { started: number; completed: number; opens: number } | null = null;
    const adminClient = getCommandAdminClient();
    if (adminClient) {
      const { data: profiles, error: profilesError } = await adminClient.from('financial_success_profiles').select('assessment,roadmap');
      if (!profilesError) {
        let started = 0; let completed = 0; let opens = 0;
        for (const profile of profiles ?? []) {
          const assessment = profile.assessment && typeof profile.assessment === 'object' && !Array.isArray(profile.assessment) ? profile.assessment as Record<string, unknown> : {};
          if (parseAssessment(assessment)) started += 1;
          opens += parseResourceOpens(assessment.resourceOpens);
          const doneIds = new Set<string>();
          const roadmap = parseRoadmap(profile.roadmap);
          if (roadmap) for (const item of roadmap) if (item.done) doneIds.add(item.id);
          const completions = parseMilestoneCompletions(assessment.milestoneCompletions);
          for (const [id, done] of Object.entries(completions)) if (done) doneIds.add(id);
          completed += doneIds.size;
        }
        aggregateFromProfiles = { started, completed, opens };
      }
    }
    return financialReply({
      ok: true,
      content: content ?? [],
      programs: programs ?? [],
      announcements: announcements ?? [],
      engagement: {
        started_count: aggregateFromProfiles ? aggregateFromProfiles.started : Number(rpcEngagement?.started_count ?? 0),
        completed_milestone_count: aggregateFromProfiles ? aggregateFromProfiles.completed : Number(rpcEngagement?.completed_milestone_count ?? 0),
        resource_open_count: aggregateFromProfiles ? aggregateFromProfiles.opens : 0,
      },
    });
  } catch (error) { return financialFailure(error); }
}
export async function POST(request: Request) {
  if (!validSameOrigin(request)) return financialReply({ ok: false, error: 'Invalid origin.' }, 403);
  try {
    const body = await boundedJson(request);
    const content = parseContent(body);
    const message = parseAdminMessage(body);
    if (!content && !message) return financialReply({ ok: false, error: 'Invalid approved educational content, program, or announcement.' }, 400);
    const { identity, client } = await financialContext(true);
    const { error } = content
      ? await client.from('financial_success_content').insert({ ...content, created_by: identity.userId, published: false })
      : await client.from(message!.kind === 'program' ? 'financial_success_programs' : 'financial_success_announcements').insert({ title: message!.title, body: message!.body, published: message!.published, created_by: identity.userId });
    if (error) throw error;
    return financialReply({ ok: true });
  } catch (error) { return error instanceof RangeError || error instanceof SyntaxError ? financialReply({ ok: false, error: error instanceof RangeError ? 'Request too large.' : 'Invalid request body.' }, error instanceof RangeError ? 413 : 400) : financialFailure(error); }
}
export async function PATCH(request: Request) {
  if (!validSameOrigin(request)) return financialReply({ ok: false, error: 'Invalid origin.' }, 403);
  try {
    const update = parsePublishUpdate(await boundedJson(request));
    if (!update) return financialReply({ ok: false, error: 'Invalid publication update.' }, 400);
    const { client } = await financialContext(true);
    const { error } = update.kind === 'content'
      ? await client.from('financial_success_content').update({ published: update.published, published_at: update.published ? new Date().toISOString() : null }).eq('id', update.id)
      : await client.from(update.kind === 'program' ? 'financial_success_programs' : 'financial_success_announcements').update({ published: update.published }).eq('id', update.id);
    if (error) throw error;
    return financialReply({ ok: true });
  } catch (error) { return error instanceof RangeError || error instanceof SyntaxError ? financialReply({ ok: false, error: error instanceof RangeError ? 'Request too large.' : 'Invalid request body.' }, error instanceof RangeError ? 413 : 400) : financialFailure(error); }
}
