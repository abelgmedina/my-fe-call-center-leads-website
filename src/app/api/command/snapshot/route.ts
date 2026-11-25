import { NextResponse } from 'next/server';
import { CommandAuthError, requireCommandIdentity } from '@/lib/command-crm/auth';
import { loadCommandSnapshot } from '@/lib/command-crm/repository';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function failure(error: unknown) {
  if (error instanceof CommandAuthError) {
    const status = error.code === 'UNAUTHENTICATED' ? 401 : error.code === 'FORBIDDEN' ? 403 : error.code === 'SETUP_REQUIRED' ? 409 : 503;
    const message = error.code === 'SETUP_REQUIRED' ? 'Command access is not provisioned yet.' : error.code === 'CONFIGURATION' ? 'Command data is not configured yet.' : 'Command access is unavailable.';
    return NextResponse.json({ ok: false, error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
  }
  return NextResponse.json({ ok: false, error: 'Command data is temporarily unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
}

export async function GET() {
  try {
    const identity = await requireCommandIdentity();
    const snapshot = await loadCommandSnapshot(identity);
    return NextResponse.json({ ok: true, ...snapshot }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return failure(error);
  }
}
