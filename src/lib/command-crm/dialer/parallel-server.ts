import twilio from "twilio";
import { getTwilioClient, publicBaseUrl } from "@/lib/twilio";
import { dispositionTransition } from "../dialer-guard";
import { twilioCallerId } from "../twilio-status";
import type { AgentTarget, DialerProvider } from "./provider";
import { refusalMessage } from "./live";
import { evaluateEntry, releaseForDecision, type LiveEntry, type LiveList } from "./live-server";
import {
  ABANDON_WINDOW_DAYS, OPT_OUT_CONFIRMATION, SAFE_HARBOR_MESSAGE, abandonStats, conferenceName, effectiveParallelLines, slotsToFill,
  type AbandonStats, type ParallelAttempt, type ParallelSession, type ParallelStore, type ParallelTelephony,
} from "./parallel";
import { loadLeadHistory, type AdminClient, type LeadCard } from "./session";

type Row = Record<string, unknown>;

export const PARALLEL_PATHS = {
  answer: "/api/twilio/voice/parallel/answer",
  status: "/api/twilio/voice/parallel/status",
  amd: "/api/twilio/voice/parallel/amd",
  optout: "/api/twilio/voice/parallel/optout",
  conference: "/api/twilio/voice/parallel/conference",
} as const;

// ---------------------------------------------------------------------------
// TwiML. No <Record>, conference recording explicitly off, silence while waiting.

/** Agent's browser leg: waits silently in the session conference; ending it ends the conference. */
export function agentConferenceTwiml(sessionId: string, conferenceStatusUrl: string) {
  const vr = new twilio.twiml.VoiceResponse();
  const dial = vr.dial();
  dial.conference(
    {
      beep: "false", startConferenceOnEnter: true, endConferenceOnExit: true, waitUrl: "", record: "do-not-record",
      statusCallback: conferenceStatusUrl, statusCallbackEvent: ["end"], statusCallbackMethod: "POST",
    },
    conferenceName(sessionId),
  );
  return vr.toString();
}

/** Winning lead: joins the agent's conference immediately. */
export function leadJoinTwiml(sessionId: string) {
  const vr = new twilio.twiml.VoiceResponse();
  const dial = vr.dial();
  dial.conference({ beep: "false", startConferenceOnEnter: false, endConferenceOnExit: false, waitUrl: "", record: "do-not-record" }, conferenceName(sessionId));
  return vr.toString();
}

/** Abandoned answer: identification, callback number, press 9 to opt out, then hang up. */
export function safeHarborTwiml(optOutUrl: string, message = SAFE_HARBOR_MESSAGE) {
  const vr = new twilio.twiml.VoiceResponse();
  const gather = vr.gather({ input: ["dtmf"], numDigits: 1, timeout: 4, action: optOutUrl, method: "POST", actionOnEmptyResult: false });
  gather.say(message);
  vr.hangup();
  return vr.toString();
}

export function optOutTwiml(optedOut: boolean) {
  const vr = new twilio.twiml.VoiceResponse();
  if (optedOut) vr.say(OPT_OUT_CONFIRMATION);
  vr.hangup();
  return vr.toString();
}

export function hangupTwiml() {
  const vr = new twilio.twiml.VoiceResponse();
  vr.hangup();
  return vr.toString();
}

// ---------------------------------------------------------------------------
// Live Twilio provider. Implements the shared DialerProvider operations used by
// the simulated dialer (hangup / bridgeToAgent / playAbandonMessage); placing a
// call is `placeLiveCall` because live calls resolve by webhook, not by a
// simulated outcome.

export type LivePlaceRequest = { to: string; from: string; sessionId: string; batch: number; line: number };

export class LiveTwilioDialerProvider implements Omit<DialerProvider, "placeCall">, ParallelTelephony {
  readonly name = "twilio" as const;
  constructor(private readonly client = getTwilioClient(), private readonly base = publicBaseUrl()) {}

