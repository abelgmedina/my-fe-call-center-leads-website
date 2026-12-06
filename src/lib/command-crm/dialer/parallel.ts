/**
 * Power3 parallel dialing engine (pure, no Twilio import, injectable store).
 *
 * Design ("bridge first, AMD cleans up"):
 * - The agent's browser sits in a Twilio Conference named for the session.
 * - The server dials up to 3 claimed leads at once (REST, async AMD on).
 * - When a lead answers, Twilio requests the answer TwiML. The first answer of
 *   a batch wins an atomic compare-and-set on the session's batch counter and
 *   is sent straight into the agent conference (no extra round trip, well under
 *   2 seconds) and popped on the agent's screen. The other legs are cancelled.
 * - A lead who answers after the agent is taken (lost the CAS) hears the
 *   safe-harbor message immediately (identification, callback number, press 9
 *   to opt out) and is hung up: that is an abandoned call.
 * - Async AMD reports later. A machine on the bridged leg is hung up and
 *   dispositioned voicemail (agent freed); a machine on an abandoned leg is
 *   reclassified as voicemail so it does not count toward the abandonment rate.
 */

export type AnsweredClass = "human" | "machine" | "unknown";

export const PARALLEL_MAX_LINES = 3;
export const ABANDON_RATE_LIMIT = 0.03;
export const ABANDON_WINDOW_DAYS = 30;
export const CALLBACK_NUMBER_SPOKEN = "9 1 6, 2 4 9, 0 8 4 9";
export const SAFE_HARBOR_MESSAGE =
  `Hello, this is Upline A I, calling for the Upline Agent insurance agency. Sorry we missed you. ` +
  `Please call us back at ${CALLBACK_NUMBER_SPOKEN}. To be added to our do not call list, press 9 now.`;
export const OPT_OUT_CONFIRMATION = "You have been added to our do not call list. Goodbye.";

type Env = Record<string, string | undefined>;

/** Parallel dialing needs live dialing on AND its own flag. Off by default. */
export function parallelDialingFlag(env: Env = process.env): boolean {
  return env.COMMAND_PARALLEL_DIALING_ENABLED === "true";
}

/** Twilio AnsweredBy → class. `unknown` is treated as a human by callers (never leave a person in silence). */
export function classifyAnsweredBy(value: unknown): AnsweredClass {
  const v = String(value ?? "").toLowerCase();
  if (v === "human") return "human";
  if (v.startsWith("machine") || v === "fax") return "machine";
  return "unknown";
}

export type AbandonStats = { answered: number; abandoned: number; rate: number | null };

/** Abandonment rate = abandoned ÷ live humans answered (bridged + abandoned) over the window. */
export function abandonStats(outcomes: string[]): AbandonStats {
  let answered = 0;
  let abandoned = 0;
  for (const o of outcomes) {
    if (o === "bridged") answered += 1;
    else if (o === "abandoned") {
      answered += 1;
      abandoned += 1;
    }
  }
  return { answered, abandoned, rate: answered ? abandoned / answered : null };
}

/** 3 lines normally; 1 line while the 30-day abandonment rate is above 3%. */
export function effectiveParallelLines(requested: number, stats: AbandonStats): number {
  const want = Math.max(1, Math.min(PARALLEL_MAX_LINES, Math.floor(requested) || 1));
  if (stats.rate !== null && stats.rate > ABANDON_RATE_LIMIT) return 1;
  return want;
}

/** How many new calls to place: effective lines minus legs still in flight, never while a lead is bridged. */
export function slotsToFill(effectiveLines: number, lineStates: string[]): number {
  if (lineStates.some((s) => s === "bridged" || s === "answered")) return 0;
  const inFlight = lineStates.filter((s) => s === "dialing" || s === "ringing").length;
  return Math.max(0, effectiveLines - inFlight);
}

// ---------------------------------------------------------------------------
// Race engine with an injectable store and telephony.

export type ParallelAttempt = {
  id: string;
  callSid: string;
  sessionId: string;
  entryId: string;
  workspaceId: string;
  listId: string;
  contactId: string;
  lineNumber: number;
  batch: number;
  outcome: string;
  disposition: string | null;
  phone: string;
};

export type ParallelSession = { id: string; status: string; batchCount: number; workspaceId: string; listId: string };

