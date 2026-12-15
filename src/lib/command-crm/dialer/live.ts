import twilio from "twilio";
import {
  attemptsOnLeadLocalDay, evaluateDialability, resolveLeadTimezones,
  type DialDisposition, type DialMode, type GuardResult,
} from "../dialer-guard";
import { normalizeCommandPhone } from "../intake-normalize";

/**
 * Pure helpers for the live (Twilio browser) single-line dialer. Nothing here
 * touches the network or the database, so every rule can be unit tested.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const asUuid = (value: unknown): string | null => (typeof value === "string" && UUID.test(value) ? value : null);

/** Voice SDK identity minted by /api/twilio/token for the Command login: `command_<supabase user id>`. */
export function commandIdentityPrefix(userId: string) {
  return `command_${userId}`;
}

/** The signed `From` of a browser-originated call is `client:<identity>`. Returns the Command user id, or null for any other caller. */
export function commandUserFromClient(from: unknown): string | null {
  if (typeof from !== "string") return null;
  const match = /^client:command_([0-9a-f-]{36})$/i.exec(from.trim());
  return match ? asUuid(match[1]) : null;
}

/** Custom parameters the browser sends with Device.connect. The destination number is never trusted: it is re-read from the lead. */
export function parseLiveDialParams(form: { get(name: string): unknown }) {
  const sessionId = asUuid(form.get("sessionId"));
  const entryId = asUuid(form.get("entryId"));
  return sessionId && entryId ? { sessionId, entryId } : null;
}

export type LiveAttemptOutcome = "dialing" | "bridged" | "busy" | "no_answer" | "failed";
export type LiveStatusEffect = {
  /** Where the line is in its life: still ringing, answered (agent is talking), or over without an answer. */
  phase: "ringing" | "answered" | "ended";
  callLogStatus: string;
  outcome: LiveAttemptOutcome;
  /** Set only when the call ended without ever being answered: the entry is released with this disposition. */
  autoDisposition: Extract<DialDisposition, "busy" | "no_answer"> | null;
  lineState: "ringing" | "bridged" | "busy" | "no_answer";
};

/** Maps the status Twilio reports for the lead's leg (`<Number statusCallback>`) onto our attempt/line model. */
export function liveStatusEffect(callStatus: unknown, answered: boolean): LiveStatusEffect | null {
  const status = typeof callStatus === "string" ? callStatus.trim().toLowerCase() : "";
  switch (status) {
    case "initiated":
    case "queued":
    case "ringing":
      return { phase: "ringing", callLogStatus: status === "ringing" ? "ringing" : "initiated", outcome: "dialing", autoDisposition: null, lineState: "ringing" };
    case "in-progress":
    case "answered":
      return { phase: "answered", callLogStatus: "in-progress", outcome: "bridged", autoDisposition: null, lineState: "bridged" };
    case "completed":
      return answered
        ? { phase: "answered", callLogStatus: "completed", outcome: "bridged", autoDisposition: null, lineState: "bridged" }
        : { phase: "ended", callLogStatus: "completed", outcome: "no_answer", autoDisposition: "no_answer", lineState: "no_answer" };
    case "busy":
      return { phase: "ended", callLogStatus: "busy", outcome: "busy", autoDisposition: "busy", lineState: "busy" };
    case "no-answer":
      return { phase: "ended", callLogStatus: "no-answer", outcome: "no_answer", autoDisposition: "no_answer", lineState: "no_answer" };
    case "failed":
    case "canceled":
      return { phase: "ended", callLogStatus: status, outcome: "failed", autoDisposition: "no_answer", lineState: "no_answer" };
    default:
      return null;
  }
}

export type LiveGuardInput = {
  list: { mode: DialMode; max_daily_attempts: number; max_total_attempts: number; min_attempt_gap_minutes: number };
  entry: { id: string; attempts: number; last_disposition: string | null };
  lead: { profile: Record<string, unknown>; consent: { source: string; timestamp: string; text: string | null; url: string | null } | null; rawPhone: string } | undefined;
  /** attempted_at of earlier attempts on this entry, newest first. */
  pastAttempts: string[];
  suppressedPhones: ReadonlySet<string>;
  now: Date;
  manualAcknowledged?: boolean;
};
export type LiveGuardResult =
  | { ok: true; phone: string; timezone: string }
  | { ok: false; decision: Exclude<GuardResult, { dialable: true }> };

/** The same consent / DNC / calling-window / attempt-limit guard the simulated dialer uses, applied to one lead. Fails closed. */
export function guardLiveEntry(input: LiveGuardInput): LiveGuardResult {
  const { list, entry, lead, pastAttempts, now } = input;
  let phone: string | null = null;
  try {
    phone = lead ? normalizeCommandPhone(lead.rawPhone) : null;
  } catch {
    phone = null;
  }
  if (!lead || !phone) return { ok: false, decision: { dialable: false, action: "skip", reason: "invalid_phone" } };
  const state = typeof lead.profile.state_or_region === "string" ? lead.profile.state_or_region : null;
  const zip = typeof lead.profile.postal_code === "string" ? lead.profile.postal_code : null;
  const zones = resolveLeadTimezones(state, zip, phone);
  const decision = evaluateDialability({
    mode: list.mode, phone, state, zip, consent: lead.consent || undefined, manualAcknowledged: input.manualAcknowledged,
    suppressed: input.suppressedPhones.has(phone),
    attemptsToday: attemptsOnLeadLocalDay(pastAttempts, zones, now),
    attemptsTotal: Math.max(entry.attempts, pastAttempts.length),
    lastAttemptAt: pastAttempts[0] || null,
    lastDisposition: (entry.last_disposition as DialDisposition | null) || null,
    limits: { daily: list.max_daily_attempts, total: list.max_total_attempts, gapMinutes: list.min_attempt_gap_minutes },
    now,
  });
  return decision.dialable ? { ok: true, phone, timezone: decision.timezone } : { ok: false, decision };
}

/** Why a dial was refused, in words an agent can read. */
export function refusalMessage(decision: Exclude<GuardResult, { dialable: true }>) {
  const reason = decision.reason;
  const map: Record<string, string> = {
    consent_required: "No consent on file",
    written_consent_required: "Written consent required",
    suppressed: "On the do-not-call list",
    terminal_disposition: "Already closed out",
    total_attempt_limit: "Total attempt limit reached",
    timezone_unknown: "Lead time zone unknown",
    invalid_phone: "Invalid phone number",
    outside_calling_window: "Outside 8am to 9pm in the lead's time zone",
    daily_attempt_limit: "Daily attempt limit reached",
    attempt_gap: "Too soon since the last attempt",
    manual_acknowledgement_required: "Needs your acknowledgement before dialing",
  };
  return map[reason] || "Not dialable right now";
}

/** TwiML for the agent's browser leg: dial the lead only, no recording, status events for every leg change. */
export function liveDialTwiml(input: { callerId: string; phone: string; statusUrl: string }) {
  const vr = new twilio.twiml.VoiceResponse();
  const dial = vr.dial({ callerId: input.callerId, answerOnBridge: true, timeout: 25 });
  dial.number({ statusCallback: input.statusUrl, statusCallbackEvent: ["initiated", "ringing", "answered", "completed"], statusCallbackMethod: "POST" }, input.phone);
  return vr.toString();
}

/** TwiML that refuses to dial. The agent hears a short reason and the call ends. */
export function liveRefusalTwiml(message: string) {
  const vr = new twilio.twiml.VoiceResponse();
  vr.say(message);
  vr.hangup();
  return vr.toString();
}
