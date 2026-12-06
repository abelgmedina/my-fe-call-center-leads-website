import { NextResponse } from 'next/server';
import { parseVerifiedTwilioWebhook, publicBaseUrl } from '@/lib/twilio';
import { twilioCallerId, twilioLiveDialingEnabled } from '@/lib/command-crm/twilio-status';
import { getCommandAdminClient } from '@/lib/command-crm/supabase';
import { asUuid, commandUserFromClient, liveDialTwiml, liveRefusalTwiml, parseLiveDialParams, refusalMessage } from '@/lib/command-crm/dialer/live';
import { LIST_COLUMNS, evaluateEntry, releaseForDecision, type LiveEntry, type LiveList } from '@/lib/command-crm/dialer/live-server';
import { parallelDialingFlag } from '@/lib/command-crm/dialer/parallel';
import { PARALLEL_PATHS, agentConferenceTwiml } from '@/lib/command-crm/dialer/parallel-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function xml(body: string) {
  return new NextResponse(body, { headers: { 'Content-Type': 'text/xml', 'Cache-Control': 'no-store' } });
}

/**
 * TwiML for browser-initiated outbound calls (the Command live dialer).
 *
 * Twilio signs this request, so the caller identity (`From=client:command_<user>`)
 * is trustworthy. The destination number from the browser is NEVER used: the
 * lead is loaded from the claimed dial-list entry and the full guard (consent,
 * DNC, 8am–9pm lead-local window, attempt limits) runs again before dialing.
 * Calls are not recorded here until a recording disclosure and consent policy
 * is approved. With live dialing off nothing is dialed.
 */
export async function POST(req: Request) {
  const verified = await parseVerifiedTwilioWebhook(req);
  if (!verified.ok) return verified.response;
  const form = verified.form;

  // Defense in depth: tokens are only issued with live dialing on, but never dial while it is off.
  if (!twilioLiveDialingEnabled()) return xml(liveRefusalTwiml('Live dialing is disabled.'));

  const userId = commandUserFromClient(form.get('From'));
  // Power3 parallel: the browser only joins the session's conference. It never names a lead or a number.
  if (String(form.get('mode') ?? '') === 'parallel') return xml(await parallelAgentLeg(form, userId));
  const params = parseLiveDialParams(form);
  if (!userId || !params) return xml(liveRefusalTwiml('Start the call from a lead in the dialer.'));
  const callerId = twilioCallerId();
  if (!callerId) return xml(liveRefusalTwiml('Caller ID is not configured.'));
  const callSid = String(form.get('CallSid') ?? '').trim();
  if (!/^CA[0-9a-f]{32}$/i.test(callSid)) return xml(liveRefusalTwiml('The call could not be started.'));
  const admin = getCommandAdminClient();
  if (!admin) return xml(liveRefusalTwiml('The dialer is unavailable.'));

  try {
    const { data: session } = await admin.from('dialer_sessions_v2')
      .select('id,workspace_id,dial_list_id,agent_profile_id,status').eq('id', params.sessionId).eq('provider', 'twilio').maybeSingle();
    if (!session || session.status !== 'active') return xml(liveRefusalTwiml('That dialer session is not active.'));
    const { data: profile } = await admin.from('agent_profiles').select('id').eq('id', session.agent_profile_id || '').eq('user_id', userId).maybeSingle();
    if (!profile) return xml(liveRefusalTwiml('That session belongs to another agent.'));

    const { data: entryRow } = await admin.from('dial_list_entries').select('id,contact_id,attempts,last_disposition,state,claimed_by_session_id')
      .eq('id', params.entryId).eq('dial_list_id', session.dial_list_id).maybeSingle();
    if (!entryRow || entryRow.state !== 'dialing' || entryRow.claimed_by_session_id !== session.id) return xml(liveRefusalTwiml('That lead is no longer reserved for you.'));
    const { data: listRow } = await admin.from('dial_lists').select(LIST_COLUMNS).eq('id', session.dial_list_id).eq('workspace_id', session.workspace_id).maybeSingle();
    if (!listRow || (listRow as LiveList).status !== 'active') return xml(liveRefusalTwiml('That dial list is not active.'));
    const list = listRow as LiveList;

    const now = new Date();
    const entry = entryRow as LiveEntry;
    const acknowledged = list.mode === 'manual' && String(form.get('ack') ?? '') === '1';
    const { result } = await evaluateEntry(admin, session.workspace_id, list, entry, now, acknowledged);
    if (!result.ok) {
      await releaseForDecision(admin, entry.id, result.decision, now);
      await admin.from('dialer_session_lines_v2').update({ state: 'idle', entry_id: null, provider_call_id: null, updated_at: now.toISOString() }).eq('session_id', session.id);
      return xml(liveRefusalTwiml(`Not dialing. ${refusalMessage(result.decision)}.`));
    }

    const attempt = await admin.from('command_dial_attempts').insert({
      workspace_id: session.workspace_id, dial_list_id: session.dial_list_id, entry_id: entry.id, session_id: session.id,
      provider: 'twilio', provider_call_id: callSid, outcome: 'dialing', disposition: null, attempted_at: now.toISOString(), completed_at: null,
      metadata: { live: true, by: userId, ...(acknowledged ? { manualAcknowledgement: { by: userId, at: now.toISOString() } } : {}) },
    });
    // 23505 = Twilio retried this webhook; the first request already recorded the attempt.
    if (attempt.error && attempt.error.code !== '23505') return xml(liveRefusalTwiml('The call could not be recorded, so it was not placed.'));
    if (!attempt.error) {
      await admin.from('call_logs').insert({
        workspace_id: session.workspace_id, lead_id: entry.contact_id, provider: 'twilio', provider_call_id: callSid, direction: 'outbound',
        from_number: callerId, to_number: result.phone, started_at: now.toISOString(), status: 'initiated',
        raw_payload: { source: 'command_live_dialer', sessionId: session.id, entryId: entry.id, by: userId },
      });
      await admin.from('dial_list_entries').update({ attempts: entry.attempts + 1, last_attempt_at: now.toISOString(), defer_reason: null, skip_reason: null, updated_at: now.toISOString() }).eq('id', entry.id);
      await admin.from('dialer_session_lines_v2').upsert(
        { session_id: session.id, line_number: 1, entry_id: entry.id, provider_call_id: callSid, state: 'dialing', updated_at: now.toISOString() },
        { onConflict: 'session_id,line_number' },
      );
    }
    return xml(liveDialTwiml({ callerId, phone: result.phone, statusUrl: `${publicBaseUrl()}/api/twilio/voice/command-status` }));
  } catch {
    return xml(liveRefusalTwiml('The dialer is unavailable, so the call was not placed.'));
  }
}

