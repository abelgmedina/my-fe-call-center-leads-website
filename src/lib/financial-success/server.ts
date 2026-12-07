import 'server-only';
import { NextResponse } from 'next/server';
import { CommandAuthError, requireCommandIdentity, requireCommandOwner } from '@/lib/command-crm/auth';
import { createCommandServerClient } from '@/lib/command-crm/supabase';

export const financialHeaders = { 'Cache-Control': 'no-store' };
export function financialReply(data: unknown, status = 200) { return NextResponse.json(data, { status, headers: financialHeaders }); }
export async function financialContext(owner = false) {
  const identity = await requireCommandIdentity();
  if (owner) requireCommandOwner(identity);
  const client = await createCommandServerClient();
  if (!client) throw new CommandAuthError('CONFIGURATION');
  return { identity, client };
}
export function financialFailure(error: unknown) {
  const status = error instanceof CommandAuthError ? error.code === 'UNAUTHENTICATED' ? 401 : error.code === 'FORBIDDEN' ? 403 : error.code === 'SETUP_REQUIRED' ? 409 : 503 : 503;
  return financialReply({ ok: false, error: status === 403 ? 'Owner access is required.' : 'Financial Success data is unavailable.' }, status);
}
export function validSameOrigin(request: Request) { const origin = request.headers.get('origin'); return !origin || origin === new URL(request.url).origin; }
export async function boundedJson(request: Request, max = 4096): Promise<unknown | null> {
  const raw = await request.text();
  if (raw.length > max) throw new RangeError('too large');
  return JSON.parse(raw || 'null');
}
