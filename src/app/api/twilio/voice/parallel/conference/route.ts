import { after } from 'next/server';
import { handleParallelConference } from '@/lib/command-crm/dialer/parallel-webhooks';
import { defaultConferenceDeps } from '@/lib/command-crm/dialer/parallel-deps';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Signed Twilio webhook for Power3 parallel dialing (see src/lib/command-crm/dialer/parallel.ts). */
export async function POST(req: Request) {
  const { response, afterWork } = await handleParallelConference(req, defaultConferenceDeps);
  if (afterWork) after(afterWork);
  return response;
}
