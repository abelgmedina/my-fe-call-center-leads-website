import { NextResponse } from 'next/server';
import { CommandAuthError, requireCommandIdentity } from '@/lib/command-crm/auth';
import { normalizeGoogleSheetUrl } from '@/lib/command-crm/agent-sheet';
import { createCommandServerClient } from '@/lib/command-crm/supabase';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };

type ProfileRow = { id: string; first_name: string | null; last_name: string | null; email: string | null; google_sheet_url: string | null };

function profileName(profile: ProfileRow) {
  return [profile.first_name, profile.last_name].filter(Boolean).join(' ').trim() || profile.email || 'Unnamed agent';
}

function failure(error: unknown) {
  const status = error instanceof CommandAuthError
    ? error.code === 'UNAUTHENTICATED' ? 401 : error.code === 'FORBIDDEN' ? 403 : error.code === 'SETUP_REQUIRED' ? 409 : 503
    : 503;
  return NextResponse.json({ ok: false, error: status === 409 ? 'Your Command profile is not available yet.' : 'My Sheet is unavailable.' }, { status, headers });
}

async function scopedProfiles() {
  const identity = await requireCommandIdentity();
  if (!identity.profileId) throw new CommandAuthError('SETUP_REQUIRED');
  const client = await createCommandServerClient();
  if (!client) throw new CommandAuthError('CONFIGURATION');
  let query = client
    .from('agent_profiles')
    .select('id,first_name,last_name,email,google_sheet_url')
    .eq('agency_id', identity.agencyId)
    .order('first_name', { ascending: true });
  if (identity.role !== 'owner') query = query.eq('id', identity.profileId);
  const { data, error } = await query;
  if (error) throw new Error('profile query failed');
  const profiles = (data || []) as ProfileRow[];
  const own = profiles.find((profile) => profile.id === identity.profileId);
  if (!own) throw new CommandAuthError('SETUP_REQUIRED');
  return { identity, client, profiles, own };
}

export async function GET() {
  try {
    const { identity, profiles, own } = await scopedProfiles();
    return NextResponse.json({
      ok: true,
      profile: { id: own.id, name: profileName(own), googleSheetUrl: own.google_sheet_url },
      profiles: identity.role === 'owner' ? profiles.map((profile) => ({ id: profile.id, name: profileName(profile), googleSheetUrl: profile.google_sheet_url })) : [],
    }, { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    if (request.headers.get('origin') && request.headers.get('origin') !== new URL(request.url).origin) {
      return NextResponse.json({ ok: false, error: 'Invalid origin.' }, { status: 403, headers });
    }
    const raw = await request.text();
    if (raw.length > 4096) return NextResponse.json({ ok: false, error: 'Request too large.' }, { status: 413, headers });
    const body = JSON.parse(raw || 'null') as { url?: unknown; profileId?: unknown } | null;
    if (!body || typeof body !== 'object' || !Object.prototype.hasOwnProperty.call(body, 'url')) {
      return NextResponse.json({ ok: false, error: 'Invalid Google Sheet URL.' }, { status: 400, headers });
    }
    const url = body.url === null ? null : normalizeGoogleSheetUrl(body.url);
    if (body.url !== null && !url) return NextResponse.json({ ok: false, error: 'Use a valid https://docs.google.com/spreadsheets/ URL.' }, { status: 400, headers });

    const { identity, client } = await scopedProfiles();
    const targetId = identity.role === 'owner' && typeof body.profileId === 'string' ? body.profileId : identity.profileId;
    const { data, error } = await client
      .from('agent_profiles')
      .update({ google_sheet_url: url })
      .eq('id', targetId)
      .eq('agency_id', identity.agencyId)
      .select('google_sheet_url')
      .maybeSingle();
    if (error) throw new Error('profile update failed');
    if (!data) throw new CommandAuthError('FORBIDDEN');
    return NextResponse.json({ ok: true, googleSheetUrl: data.google_sheet_url ?? null }, { headers });
  } catch (error) {
    return failure(error);
  }
}