/**
 * Agent leg for Power3 parallel dialing (flag COMMAND_PARALLEL_DIALING_ENABLED).
 * Validates the session belongs to this agent, records the agent CallSid (for
 * the instant screen-pop push), and parks the agent in a silent conference.
 */
async function parallelAgentLeg(form: FormData, userId: string | null): Promise<string> {
  if (!parallelDialingFlag()) return liveRefusalTwiml('Parallel dialing is off.');
  const sessionId = asUuid(String(form.get('sessionId') ?? ''));
  const callSid = String(form.get('CallSid') ?? '').trim();
  if (!userId || !sessionId || !/^CA[0-9a-f]{32}$/i.test(callSid)) return liveRefusalTwiml('Start the session from the power dialer.');
  const admin = getCommandAdminClient();
  if (!admin) return liveRefusalTwiml('The dialer is unavailable.');
  try {
    const { data: session } = await admin.from('dialer_sessions_v2')
      .select('id,workspace_id,agent_profile_id,status,requested_lines').eq('id', sessionId).eq('provider', 'twilio').maybeSingle();
    if (!session || session.status !== 'active' || Number(session.requested_lines) < 2) return liveRefusalTwiml('That parallel session is not active.');
    const { data: profile } = await admin.from('agent_profiles').select('id').eq('id', session.agent_profile_id || '').eq('user_id', userId).maybeSingle();
    if (!profile) return liveRefusalTwiml('That session belongs to another agent.');
    await admin.from('call_logs').insert({
      workspace_id: session.workspace_id, lead_id: null, provider: 'twilio', provider_call_id: callSid, direction: 'outbound',
      from_number: null, to_number: null, started_at: new Date().toISOString(), status: 'in-progress',
      raw_payload: { source: 'command_parallel_agent', sessionId, by: userId },
    });
    return agentConferenceTwiml(sessionId, `${publicBaseUrl()}${PARALLEL_PATHS.conference}`);
  } catch {
    return liveRefusalTwiml('The dialer is unavailable.');
  }
}
