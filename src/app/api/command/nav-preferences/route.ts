import { NextResponse } from 'next/server';
import { CommandAuthError, requireCommandIdentity } from '@/lib/command-crm/auth';
import { createCommandServerClient } from '@/lib/command-crm/supabase';
import { type CommandOffice, validateNavOrder } from '@/lib/command-nav-preferences';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };

type PreferenceRow = { front_order: string[] | null; back_order: string[] | null };

function failure(error: unknown) {
  const status = error instanceof CommandAuthError
    ? error.code === 'UNAUTHENTICATED' ? 401 : error.code === 'FORBIDDEN' ? 403 : error.code === 'SETUP_REQUIRED' ? 409 : 503
    : 503;
  return NextResponse.json({ ok: false, error: status === 409 ? 'Your Command profile is not available yet.' : 'Navigation preferences are unavailable.' }, { status, headers });
}

async function scopedPreferences() {
  const identity = await requireCommandIdentity();
  const client = await createCommandServerClient();
  if (!client) throw new CommandAuthError('CONFIGURATION');
  return { identity, client };
}

export async function GET() {
  try {
    const { identity, client } = await scopedPreferences();
    const { data, error } = await client.from('command_nav_preferences').select('front_order,back_order').eq('user_id', identity.userId).maybeSingle();
    if (error) throw new Error('preference query failed');
    const row = data as PreferenceRow | null;
    return NextResponse.json({ ok: true, userId: identity.userId, preferences: { frontOrder: row?.front_order ?? null, backOrder: row?.back_order ?? null } }, { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function PUT(request: Request) {
  try {
    if (request.headers.get('origin') && request.headers.get('origin') !== new URL(request.url).origin) return NextResponse.json({ ok: false, error: 'Invalid origin.' }, { status: 403, headers });
    const raw = await request.text();
    if (raw.length > 4096) return NextResponse.json({ ok: false, error: 'Request too large.' }, { status: 413, headers });
    const body = JSON.parse(raw || 'null') as { office?: unknown; order?: unknown } | null;
    if (!body || (body.office !== 'front' && body.office !== 'back')) return NextResponse.json({ ok: false, error: 'Invalid navigation office.' }, { status: 400, headers });
    const office = body.office as CommandOffice;
    const order = validateNavOrder(office, body.order);
    if (!order) return NextResponse.json({ ok: false, error: 'Invalid navigation order.' }, { status: 400, headers });
    const { identity, client } = await scopedPreferences();
    const values = office === 'front' ? { front_order: order } : { back_order: order };
    const { error } = await client.from('command_nav_preferences').upsert({ user_id: identity.userId, ...values, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (error) throw new Error('preference update failed');
    return NextResponse.json({ ok: true, office, order }, { headers });
  } catch (error) {
    if (error instanceof SyntaxError) return NextResponse.json({ ok: false, error: 'Invalid request body.' }, { status: 400, headers });
    return failure(error);
  }
}
