import { NextResponse } from 'next/server';
import { parseVerifiedTwilioWebhook } from '@/lib/twilio';
import { getCommandAdminClient } from '@/lib/command-crm/supabase';
import { dispositionTransition } from '@/lib/command-crm/dialer-guard';
import { liveStatusEffect } from '@/lib/command-crm/dialer/live';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ok = () => NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });

/**
 * Status callbacks for the lead's leg of a Command live-dialer call. Twilio
 * signs them; the browser leg's CallSid (ParentCallSid here) is the key in
 * call_logs and command_dial_attempts. Writes call status, the attempt outcome
 * and, when the lead never answered, releases the entry with an automatic
 * no-answer / busy disposition. An answered call stays with the agent until
 * they save a disposition.
 */
export async function POST(req: Request) {
  const verified = await parseVerifiedTwilioWebhook(req);
  if (!verified.ok) return verified.response;
  const form = verified.form;
  const parentSid = String(form.get('ParentCallSid') ?? '').trim();
  const childStatus = String(form.get('CallStatus') ?? '');
  if (!/^CA[0-9a-f]{32}$/i.test(parentSid)) return ok();
  const admin = getCommandAdminClient();
  if (!admin) return NextResponse.json({ ok: false, error: 'unavailable' }, { status: 503 });

  const { data: attempt } = await admin.from('command_dial_attempts')
    .select('id,workspace_id,entry_id,session_id,outcome,disposition,dial_list_id').eq('provider', 'twilio').eq('provider_call_id', parentSid).maybeSingle();
  if (!attempt) return ok();

  const answeredBefore = attempt.outcome === 'bridged';
  const duration = Number(String(form.get('CallDuration') ?? ''));
  // Callbacks can arrive out of order: a completed leg that carried talk time was answered.
  const effect = liveStatusEffect(childStatus, answeredBefore || (Number.isFinite(duration) && duration > 0));
  if (!effect) return ok();
  const now = new Date();

  const logUpdate: Record<string, unknown> = { status: effect.callLogStatus };
  if (effect.phase === 'answered' && childStatus === 'completed') {
    logUpdate.ended_at = now.toISOString();
    if (Number.isFinite(duration) && duration >= 0) logUpdate.duration_seconds = Math.round(duration);
  }
  if (effect.phase === 'ended') {
    logUpdate.ended_at = now.toISOString();
    logUpdate.duration_seconds = Number.isFinite(duration) && duration >= 0 ? Math.round(duration) : 0;
  }
  if (effect.phase === 'answered' && childStatus !== 'completed') logUpdate.answered_by = 'lead';
  await admin.from('call_logs').update(logUpdate).eq('provider', 'twilio').eq('provider_call_id', parentSid);

  // An already-dispositioned attempt is final; late or duplicate callbacks only touch the call log.
  if (attempt.disposition) return ok();
  // Never move a call backwards (e.g. a late "ringing" after "answered").
  if (answeredBefore && effect.phase === 'ringing') return ok();

  if (effect.phase === 'ended' && effect.autoDisposition && !answeredBefore) {
    const { data: list } = await admin.from('dial_lists').select('min_attempt_gap_minutes').eq('id', attempt.dial_list_id).maybeSingle();
    const t = dispositionTransition(effect.autoDisposition, now, Number(list?.min_attempt_gap_minutes) || undefined);
    await admin.from('command_dial_attempts').update({ outcome: effect.outcome, disposition: effect.autoDisposition, completed_at: now.toISOString() }).eq('id', attempt.id);
    await admin.from('dial_list_entries').update({
      state: t.state, next_eligible_at: t.nextEligibleAt, last_disposition: effect.autoDisposition, claimed_by_session_id: null, claimed_at: null, updated_at: now.toISOString(),
    }).eq('id', attempt.entry_id);
    await admin.from('dialer_session_lines_v2').update({ state: effect.lineState, updated_at: now.toISOString() }).eq('session_id', attempt.session_id).eq('entry_id', attempt.entry_id);
    return ok();
  }

  await admin.from('command_dial_attempts').update({ outcome: effect.outcome }).eq('id', attempt.id);
  await admin.from('dialer_session_lines_v2').update({ state: effect.lineState, updated_at: now.toISOString() }).eq('session_id', attempt.session_id).eq('entry_id', attempt.entry_id);
  return ok();
}
