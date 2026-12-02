import { NextResponse } from 'next/server';
import { jwt } from 'twilio';
import { requireEnv } from '@/lib/twilio';
import { requireInternalAgent } from '@/lib/auth';
import { getCommandIdentity } from '@/lib/command-crm/auth';
import { LIVE_DIALING_DISABLED, twilioLiveDialingEnabled } from '@/lib/command-crm/twilio-status';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** Legacy internal login first, then the Command (Supabase) login for an agency member. */
async function voiceIdentity(): Promise<string | null> {
  try {
    const agent = await requireInternalAgent();
    return `agent_${agent.id}`;
  } catch {}
  try {
    const identity = await getCommandIdentity();
    if (identity && ['owner', 'admin', 'agent'].includes(identity.role)) return `command_${identity.userId}`;
  } catch {}
  return null;
}

export async function GET() {
  const identity = await voiceIdentity();
  if (!identity) return NextResponse.json({ error: 'Not signed in' }, { status: 401, headers: NO_STORE });

  // No voice token (so no browser calls) unless every live-dialing switch is on.
  if (!twilioLiveDialingEnabled()) return NextResponse.json(LIVE_DIALING_DISABLED, { status: 403, headers: NO_STORE });

  const accountSid = requireEnv('TWILIO_ACCOUNT_SID');
  const apiKey = requireEnv('TWILIO_API_KEY_SID');
  const apiSecret = requireEnv('TWILIO_API_KEY_SECRET');
  const twimlAppSid = requireEnv('TWILIO_TWIML_APP_SID');

  const AccessToken = jwt.AccessToken;
  const VoiceGrant = AccessToken.VoiceGrant;
  const grant = new VoiceGrant({ outgoingApplicationSid: twimlAppSid, incomingAllow: true });
  const token = new AccessToken(accountSid, apiKey, apiSecret, { identity, ttl: 60 * 60 });
  token.addGrant(grant);

  return NextResponse.json({ identity, token: token.toJwt(), outgoingEnabled: true }, { headers: NO_STORE });
}
