import { NextResponse } from 'next/server';
import { BlandWebhookError, handleBlandWebhook } from '@/lib/command-crm/bland-webhook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };

export async function POST(request: Request) {
  try {
    const result = await handleBlandWebhook(await request.text(), request.headers.get('x-webhook-signature'));
    return NextResponse.json(result, { headers });
  } catch (error) {
    const status = error instanceof BlandWebhookError ? error.status : 503;
    return NextResponse.json({ ok: false, error: status === 401 ? 'Unauthorized.' : 'Voice callbacks are unavailable.' }, { status, headers });
  }
}