  async placeLiveCall(req: LivePlaceRequest): Promise<string> {
    const call = await this.client.calls.create({
      to: req.to,
      from: req.from,
      url: `${this.base}${PARALLEL_PATHS.answer}?batch=${req.batch}`,
      method: "POST",
      timeout: 25,
      record: false,
      statusCallback: `${this.base}${PARALLEL_PATHS.status}`,
      statusCallbackMethod: "POST",
      statusCallbackEvent: ["initiated", "ringing", "answered", "completed"],
      machineDetection: "Enable",
      asyncAmd: "true",
      asyncAmdStatusCallback: `${this.base}${PARALLEL_PATHS.amd}`,
      asyncAmdStatusCallbackMethod: "POST",
    });
    return call.sid;
  }

  /** Ringing/queued legs are cancelled; live legs are completed. Already-ended calls are ignored. */
  async endCall(callSid: string) {
    try {
      const call = await this.client.calls(callSid).fetch();
      if (["queued", "ringing", "initiated"].includes(call.status)) await this.client.calls(callSid).update({ status: "canceled" });
      else if (call.status === "in-progress") await this.client.calls(callSid).update({ status: "completed" });
    } catch {
      // Ended or unknown: nothing to do.
    }
  }

  async hangup(callId: string) {
    await this.endCall(callId);
  }

  /** Live bridging is done inside the answer webhook (leadJoinTwiml) so it never waits on a REST round trip. */
  async bridgeToAgent(_callId: string, _target: AgentTarget): Promise<void> {
    throw new Error("BRIDGE_IN_ANSWER_WEBHOOK");
  }

  async playAbandonMessage(callId: string) {
    await this.client.calls(callId).update({ twiml: safeHarborTwiml(`${this.base}${PARALLEL_PATHS.optout}`) });
  }

  async notifyAgent(agentCallSid: string, content: Record<string, string | number>) {
    await this.client.calls(agentCallSid).userDefinedMessages.create({ content: JSON.stringify(content) });
  }
}

// ---------------------------------------------------------------------------
// Supabase-backed race store.

const ACTIVE_LINE_STATES = ["dialing", "ringing"];

export class SupabaseParallelStore implements ParallelStore {
  constructor(private readonly admin: AdminClient) {}

  async getAttempt(callSid: string): Promise<ParallelAttempt | null> {
    const { data } = await this.admin.from("command_dial_attempts")
      .select("id,provider_call_id,session_id,entry_id,workspace_id,dial_list_id,outcome,disposition,metadata")
      .eq("provider", "twilio").eq("provider_call_id", callSid).maybeSingle();
    const meta = (data?.metadata || {}) as Row;
    if (!data || meta.mode !== "parallel") return null;
    return {
      id: String(data.id), callSid, sessionId: String(data.session_id), entryId: String(data.entry_id), workspaceId: String(data.workspace_id),
      listId: String(data.dial_list_id), contactId: String(meta.contactId || ""), lineNumber: Number(meta.line) || 1, batch: Number(meta.batch),
      outcome: String(data.outcome), disposition: (data.disposition as string | null) ?? null, phone: String(meta.phone || ""),
    };
  }

  async getSession(sessionId: string): Promise<ParallelSession | null> {
    const { data } = await this.admin.from("dialer_sessions_v2").select("id,status,batch_count,workspace_id,dial_list_id").eq("id", sessionId).maybeSingle();
    if (!data) return null;
    return { id: String(data.id), status: String(data.status), batchCount: Number(data.batch_count) || 0, workspaceId: String(data.workspace_id), listId: String(data.dial_list_id) };
  }

  /** Single conditional UPDATE: exactly one answer per batch can move batch_count forward. */
  async claimBridge(sessionId: string, batch: number) {
    const { data, error } = await this.admin.from("dialer_sessions_v2")
      .update({ batch_count: batch + 1, updated_at: new Date().toISOString() })
      .eq("id", sessionId).eq("batch_count", batch).eq("status", "active").select("id");
    return !error && Array.isArray(data) && data.length === 1;
  }