export interface ParallelStore {
  getAttempt(callSid: string): Promise<ParallelAttempt | null>;
  getSession(sessionId: string): Promise<ParallelSession | null>;
  /** Atomic compare-and-set: batch_count from `batch` to `batch + 1`. True for exactly one caller. */
  claimBridge(sessionId: string, batch: number): Promise<boolean>;
  updateAttempt(id: string, patch: { outcome?: string; disposition?: string | null; completed?: boolean }): Promise<void>;
  /** Updates the line only while it still carries this call (a reused line is never overwritten by a late callback). */
  setLine(sessionId: string, lineNumber: number, state: string, callSid: string): Promise<void>;
  /** Other lead legs of the session still dialing/ringing (call SIDs). */
  activeLegs(sessionId: string, exceptCallSid: string): Promise<string[]>;
  /** Release the entry: `requeue` (lead never answered because we cancelled) or apply an automatic disposition. */
  releaseEntry(attempt: ParallelAttempt, how: { requeue: true } | { disposition: "no_answer" | "busy" | "voicemail" | "abandoned" }): Promise<void>;
  logCall(callSid: string, patch: { status?: string; answeredBy?: string; ended?: boolean; durationSeconds?: number }): Promise<void>;
  suppress(attempt: ParallelAttempt): Promise<void>;
  /** The agent's browser leg (conference) CallSid for the session, if known. */
  agentCallSid(sessionId: string): Promise<string | null>;
}

export interface ParallelTelephony {
  /** Hang up a live leg or cancel a ringing one. Must not throw for already-ended calls. */
  endCall(callSid: string): Promise<void>;
  /** Push a small message to the agent's browser call (Twilio UserDefinedMessages). Ids only, no PII. */
  notifyAgent(agentCallSid: string, content: Record<string, string | number>): Promise<void>;
}

export type AnswerResult =
  | { action: "join"; conference: string; after: () => Promise<void> }
  | { action: "safe_harbor"; message: string; optOutUrlQuery: string; after: () => Promise<void> }
  | { action: "hangup" };

export function conferenceName(sessionId: string) {
  return `cmd-${sessionId}`;
}

/** Lead answered. First answer of the batch joins the agent; any later answer gets the safe-harbor message. */
export async function onLeadAnswer(store: ParallelStore, tel: ParallelTelephony, callSid: string, batch: number, prefetched?: ParallelAttempt | null): Promise<AnswerResult> {
  const attempt = prefetched ?? (await store.getAttempt(callSid));
  if (!attempt || attempt.batch !== batch) return { action: "hangup" };
  const session = await store.getSession(attempt.sessionId);
  if (!session || session.status !== "active") {
    // Agent gone: this is still a live person, so give the safe-harbor message, not silence.
    return abandon(store, attempt);
  }
  const won = await store.claimBridge(session.id, batch);
  if (!won) return abandon(store, attempt);

  await Promise.all([
    store.updateAttempt(attempt.id, { outcome: "bridged" }),
    store.setLine(attempt.sessionId, attempt.lineNumber, "bridged", attempt.callSid),
    store.logCall(callSid, { status: "in-progress" }),
  ]);
  return {
    action: "join",
    conference: conferenceName(attempt.sessionId),
    // Push the pop and cancel the other legs after the TwiML is returned, so bridging is never delayed.
    after: async () => {
      const agentSid = await store.agentCallSid(attempt.sessionId).catch(() => null);
      const push = agentSid
        ? tel.notifyAgent(agentSid, { type: "bridged", entryId: attempt.entryId, line: attempt.lineNumber }).catch(() => undefined)
        : Promise.resolve();
      const others = await store.activeLegs(attempt.sessionId, callSid);
      await Promise.all([push, ...others.map((sid) => tel.endCall(sid).catch(() => undefined))]);
    },
  };
}

async function abandon(store: ParallelStore, attempt: ParallelAttempt): Promise<AnswerResult> {
  await Promise.all([
    store.updateAttempt(attempt.id, { outcome: "abandoned", disposition: "abandoned" }),
    store.setLine(attempt.sessionId, attempt.lineNumber, "abandoned", attempt.callSid),
    store.logCall(attempt.callSid, { status: "abandoned" }),
  ]);
  return {
    action: "safe_harbor",
    message: SAFE_HARBOR_MESSAGE,
    optOutUrlQuery: `callSid=${encodeURIComponent(attempt.callSid)}`,
    after: async () => store.releaseEntry(attempt, { disposition: "abandoned" }),
  };
}

