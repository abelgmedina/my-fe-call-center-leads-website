import { NextResponse } from "next/server";
import { parseVerifiedTwilioWebhook } from "@/lib/twilio";
import { onAmdResult, onLeadAnswer, onLeadStatus, onOptOut, type ParallelStore, type ParallelTelephony } from "./parallel";
import { PARALLEL_PATHS, getAttemptWithRetry, hangupTwiml, leadJoinTwiml, optOutTwiml, safeHarborTwiml } from "./parallel-server";

/**
 * Signed Twilio webhooks for Power3 parallel dialing. Every handler verifies the
 * Twilio signature first (unsigned → 403, not configured → 503), then checks the
 * live + parallel switches. Dependencies are injectable so the race can be
 * tested end to end without a database or real calls.
 */
export type ParallelDeps = { store: ParallelStore; tel: ParallelTelephony; base: string; enabled: boolean };
export type ConferenceDeps = ParallelDeps & { pauseSession(sessionId: string): Promise<void> };
export type HandlerResult = { response: Response; afterWork?: () => Promise<void> };

const SID = /^CA[0-9a-f]{32}$/i;
const xml = (body: string) => new NextResponse(body, { headers: { "Content-Type": "text/xml", "Cache-Control": "no-store" } });
const ok = () => NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });

const verified = (req: Request) => parseVerifiedTwilioWebhook(req);

/** Lead answered (call URL). First answer wins the agent; later answers get the safe-harbor message. */
export async function handleParallelAnswer(req: Request, getDeps: () => ParallelDeps | null): Promise<HandlerResult> {
  const v = await verified(req);
  if (!v.ok) return { response: v.response };
  const deps = getDeps();
  const callSid = String(v.form.get("CallSid") ?? "");
  const batch = Number(new URL(req.url).searchParams.get("batch"));
  if (!deps || !SID.test(callSid) || !Number.isInteger(batch) || batch < 0) {
    // A person may be on the line: never leave them in silence.
    return { response: xml(safeHarborTwiml(`${deps?.base || ""}${PARALLEL_PATHS.optout}`)) };
  }
  const optOutUrl = `${deps.base}${PARALLEL_PATHS.optout}`;
  if (!deps.enabled) return { response: xml(safeHarborTwiml(optOutUrl)) };
  try {
    const attempt = await getAttemptWithRetry(deps.store, callSid);
    if (!attempt) return { response: xml(safeHarborTwiml(optOutUrl)) };
    const result = await onLeadAnswer(deps.store, deps.tel, callSid, batch, attempt);
    if (result.action === "join") return { response: xml(leadJoinTwiml(attempt.sessionId)), afterWork: result.after };
    if (result.action === "safe_harbor") return { response: xml(safeHarborTwiml(optOutUrl, result.message)), afterWork: result.after };
    return { response: xml(safeHarborTwiml(optOutUrl)) };
  } catch {
    // Database trouble must not leave a live person in silence or on a Twilio error message.
    return { response: xml(safeHarborTwiml(optOutUrl)) };
  }
}

/** Async AMD result. */
export async function handleParallelAmd(req: Request, getDeps: () => ParallelDeps | null): Promise<HandlerResult> {
  const v = await verified(req);
  if (!v.ok) return { response: v.response };
  const deps = getDeps();
  const callSid = String(v.form.get("CallSid") ?? "");
  if (!deps) return { response: NextResponse.json({ ok: false }, { status: 503 }) };
  if (!SID.test(callSid)) return { response: ok() };
  const outcome = await onAmdResult(deps.store, deps.tel, callSid, v.form.get("AnsweredBy"));
  return { response: NextResponse.json({ ok: true, outcome }, { headers: { "Cache-Control": "no-store" } }) };
}

/** Lead-leg status callbacks. */
export async function handleParallelStatus(req: Request, getDeps: () => ParallelDeps | null): Promise<HandlerResult> {
  const v = await verified(req);
  if (!v.ok) return { response: v.response };
  const deps = getDeps();
  const callSid = String(v.form.get("CallSid") ?? "");
  if (!deps) return { response: NextResponse.json({ ok: false }, { status: 503 }) };
  if (!SID.test(callSid)) return { response: ok() };
  const duration = Number(String(v.form.get("CallDuration") ?? ""));
  const result = await onLeadStatus(deps.store, callSid, String(v.form.get("CallStatus") ?? ""), Number.isFinite(duration) ? duration : undefined);
  return { response: NextResponse.json({ ok: true, result }, { headers: { "Cache-Control": "no-store" } }) };
}

/** Digits from the safe-harbor message. 9 = add to suppression. */
export async function handleParallelOptOut(req: Request, getDeps: () => ParallelDeps | null): Promise<HandlerResult> {
  const v = await verified(req);
  if (!v.ok) return { response: v.response };
  const deps = getDeps();
  const callSid = String(v.form.get("CallSid") ?? "");
  if (!deps || !SID.test(callSid)) return { response: xml(hangupTwiml()) };
  const result = await onOptOut(deps.store, callSid, v.form.get("Digits"));
  return { response: xml(optOutTwiml(result === "opted_out")) };
}

export const CONFERENCE_NAME = /^cmd-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/**
 * Agent conference ended (agent hung up / closed the tab). Pause the session and
 * cancel lead legs still ringing so nobody answers into an empty conference.
 */
export async function handleParallelConference(
  req: Request,
  getDeps: () => ConferenceDeps | null,
): Promise<HandlerResult> {
  const v = await verified(req);
  if (!v.ok) return { response: v.response };
  const deps = getDeps();
  if (!deps) return { response: NextResponse.json({ ok: false }, { status: 503 }) };
  const event = String(v.form.get("StatusCallbackEvent") ?? "");
  const match = CONFERENCE_NAME.exec(String(v.form.get("FriendlyName") ?? ""));
  if (event !== "conference-end" || !match) return { response: ok() };
  const sessionId = match[1];
  await deps.pauseSession(sessionId);
  const legs = await deps.store.activeLegs(sessionId, "");
  return { response: ok(), afterWork: async () => { await Promise.all(legs.map((sid) => deps.tel.endCall(sid).catch(() => undefined))); } };
}
