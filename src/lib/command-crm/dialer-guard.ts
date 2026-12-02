import { localClock, nextCallingWindowOpen, resolveLeadTimezones, inWindowEverywhere } from "./lead-timezones";

export { resolveLeadTimezones } from "./lead-timezones";

export type DialMode = "manual" | "power3" | "ai";
export const DIAL_DISPOSITIONS = [
  "no_answer", "busy", "voicemail", "connected", "callback", "not_interested", "wrong_number", "dnc", "sold", "abandoned",
] as const;
export type DialDisposition = (typeof DIAL_DISPOSITIONS)[number];
export const TERMINAL_DISPOSITIONS: ReadonlySet<DialDisposition> = new Set(["dnc", "wrong_number", "sold", "not_interested"]);

export type GuardInput = {
  mode: DialMode;
  phone: string;
  state?: string | null;
  zip?: string | null;
  consent?: { source?: string | null; timestamp?: string | null; text?: string | null; url?: string | null };
  manualAcknowledged?: boolean;
  suppressed?: boolean;
  attemptsToday: number;
  attemptsTotal: number;
  lastAttemptAt?: string | null;
  lastDisposition?: DialDisposition | null;
  limits?: { daily?: number; total?: number; gapMinutes?: number };
  now?: Date;
};

/** skip = never dial this entry again; defer = retry at deferUntil; acknowledge = manual click-through needed. */
export type GuardSkipReason =
  | "consent_required" | "written_consent_required" | "suppressed" | "terminal_disposition"
  | "total_attempt_limit" | "timezone_unknown" | "invalid_phone";
export type GuardDeferReason = "outside_calling_window" | "daily_attempt_limit" | "attempt_gap";
export type GuardResult =
  | { dialable: true; timezone: string }
  | { dialable: false; action: "skip"; reason: GuardSkipReason; timezone?: string }
  | { dialable: false; action: "defer"; reason: GuardDeferReason; deferUntil: string; timezone: string }
  | { dialable: false; action: "acknowledge"; reason: "manual_acknowledgement_required" };

export const DEFAULT_LIMITS = { daily: 3, total: 6, gapMinutes: 240 } as const;

function hasConsent(c: GuardInput["consent"]) {
  return Boolean(c?.source && c?.timestamp);
}
function hasWrittenConsent(c: GuardInput["consent"]) {
  return hasConsent(c) && Boolean(c?.text || c?.url);
}

export function evaluateDialability(input: GuardInput): GuardResult {
  const now = input.now || new Date();
  const consent = input.consent || {};
  if (input.mode === "ai") {
    if (!hasConsent(consent)) return { dialable: false, action: "skip", reason: "consent_required" };
    if (!hasWrittenConsent(consent)) return { dialable: false, action: "skip", reason: "written_consent_required" };
  } else if (input.mode === "power3") {
    if (!hasConsent(consent)) return { dialable: false, action: "skip", reason: "consent_required" };
  } else if (!hasConsent(consent) && !input.manualAcknowledged) {
    return { dialable: false, action: "acknowledge", reason: "manual_acknowledgement_required" };
  }
  if (input.suppressed) return { dialable: false, action: "skip", reason: "suppressed" };
  if (input.lastDisposition && TERMINAL_DISPOSITIONS.has(input.lastDisposition))
    return { dialable: false, action: "skip", reason: "terminal_disposition" };
  const given = input.limits || {};
  const positive = (value: number | undefined, fallback: number) => (typeof value === "number" && value > 0 ? value : fallback);
  const limits = {
    daily: positive(given.daily, DEFAULT_LIMITS.daily),
    total: positive(given.total, DEFAULT_LIMITS.total),
    gapMinutes: positive(given.gapMinutes, DEFAULT_LIMITS.gapMinutes),
  };
  if (input.attemptsTotal >= limits.total) return { dialable: false, action: "skip", reason: "total_attempt_limit" };
  const zones = resolveLeadTimezones(input.state, input.zip, input.phone);
  if (!zones.length) return { dialable: false, action: "skip", reason: "timezone_unknown" };
  const timezone = zones.join(",");
  const defer = (reason: GuardDeferReason, from: Date, nextLocalDay = false): GuardResult => {
    const open = nextCallingWindowOpen(zones, from, { nextLocalDay });
    return open
      ? { dialable: false, action: "defer", reason, deferUntil: open.toISOString(), timezone }
      : { dialable: false, action: "skip", reason: "timezone_unknown", timezone };
  };
  if (input.attemptsToday >= limits.daily) return defer("daily_attempt_limit", now, true);
  if (input.lastAttemptAt) {
    const last = new Date(input.lastAttemptAt);
    const earliest = last.valueOf() + limits.gapMinutes * 60_000;
    if (!Number.isNaN(last.valueOf()) && now.valueOf() < earliest) return defer("attempt_gap", new Date(earliest));
  }
  if (!inWindowEverywhere(zones, now)) return defer("outside_calling_window", now);
  return { dialable: true, timezone };
}

