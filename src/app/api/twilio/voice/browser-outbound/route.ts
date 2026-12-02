import { NextResponse } from 'next/server';
import twilio from 'twilio';
import { parseVerifiedTwilioWebhook, publicBaseUrl } from '@/lib/twilio';
import { twilioCallerId, twilioLiveDialingEnabled } from '@/lib/command-crm/twilio-status';

export const runtime = 'nodejs';

function xml(res: twilio.twiml.VoiceResponse) {
  return new NextResponse(res.toString(), {
    headers: { 'Content-Type': 'text/xml' },
  });
}

// TwiML for browser-initiated outbound calls (manual dial pad).
// Twilio Voice SDK sends params: To
export async function POST(req: Request) {
  const verified = await parseVerifiedTwilioWebhook(req);
  if (!verified.ok) return verified.response;

  const form = verified.form;
  const toRaw = String(form.get('To') ?? '').trim();

  const vr = new twilio.twiml.VoiceResponse();
  // Defense in depth: tokens are only issued with live dialing on, but never dial while it is off.
  if (!twilioLiveDialingEnabled()) {
    vr.say('Live dialing is disabled.');
    vr.hangup();
    return xml(vr);
  }
  if (!toRaw) {
    vr.say('Missing destination number.');
    vr.hangup();
    return xml(vr);
  }

  const callerId = twilioCallerId();
  if (!callerId) {
    vr.say('Caller ID is not configured.');
    vr.hangup();
    return xml(vr);
  }
  vr.say({ voice: 'alice' }, 'Connecting your call.');

  const dial = vr.dial({
    callerId,
    timeout: 20,
    record: 'record-from-answer',
    recordingStatusCallback: `${publicBaseUrl()}/api/twilio/voice/recording-status`,
    recordingStatusCallbackMethod: 'POST',
  });
  dial.number(toRaw);

  return xml(vr);
}
