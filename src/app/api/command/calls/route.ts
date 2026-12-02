import { NextResponse } from 'next/server';
import { CommandAuthError, requireCommandIdentity } from '@/lib/command-crm/auth';
import { createCommandServerClient } from '@/lib/command-crm/supabase';
import { escapeIlikePattern } from '@/lib/command-crm/power-dialer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };

export async function GET(request: Request) {
  try {
    await requireCommandIdentity();
    const client = await createCommandServerClient();
    if (!client) throw new CommandAuthError('CONFIGURATION');
    const term = new URL(request.url).searchParams.get('q')?.trim() || '';
    let query = client.from('call_logs').select('id,lead_id,direction,from_number,to_number,started_at,ended_at,duration_seconds,status,disposition,summary,transcript,recording_url,transferred_to,transferred_at').order('started_at', { ascending: false }).limit(50);
    if (term.length >= 2) {
      const escaped = escapeIlikePattern(term);
      query = query.or(`summary.ilike.%${escaped}%,transcript.ilike.%${escaped}%`);
    }
    const { data, error } = await query;
    if (error) throw new Error('query failed');
    return NextResponse.json({ ok: true, calls: data || [] }, { headers });
  } catch (error) {
    const status = error instanceof CommandAuthError && error.code === 'UNAUTHENTICATED' ? 401 : error instanceof CommandAuthError && error.code === 'FORBIDDEN' ? 403 : 503;
    return NextResponse.json({ ok: false, error: 'Call intelligence is unavailable.' }, { status, headers });
  }
}
