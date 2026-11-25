import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { CommandAuthError } from '@/lib/command-crm/auth';
import { commandIntakeSecret } from '@/lib/command-crm/config';
import {
  CommandIntakeValidationError,
  commandWorkspaceForUplineAgency,
  normalizeCommandLead,
  persistCommandLead,
} from '@/lib/command-crm/intake';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const headers = { 'Cache-Control': 'no-store' };

function matchesSecret(provided: string | null, expected: string) {
  if (!provided) return false;
  const left = Buffer.from(provided, 'utf8');
  const right = Buffer.from(expected, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function POST(request: Request) {
  const secret = commandIntakeSecret();
  if (!secret) return NextResponse.json({ ok: false, error: 'Command intake is unavailable.' }, { status: 503, headers });
  if (!matchesSecret(request.headers.get('x-upline-webhook-secret'), secret)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401, headers });
  }

  try {
    const payload = await request.json().catch(() => null);
    const lead = normalizeCommandLead(payload, 'meta');
    const workspaceId = await commandWorkspaceForUplineAgency();
    const result = await persistCommandLead(workspaceId, lead);
    return NextResponse.json({
      ok: true,
      status: result?.status || 'accepted',
      eventId: result?.event_id,
      contactId: result?.contact_id,
      assignmentId: result?.assignment_id,
    }, { headers });
  } catch (error) {
    if (error instanceof CommandIntakeValidationError) {
      return NextResponse.json({ ok: false, error: 'Invalid lead payload.' }, { status: 400, headers });
    }
    if (error instanceof CommandAuthError) {
      return NextResponse.json({ ok: false, error: 'Command intake is unavailable.' }, { status: 503, headers });
    }
    return NextResponse.json({ ok: false, error: 'Command intake could not be saved.' }, { status: 503, headers });
  }
}
