import { financialContext, financialFailure, financialReply } from '@/lib/financial-success/server';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs';

export async function GET() {
  try {
    const { client } = await financialContext();
    const [{ data: content, error: contentError }, { data: programs, error: programsError }, { data: announcements, error: announcementsError }] = await Promise.all([
      client.from('financial_success_content').select('id,title,summary,category,href').eq('published', true).order('published_at', { ascending: false }).limit(100),
      client.from('financial_success_programs').select('id,title,body').eq('published', true).order('created_at', { ascending: false }).limit(100),
      client.from('financial_success_announcements').select('id,title,body').eq('published', true).order('created_at', { ascending: false }).limit(100),
    ]);
    if (contentError || programsError || announcementsError) throw contentError || programsError || announcementsError;
    return financialReply({
      ok: true,
      content: (content ?? []).filter((item) => /^https:\/\//i.test(item.href)),
      programs: programs ?? [],
      announcements: announcements ?? [],
    });
  } catch (error) { return financialFailure(error); }
}