  async updateAttempt(id: string, patch: { outcome?: string; disposition?: string | null; completed?: boolean }) {
    const row: Row = {};
    if (patch.outcome) row.outcome = patch.outcome;
    if (patch.disposition !== undefined) row.disposition = patch.disposition;
    if (patch.completed || patch.disposition) row.completed_at = new Date().toISOString();
    await this.admin.from("command_dial_attempts").update(row).eq("id", id);
  }

  async setLine(sessionId: string, lineNumber: number, state: string, callSid: string) {
    await this.admin.from("dialer_session_lines_v2").update({ state, updated_at: new Date().toISOString() })
      .eq("session_id", sessionId).eq("line_number", lineNumber).eq("provider_call_id", callSid);
  }

  async activeLegs(sessionId: string, exceptCallSid: string) {
    const { data } = await this.admin.from("dialer_session_lines_v2").select("provider_call_id,state").eq("session_id", sessionId).in("state", ACTIVE_LINE_STATES);
    return ((data || []) as Array<{ provider_call_id: string | null }>).map((r) => r.provider_call_id || "").filter((sid) => /^CA[0-9a-f]{32}$/i.test(sid) && sid !== exceptCallSid);
  }

  async releaseEntry(attempt: ParallelAttempt, how: { requeue: true } | { disposition: "no_answer" | "busy" | "voicemail" | "abandoned" }) {
    const now = new Date();
    if ("requeue" in how) {
      await this.admin.from("dial_list_entries").update({ state: "queued", claimed_by_session_id: null, claimed_at: null, updated_at: now.toISOString() })
        .eq("id", attempt.entryId).eq("claimed_by_session_id", attempt.sessionId);
      return;
    }
    const { data: list } = await this.admin.from("dial_lists").select("min_attempt_gap_minutes").eq("id", attempt.listId).maybeSingle();
    const t = dispositionTransition(how.disposition, now, Number(list?.min_attempt_gap_minutes) || undefined);
    await this.admin.from("dial_list_entries").update({
      state: t.state, next_eligible_at: t.nextEligibleAt, last_disposition: how.disposition, claimed_by_session_id: null, claimed_at: null, updated_at: now.toISOString(),
    }).eq("id", attempt.entryId).eq("claimed_by_session_id", attempt.sessionId);
    await this.admin.from("call_logs").update({ disposition: how.disposition }).eq("provider", "twilio").eq("provider_call_id", attempt.callSid);
  }

  async logCall(callSid: string, patch: { status?: string; answeredBy?: string; ended?: boolean; durationSeconds?: number }) {
    const row: Row = {};
    if (patch.status) row.status = patch.status;
    if (patch.answeredBy) row.answered_by = patch.answeredBy;
    if (patch.ended) row.ended_at = new Date().toISOString();
    if (patch.durationSeconds !== undefined && Number.isFinite(patch.durationSeconds) && patch.durationSeconds >= 0) row.duration_seconds = Math.round(patch.durationSeconds);
    if (Object.keys(row).length) await this.admin.from("call_logs").update(row).eq("provider", "twilio").eq("provider_call_id", callSid);
  }

  async suppress(attempt: ParallelAttempt) {
    if (!/^\+[1-9][0-9]{7,14}$/.test(attempt.phone)) return;
    await this.admin.from("suppression_list").upsert(
      { workspace_id: attempt.workspaceId, phone_e164: attempt.phone, reason: "dnc", source: "abandon_message_opt_out" },
      { onConflict: "workspace_id,phone_e164", ignoreDuplicates: true },
    );
    await this.admin.from("dial_list_entries").update({ state: "suppressed", claimed_by_session_id: null, claimed_at: null, skip_reason: "opt_out:abandon_message", updated_at: new Date().toISOString() }).eq("id", attempt.entryId);
    if (attempt.contactId) {
      await this.admin.from("activity_events").insert({
        workspace_id: attempt.workspaceId, contact_id: attempt.contactId, kind: "call",
        body: "Pressed 9 on the missed-call message: added to the do-not-call list.", created_by: null, created_by_label: "Power dialer",
      });
    }
  }

