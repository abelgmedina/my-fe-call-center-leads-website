import { NextResponse } from 'next/server';
import twilio from 'twilio';
import { parseVerifiedTwilioWebhook } from '@/lib/twilio';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Safe TwiML App / voice fallback: if the primary voice URL fails, tell the
 * caller to try again later and hang up. Does not dial, record, or enqueue.
 */
export async function POST(req: Request) {
  const verified = await parseVerifiedTwilioWebhook(req);
  if (!verified.ok) return verified.response;
  const vr = new twilio.twiml.VoiceResponse();
  vr.say('We are unable to connect your call right now. Please try again later.');
  vr.hangup();
  return new NextResponse(vr.toString(), { headers: { 'Content-Type': 'text/xml', 'Cache-Control': 'no-store' } });
}
