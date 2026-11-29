import { NextResponse } from 'next/server';
import { CommandAuthError, requireCommandIdentity } from '@/lib/command-crm/auth';
import { AIQuotaError, answerCommandAI, commandAIConfig } from '@/lib/command-crm/ai';
import { boundedJSON, parseAITopic } from '@/lib/command-crm/ai-core';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
export async function POST(request: Request) {
  try {
    if (!commandAIConfig()) return reply({ ok: false, error: 'Preview AI is not configured.' }, 503);
    if (request.headers.get('origin') !== new URL(request.url).origin) return reply({ ok: false, error: 'Same-origin request required.' }, 403);
    const identity = await requireCommandIdentity();
    if (!request.headers.get('content-type')?.startsWith('application/json')) return reply({ ok: false, error: 'JSON required.' }, 400);
    const topic = parseAITopic(await boundedJSON(new Response(request.body), 512).catch(() => null));
    if (!topic) return reply({ ok: false, error: 'Select an approved topic. Do not submit customer data.' }, 400);
    return reply({ ok: true, result: await answerCommandAI(identity, topic) });
  } catch (error) {
    if (error instanceof AIQuotaError) return reply({ ok: false, error: 'Preview AI quota reached. Try again tomorrow.' }, 429);
    if (error instanceof CommandAuthError) return reply({ ok: false, error: 'An active Command membership is required.' }, error.code === 'UNAUTHENTICATED' ? 401 : 403);
    return reply({ ok: false, error: 'Preview AI is temporarily unavailable.' }, 503);
  }
}