  async agentCallSid(sessionId: string) {
    const { data } = await this.admin.from("call_logs").select("provider_call_id")
      .eq("provider", "twilio").eq("raw_payload->>source", "command_parallel_agent").eq("raw_payload->>sessionId", sessionId)
      .order("started_at", { ascending: false }).limit(1);
    const sid = ((data || []) as Array<{ provider_call_id: string }>)[0]?.provider_call_id || null;
    return sid && /^CA[0-9a-f]{32}$/i.test(sid) ? sid : null;
  }
}

/** Retry briefly: a very fast answer can arrive before the attempt row from placeLiveCall is written. */
export async function getAttemptWithRetry(store: ParallelStore, callSid: string, tries = 4, waitMs = 250) {
  for (let i = 0; i < tries; i++) {
    const attempt = await store.getAttempt(callSid);
    if (attempt) return attempt;
    await new Promise((r) => setTimeout(r, waitMs));
  }
  return null;
}

// ---------------------------------------------------------------------------
// Abandonment rate (rolling 30 days, parallel attempts in the workspace).

export async function workspaceAbandonStats(admin: AdminClient, workspaceId: string, now = new Date()): Promise<AbandonStats> {
  const since = new Date(now.valueOf() - ABANDON_WINDOW_DAYS * 86_400_000).toISOString();
  const { data } = await admin.from("command_dial_attempts").select("outcome")
    .eq("workspace_id", workspaceId).eq("metadata->>mode", "parallel").gte("attempted_at", since).in("outcome", ["bridged", "abandoned"]).limit(50_000);
  return abandonStats(((data || []) as Array<{ outcome: string }>).map((r) => r.outcome));
}

// ---------------------------------------------------------------------------
// Line fill: claim, guard, and place up to the effective line count.

export type ParallelSessionRow = { id: string; workspace_id: string; dial_list_id: string; status: string; requested_lines: number; effective_lines: number; batch_count: number };
export type PlacedLine = { line: number; entryId: string; card: LeadCard | null };
export type FillResult = {
  placed: PlacedLine[];
  decisions: Row[];
  emptyQueue: boolean;
  blocked: null | "agent_busy" | "not_active";
  stats: AbandonStats;
  effectiveLines: number;
  reduced: boolean;
};

const MAX_CLAIM_ROUNDS = 25;

export async function agentBusy(admin: AdminClient, sessionId: string) {
  const { data } = await admin.from("command_dial_attempts").select("id").eq("session_id", sessionId).eq("outcome", "bridged").is("disposition", null).limit(1);
  return Boolean(data && data.length);
}

