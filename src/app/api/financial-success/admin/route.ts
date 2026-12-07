import { parseAdminMessage, parseContent } from '@/lib/financial-success';
import { boundedJson, financialContext, financialFailure, financialReply, validSameOrigin } from '@/lib/financial-success/server';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs';

/** Owner-only curated content and aggregate engagement. Never selects agent profiles, goals, assessment responses, or progress notes. */
export async function GET() {
  try {
    const { client } = await financialContext(true);
    const [{ data: content, error: contentError }, { data: programs, error: programsError }, { data: announcements, error: announcementsError }, { data: engagement, error: engagementError }] = await Promise.all([
      client.from('financial_success_content').select('id,title,summary,category,href,published_at').order('created_at', { ascending: false }).limit(100),
      client.from('financial_success_programs').select('id,title,body,published,created_at').order('created_at', { ascending: false }).limit(100),
      client.from('financial_success_announcements').select('id,title,body,published,created_at').order('created_at', { ascending: false }).limit(100),
      client.rpc('financial_success_engagement_aggregate'),
    ]);
    if (contentError || programsError || announcementsError || engagementError) throw contentError || programsError || announcementsError || engagementError;
    return financialReply({ ok: true, content: content ?? [], programs: programs ?? [], announcements: announcements ?? [], engagement: Array.isArray(engagement) ? (engagement[0] ?? { started_count: 0, completed_milestone_count: 0, resource_open_count: 0 }) : { started_count: 0, completed_milestone_count: 0, resource_open_count: 0 } });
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
