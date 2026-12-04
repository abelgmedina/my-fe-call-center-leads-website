import { NextResponse } from 'next/server';
import { CommandAuthError, requireCommandIdentity } from '@/lib/command-crm/auth';
import { getCommandAdminClient } from '@/lib/command-crm/supabase';
import { canAccessLead } from '@/lib/command-crm/dialer/lead-access';
import { LIVE_DIALING_DISABLED, twilioLiveDialingEnabled } from '@/lib/command-crm/twilio-status';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const headers = { 'Cache-Control': 'no-store' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIVE_DISPOSITIONS = ['sold', 'callback', 'connected', 'not_interested', 'voicemail', 'no_answer', 'busy', 'wrong_number', 'dnc'] as const;

/**
 * Saves the disposition and note for a live (Twilio Voice SDK) call on the
 * lead's activity. Only available while live dialing is enabled.
 */
export async function POST(request: Request) {
  if (!twilioLiveDialingEnabled()) return NextResponse.json(LIVE_DIALING_DISABLED, { status: 403, headers });
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const contactId = typeof body?.contactId === 'string' && UUID.test(body.contactId) ? body.contactId : null;
    const disposition = typeof body?.disposition === 'string' && (LIVE_DISPOSITIONS as readonly string[]).includes(body.disposition) ? body.disposition : null;
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 2000) : '';
    if (!contactId || !disposition) return NextResponse.json({ ok: false, error: 'Invalid disposition.' }, { status: 400, headers });
    const identity = await requireCommandIdentity();
    const admin = getCommandAdminClient();
    if (!admin || !identity.workspaceId) throw new CommandAuthError('CONFIGURATION');
    if (!(await canAccessLead(admin, identity, contactId))) throw new CommandAuthError('FORBIDDEN');
    const { error } = await admin.from('activity_events').insert({
      workspace_id: identity.workspaceId,
      contact_id: contactId,
      kind: 'call',
      body: `Live call — disposition: ${disposition.replace(/_/g, ' ')}${note ? `. Note: ${note}` : ''}`,
      created_by: identity.userId,
      created_by_label: identity.displayName || 'Agent',
    });
    if (error) throw new Error('ACTIVITY_WRITE_FAILED');
    return NextResponse.json({ ok: true }, { headers });
  } catch (error) {
    const status = error instanceof CommandAuthError ? (error.code === 'UNAUTHENTICATED' ? 401 : error.code === 'FORBIDDEN' ? 403 : 503) : 503;
    return NextResponse.json({ ok: false, error: 'The disposition could not be saved.' }, { status, headers });
  }
}