export async function fillParallelLines(
  admin: AdminClient,
  args: { userId: string; session: ParallelSessionRow; list: LiveList; provider: Pick<LiveTwilioDialerProvider, "placeLiveCall">; now?: Date },
): Promise<FillResult> {
  const { userId, session, list, provider } = args;
  const now = args.now || new Date();
  const stats = await workspaceAbandonStats(admin, session.workspace_id, now);
  const effectiveLines = effectiveParallelLines(session.requested_lines, stats);
  const reduced = effectiveLines < session.requested_lines;
  if (effectiveLines !== session.effective_lines) {
    await admin.from("dialer_sessions_v2").update({ effective_lines: effectiveLines, updated_at: now.toISOString() }).eq("id", session.id);
  }
  const base: FillResult = { placed: [], decisions: [], emptyQueue: false, blocked: null, stats, effectiveLines, reduced };
  if (session.status !== "active") return { ...base, blocked: "not_active" };
  if (await agentBusy(admin, session.id)) return { ...base, blocked: "agent_busy" };

  const { data: lineRows } = await admin.from("dialer_session_lines_v2").select("line_number,state").eq("session_id", session.id);
  const lines = (lineRows || []) as Array<{ line_number: number; state: string }>;
  const slots = slotsToFill(effectiveLines, lines.map((l) => l.state));
  const busyLines = new Set(lines.filter((l) => ["dialing", "ringing", "answered", "bridged"].includes(l.state)).map((l) => l.line_number));
  const freeLines = [1, 2, 3].filter((n) => !busyLines.has(n)).slice(0, slots);
  const callerId = twilioCallerId();
  if (!callerId) return { ...base, blocked: "not_active" };

  let rounds = 0;
  for (const line of freeLines) {
    let placedHere = false;
    while (!placedHere && rounds < MAX_CLAIM_ROUNDS) {
      rounds += 1;
      const claimAt = new Date();
      const { data, error } = await admin.rpc("command_claim_dial_list_entries", { p_session_id: session.id, p_limit: 1, p_now: claimAt.toISOString() });
      if (error) throw new Error("CLAIM_FAILED");
      const row = ((data || []) as Array<{ entry_id: string }>)[0];
      if (!row) { base.emptyQueue = true; break; }
      const { data: entryRow } = await admin.from("dial_list_entries").select("id,contact_id,attempts,last_disposition").eq("id", row.entry_id).maybeSingle();
      if (!entryRow) continue;
      const entry = entryRow as LiveEntry;
      // Same server-side guard as single-line: consent, DNC/suppression, 8am–9pm lead-local, attempt limits.
      const { result, card } = await evaluateEntry(admin, session.workspace_id, list, entry, claimAt, false);
      if (!result.ok) {
        await releaseForDecision(admin, entry.id, result.decision, claimAt);
        base.decisions.push({ entryId: entry.id, lead: card?.name || "Lead", action: result.decision.action, reason: result.decision.reason, message: refusalMessage(result.decision) });
        continue;
      }
      let callSid: string;
      try {
        callSid = await provider.placeLiveCall({ to: result.phone, from: callerId, sessionId: session.id, batch: session.batch_count, line });
      } catch {
        await admin.from("dial_list_entries").update({ state: "queued", claimed_by_session_id: null, claimed_at: null, updated_at: claimAt.toISOString() }).eq("id", entry.id);
        base.decisions.push({ entryId: entry.id, lead: card?.name || "Lead", action: "skip", reason: "call_failed", message: "Twilio could not start the call" });
        return base;
      }
      await admin.from("command_dial_attempts").insert({
        workspace_id: session.workspace_id, dial_list_id: session.dial_list_id, entry_id: entry.id, session_id: session.id,
        provider: "twilio", provider_call_id: callSid, outcome: "dialing", disposition: null, attempted_at: claimAt.toISOString(), completed_at: null,
        metadata: { live: true, mode: "parallel", batch: session.batch_count, line, contactId: entry.contact_id, phone: result.phone, by: userId },
      });
      await Promise.all([
        admin.from("call_logs").insert({
          workspace_id: session.workspace_id, lead_id: entry.contact_id, provider: "twilio", provider_call_id: callSid, direction: "outbound",
          from_number: callerId, to_number: result.phone, started_at: claimAt.toISOString(), status: "initiated",
          raw_payload: { source: "command_parallel_dialer", sessionId: session.id, entryId: entry.id, line, by: userId },
        }),
        admin.from("dial_list_entries").update({ attempts: entry.attempts + 1, last_attempt_at: claimAt.toISOString(), defer_reason: null, skip_reason: null, updated_at: claimAt.toISOString() }).eq("id", entry.id),
        admin.from("dialer_session_lines_v2").upsert(
          { session_id: session.id, line_number: line, entry_id: entry.id, provider_call_id: callSid, state: "dialing", updated_at: claimAt.toISOString() },
          { onConflict: "session_id,line_number" },
        ),
      ]);
      const full = card ? { ...card, history: await loadLeadHistory(admin, session.workspace_id, card.contactId) } : null;
      base.placed.push({ line, entryId: entry.id, card: full });
      placedHere = true;
    }
    if (base.emptyQueue || rounds >= MAX_CLAIM_ROUNDS) break;
  }
  return base;
}
