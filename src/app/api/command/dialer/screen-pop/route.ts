import { NextResponse } from 'next/server';
import { CommandAuthError, requireCommandIdentity } from '@/lib/command-crm/auth';
import { getCommandAdminClient } from '@/lib/command-crm/supabase';
import { loadLeadContext, loadLeadHistory } from '@/lib/command-crm/dialer/session';
import { screenPopPhone } from '@/lib/command-crm/dialer/screen-pop';
import { canAccessLead } from '@/lib/command-crm/dialer/lead-access';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const headers = { 'Cache-Control': 'no-store' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(status: number, error: string) {
  return NextResponse.json({ ok: false, error }, { status, headers });
}

/**
 * Screen pop for an answered call: returns the lead's full record by
 * dial-list entry, contact ID, or phone. Read-only. Owners see their
 * workspace; agents only leads assigned to them or in a dial list assigned to them.
 */
export async function GET(request: Request) {
  try {
    const identity = await requireCommandIdentity();
    const admin = getCommandAdminClient();
    if (!admin || !identity.workspaceId) throw new CommandAuthError('CONFIGURATION');
    const url = new URL(request.url);
    const entryParam = url.searchParams.get('entryId');
    const contactParam = url.searchParams.get('contactId');
    const phoneParam = url.searchParams.get('phone');

    type EntryRef = { id: string; contact_id: string; attempts?: number; last_disposition?: string | null; dial_list_id?: string };
    let entry: EntryRef | null = null;
    let contactId: string | null = null;
    if (entryParam) {
      if (!UUID.test(entryParam)) return fail(400, 'Invalid lead reference.');
      const { data } = await admin.from('dial_list_entries').select('id,contact_id,attempts,last_disposition,dial_list_id').eq('id', entryParam).eq('workspace_id', identity.workspaceId).maybeSingle();
      if (data) {
        entry = data as EntryRef;
        contactId = String((data as { contact_id: string }).contact_id);
      }
    } else if (contactParam) {
      if (!UUID.test(contactParam)) return fail(400, 'Invalid lead reference.');
      contactId = contactParam;
    } else if (phoneParam) {
      const phone = screenPopPhone(phoneParam);
      if (!phone) return fail(400, 'Invalid phone number.');
      const last10 = phone.replace(/\D/g, '').slice(-10);
      const { data } = await admin.from('contacts').select('id,phone').eq('workspace_id', identity.workspaceId).ilike('phone', `%${last10}`).limit(5);
      const match = ((data || []) as Array<{ id: string; phone: string }>).find((c) => c.phone.replace(/\D/g, '').endsWith(last10));
      contactId = match?.id || null;
    } else {
      return fail(400, 'A lead reference is required.');
    }
    if (!contactId) return NextResponse.json({ ok: true, lead: null }, { headers });

    if (!(await canAccessLead(admin, identity, contactId))) {
      // Not in this workspace, or not this agent's lead: no record is shown.
      if (identity.role === 'owner') return NextResponse.json({ ok: true, lead: null }, { headers });
      throw new CommandAuthError('FORBIDDEN');
    }

    const ref = entry || { id: `contact:${contactId}`, contact_id: contactId };
    const context = await loadLeadContext(admin, identity.workspaceId, [ref]);
    const card = context.get(ref.id)?.card;
    if (!card) return NextResponse.json({ ok: true, lead: null }, { headers });
    return NextResponse.json({ ok: true, lead: { ...card, history: await loadLeadHistory(admin, identity.workspaceId, contactId) } }, { headers });
  } catch (error) {
    if (error instanceof CommandAuthError) {
      const status = error.code === 'UNAUTHENTICATED' ? 401 : error.code === 'FORBIDDEN' ? 403 : 503;
      return fail(status, 'Screen pop is unavailable.');
    }
    return fail(503, 'Screen pop is unavailable.');
  }
}