/** Counts attempts that fall on the lead's current local day (first resolved zone). */
export function attemptsOnLeadLocalDay(attempts: Array<string | null | undefined>, zones: string[], now: Date) {
  if (!zones.length) return 0;
  const today = localClock(zones[0], now).date;
  return attempts.filter((value) => {
    if (!value) return false;
    const at = new Date(value);
    return !Number.isNaN(at.valueOf()) && at.valueOf() <= now.valueOf() && localClock(zones[0], at).date === today;
  }).length;
}

/** Row update for a dial_list_entries row after a non-dialable decision. Claims are always released. */
export function entryUpdateForDecision(decision: Exclude<GuardResult, { dialable: true }>, nowIso: string) {
  const released = { claimed_by_session_id: null, claimed_at: null, updated_at: nowIso };
  if (decision.action === "defer")
    return { ...released, state: "queued", next_eligible_at: decision.deferUntil, defer_reason: decision.reason, skip_reason: null };
  if (decision.action === "acknowledge") return { ...released, state: "queued" };
  return { ...released, state: decision.reason === "suppressed" ? "suppressed" : "skipped", skip_reason: decision.reason, defer_reason: null };
}

export const ABANDON_RATE_LIMIT = 0.03;

/**
 * Pacing: abandoned / answered (humans) over the session. At or above 3% the
 * line count steps down by one (3→2→1); below it, it recovers by one up to the
 * requested count. Never exceeds three lines.
 */
export function nextEffectiveLines(current: number, requested: number, answered: number, abandoned: number) {
  const cap = Math.max(1, Math.min(3, requested));
  const now = Math.max(1, Math.min(cap, current));
  if (!answered) return now;
  return abandoned / answered >= ABANDON_RATE_LIMIT ? Math.max(1, now - 1) : Math.min(cap, now + 1);
}

/** Back-compat helper used by earlier tests. */
export function effectivePowerLines(requested: number, answered: number, abandoned: number) {
  const cap = Math.max(1, Math.min(3, requested));
  return answered && abandoned / answered >= ABANDON_RATE_LIMIT ? Math.max(1, cap - 1) : cap;
}

export type DispositionTransition = {
  state: "queued" | "done" | "suppressed";
  nextEligibleAt: string | null;
  suppressReason: "dnc" | "wrong_number" | null;
};

export function dispositionTransition(
  disposition: DialDisposition,
  now: Date,
  gapMinutes: number = DEFAULT_LIMITS.gapMinutes,
  callbackAt?: string | null,
): DispositionTransition {
  if (disposition === "dnc") return { state: "suppressed", nextEligibleAt: null, suppressReason: "dnc" };
  if (disposition === "wrong_number") return { state: "done", nextEligibleAt: null, suppressReason: "wrong_number" };
  if (disposition === "sold" || disposition === "not_interested") return { state: "done", nextEligibleAt: null, suppressReason: null };
  const gap = new Date(now.valueOf() + Math.max(30, gapMinutes) * 60_000).toISOString();
  if (disposition === "callback" && callbackAt) {
    const at = new Date(callbackAt);
    const max = now.valueOf() + 30 * 86_400_000;
    if (!Number.isNaN(at.valueOf()) && at.valueOf() > now.valueOf() && at.valueOf() <= max)
      return { state: "queued", nextEligibleAt: at.toISOString(), suppressReason: null };
  }
  return { state: "queued", nextEligibleAt: gap, suppressReason: null };
}