/** Async AMD result. Machines are hung up and dispositioned voicemail; humans are only annotated. */
export async function onAmdResult(store: ParallelStore, tel: ParallelTelephony, callSid: string, answeredBy: unknown): Promise<"machine_hangup" | "reclassified" | "noted" | "ignored"> {
  const attempt = await store.getAttempt(callSid);
  if (!attempt) return "ignored";
  const cls = classifyAnsweredBy(answeredBy);
  await store.logCall(callSid, { answeredBy: String(answeredBy ?? "unknown").slice(0, 160) });
  if (cls !== "machine") return "noted";
  if (attempt.outcome === "bridged" && !attempt.disposition) {
    await tel.endCall(callSid).catch(() => undefined);
    await store.updateAttempt(attempt.id, { outcome: "voicemail", disposition: "voicemail", completed: true });
    await store.setLine(attempt.sessionId, attempt.lineNumber, "voicemail", attempt.callSid);
    await store.releaseEntry(attempt, { disposition: "voicemail" });
    return "machine_hangup";
  }
  if (attempt.outcome === "abandoned") {
    await tel.endCall(callSid).catch(() => undefined);
    await store.updateAttempt(attempt.id, { outcome: "voicemail", disposition: "voicemail", completed: true });
    await store.setLine(attempt.sessionId, attempt.lineNumber, "voicemail", attempt.callSid);
    return "reclassified";
  }
  if (attempt.outcome === "dialing") {
    // AMD before our answer handler finished: just end it as voicemail.
    await tel.endCall(callSid).catch(() => undefined);
    await store.updateAttempt(attempt.id, { outcome: "voicemail", disposition: "voicemail", completed: true });
    await store.setLine(attempt.sessionId, attempt.lineNumber, "voicemail", attempt.callSid);
    await store.releaseEntry(attempt, { disposition: "voicemail" });
    return "machine_hangup";
  }
  return "noted";
}

/** Lead-leg status callback. Unanswered legs are released; a cancelled (lost race) leg is re-queued without a penalty gap. */
export async function onLeadStatus(store: ParallelStore, callSid: string, callStatus: string, durationSeconds?: number): Promise<string> {
  const attempt = await store.getAttempt(callSid);
  if (!attempt) return "ignored";
  const status = callStatus.toLowerCase();
  if (status === "ringing" || status === "initiated" || status === "queued") {
    if (attempt.outcome === "dialing") await store.setLine(attempt.sessionId, attempt.lineNumber, "ringing", attempt.callSid);
    await store.logCall(callSid, { status: "ringing" });
    return "ringing";
  }
  if (status === "in-progress" || status === "answered") return "answered";
  const terminal = ["completed", "busy", "no-answer", "failed", "canceled"];
  if (!terminal.includes(status)) return "ignored";
  await store.logCall(callSid, { status, ended: true, durationSeconds });
  if (attempt.outcome !== "dialing") {
    // Bridged leg ended: agent still dispositions. Abandoned / voicemail legs are already final.
    if (attempt.outcome === "bridged" && !attempt.disposition) await store.setLine(attempt.sessionId, attempt.lineNumber, "completed", attempt.callSid);
    return "final";
  }
  if (status === "canceled") {
    await store.updateAttempt(attempt.id, { outcome: "dropped", completed: true });
    await store.setLine(attempt.sessionId, attempt.lineNumber, "idle", attempt.callSid);
    await store.releaseEntry(attempt, { requeue: true });
    return "requeued";
  }
  const disposition = status === "busy" ? "busy" : "no_answer";
  await store.updateAttempt(attempt.id, { outcome: status === "busy" ? "busy" : status === "failed" ? "failed" : "no_answer", disposition, completed: true });
  await store.setLine(attempt.sessionId, attempt.lineNumber, disposition === "busy" ? "busy" : "no_answer", attempt.callSid);
  await store.releaseEntry(attempt, { disposition });
  return disposition;
}

/** Abandoned caller pressed a key during the safe-harbor message. 9 = opt out (suppression). */
export async function onOptOut(store: ParallelStore, callSid: string, digits: unknown): Promise<"opted_out" | "ignored"> {
  if (String(digits ?? "").trim() !== "9") return "ignored";
  const attempt = await store.getAttempt(callSid);
  if (!attempt) return "ignored";
  await store.suppress(attempt);
  return "opted_out";
}
