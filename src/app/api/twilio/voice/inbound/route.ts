import { NextResponse } from 'next/server';
import twilio from 'twilio';
import { db } from '@/lib/db';
import { parseVerifiedTwilioWebhook, publicBaseUrl } from '@/lib/twilio';
import { getCommandAdminClient } from '@/lib/command-crm/supabase';
import { INBOUND_BROWSER_TIMEOUT_SECONDS, inboundDialAction, resolveInboundBrowserIdentities } from '@/lib/command-crm/inbound-client';

export const runtime = 'nodejs';

function xml(res: twilio.twiml.VoiceResponse) {
  return new NextResponse(res.toString(), {
    headers: { 'Content-Type': 'text/xml' },
  });
}

export async function POST(req: Request) {
  const verified = await parseVerifiedTwilioWebhook(req);
  if (!verified.ok) return verified.response;

  const { searchParams } = new URL(req.url);
  const step = String(searchParams.get('step') ?? '');
  const form = verified.form;
  const from = String(form?.get('From') ?? searchParams.get('from') ?? '');
  const callSid = String(form?.get('CallSid') ?? searchParams.get('callSid') ?? '');

  // Log inbound calls so /agent can label them + ledger them for reporting.
  try {
    db.prepare(
      `insert into call_events (created_at, lead_id, call_type, from_number, to_number, state, bucket, call_sid, status)
       values (?, null, 'INBOUND_ADS', ?, null, null, null, ?, 'received')`
    ).run(Date.now(), from, callSid);
  } catch {}

  try {
    // canonical ledger
    const { upsertCall } = await import('@/lib/ledger');
    upsertCall({
      call_sid: callSid || 'UNKNOWN',
      direction: 'inbound',
      from_number: from,
      to_number: String(form?.get('To') ?? ''),
      buyer_code: 'upline_internal',
      campaign_code: 'unattributed',
      status: 'received',
    });
  } catch {}

  const vr = new twilio.twiml.VoiceResponse();

  // If Twilio didn't send the expected payload, fail gracefully (prevents "application error").
  if (!callSid) {
    vr.say('Sorry—there was a system error. Please try again in a moment.');
    vr.hangup();
    return xml(vr);
  }

  // Recording disclosure (CA is two-party consent; keep disclosure first).
  vr.say('This call may be recorded for quality and training.');

  // Ring the Command owner's browser phone (command_<user id>) for ~15s.
  // If no browser is registered or the owner cannot be resolved, the legacy
  // agent_abel identity is used. Missed calls still go to /dial-status, which
  // forwards to Abel's cell and then the busy menu.
  const identities = await resolveInboundBrowserIdentities(getCommandAdminClient());
  const dial = vr.dial({
    timeout: INBOUND_BROWSER_TIMEOUT_SECONDS,
    action: inboundDialAction(publicBaseUrl(), callSid, from),
    method: 'POST',
    record: 'record-from-answer',
    recordingStatusCallback: `${publicBaseUrl()}/api/twilio/voice/recording-status`,
    recordingStatusCallbackMethod: 'POST',
  });
  for (const identity of identities) dial.client(identity);
  return xml(vr);
}

