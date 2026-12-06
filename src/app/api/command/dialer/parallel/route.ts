import { NextResponse } from "next/server";
import { CommandAuthError, requireCommandIdentity, type CommandIdentity } from "@/lib/command-crm/auth";
import { getCommandAdminClient } from "@/lib/command-crm/supabase";
import { DIAL_DISPOSITIONS, type DialDisposition } from "@/lib/command-crm/dialer-guard";
import { twilioLiveDialingEnabled } from "@/lib/command-crm/twilio-status";
import { asUuid } from "@/lib/command-crm/dialer/live";
import { LIST_COLUMNS, applyLiveDisposition, type LiveList } from "@/lib/command-crm/dialer/live-server";
import { ABANDON_RATE_LIMIT, PARALLEL_MAX_LINES, parallelDialingFlag } from "@/lib/command-crm/dialer/parallel";
import { LiveTwilioDialerProvider, fillParallelLines, workspaceAbandonStats, type ParallelSessionRow } from "@/lib/command-crm/dialer/parallel-server";
import { listCounts, loadLeadContext, loadLeadHistory, type AdminClient, type LeadCard } from "@/lib/command-crm/dialer/session";

/**
 * Power3 parallel dialer API (live Twilio). Requires live dialing AND
 * COMMAND_PARALLEL_DIALING_ENABLED=true; otherwise 403 and nothing happens.
 * The browser never supplies a phone number: leads are claimed and guarded here
 * and dialed by the server with TWILIO_CALLER_ID.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };
type Row = Record<string, unknown>;
type Ident = CommandIdentity & { profileId: string; workspaceId: string };
const SESSION_COLUMNS = "id,workspace_id,dial_list_id,agent_profile_id,status,requested_lines,effective_lines,batch_count,created_at";
type Session = ParallelSessionRow & { agent_profile_id: string | null };

const PARALLEL_DIALING_DISABLED = { ok: false, error: "PARALLEL_DIALING_DISABLED", message: "Power3 parallel dialing is off. No calls are placed." } as const;

class ParallelRequestError extends Error {
  constructor(public readonly status: number, public readonly publicMessage: string) {
    super(publicMessage);
  }
}

function enabled() {
  return twilioLiveDialingEnabled() && parallelDialingFlag();
}

function fail(error: unknown) {
  if (error instanceof ParallelRequestError) return NextResponse.json({ ok: false, error: error.publicMessage }, { status: error.status, headers });
  const status = error instanceof CommandAuthError
    ? error.code === "UNAUTHENTICATED" ? 401 : error.code === "FORBIDDEN" ? 403 : error.code === "SETUP_REQUIRED" ? 409 : 503
    : 400;
  return NextResponse.json({ ok: false, error: "The power dialer is unavailable. No call was placed." }, { status, headers });
}

async function context() {
  const identity = await requireCommandIdentity();
  if (!identity.profileId || !identity.workspaceId) throw new CommandAuthError("SETUP_REQUIRED");
  const admin = getCommandAdminClient();
  if (!admin) throw new CommandAuthError("CONFIGURATION");
  return { identity: identity as Ident, admin };
}

async function loadList(admin: AdminClient, identity: Ident, listId: string): Promise<LiveList> {
  const { data, error } = await admin.from("dial_lists").select(LIST_COLUMNS).eq("id", listId).eq("workspace_id", identity.workspaceId).maybeSingle();
  if (error || !data) throw new ParallelRequestError(404, "That dial list is not available.");
  if (identity.role !== "owner") {
    const { data: assigned } = await admin.from("dial_list_agents").select("dial_list_id").eq("dial_list_id", listId).eq("agent_profile_id", identity.profileId).maybeSingle();
    if (!assigned) throw new CommandAuthError("FORBIDDEN");
  }
  return data as LiveList;
}

async function loadSession(admin: AdminClient, identity: Ident, sessionId: string): Promise<Session> {
  const { data, error } = await admin.from("dialer_sessions_v2").select(SESSION_COLUMNS).eq("id", sessionId).eq("workspace_id", identity.workspaceId).eq("provider", "twilio").maybeSingle();
  if (error || !data) throw new ParallelRequestError(404, "That dialer session was not found.");
  if (data.agent_profile_id !== identity.profileId) throw new CommandAuthError("FORBIDDEN");
  if (Number(data.requested_lines) < 2) throw new ParallelRequestError(409, "That is a single-line session.");
  return data as Session;
}

async function endLeadLegs(admin: AdminClient, sessionId: string, states: string[]) {
  const { data } = await admin.from("dialer_session_lines_v2").select("provider_call_id").eq("session_id", sessionId).in("state", states);
  const sids = ((data || []) as Array<{ provider_call_id: string | null }>).map((r) => r.provider_call_id || "").filter((s) => /^CA[0-9a-f]{32}$/i.test(s));
  if (!sids.length) return;
  const provider = new LiveTwilioDialerProvider();
  await Promise.all(sids.map((sid) => provider.endCall(sid)));
}

async function releaseClaims(admin: AdminClient, sessionId: string) {
  const now = new Date().toISOString();
  // Only entries never answered go straight back to the queue; answered ones were already dispositioned.
  await admin.from("dial_list_entries").update({ state: "queued", claimed_by_session_id: null, claimed_at: null, updated_at: now }).eq("claimed_by_session_id", sessionId).eq("state", "dialing");
  await admin.from("dialer_session_lines_v2").update({ state: "idle", entry_id: null, provider_call_id: null, updated_at: now }).eq("session_id", sessionId);
}

async function cards(admin: AdminClient, workspaceId: string, entryIds: string[]) {
  if (!entryIds.length) return new Map<string, LeadCard>();
  const { data } = await admin.from("dial_list_entries").select("id,contact_id,attempts,last_disposition").in("id", entryIds);
  const ctx = await loadLeadContext(admin, workspaceId, (data || []) as Array<{ id: string; contact_id: string }>);
  const out = new Map<string, LeadCard>();
  for (const [id, lead] of ctx) if (lead.card) out.set(id, lead.card);
  return out;
}

async function buildParallelState(admin: AdminClient, identity: Ident, session: Session, extra: Row = {}) {
  const [listRes, lineRes, entriesRes, stats] = await Promise.all([
    admin.from("dial_lists").select(LIST_COLUMNS).eq("id", session.dial_list_id).maybeSingle(),
    admin.from("dialer_session_lines_v2").select("line_number,state,entry_id").eq("session_id", session.id).order("line_number"),
    admin.from("dial_list_entries").select("id,contact_id,state,skip_reason,defer_reason,next_eligible_at,attempts,last_disposition").eq("dial_list_id", session.dial_list_id).limit(10000),
    workspaceAbandonStats(admin, identity.workspaceId),
  ]);
  const lines = ((lineRes.data || []) as Array<{ line_number: number; state: string; entry_id: string | null }>);
  const cardMap = await cards(admin, identity.workspaceId, lines.map((l) => l.entry_id || "").filter(Boolean));
  const bridgedLine = lines.find((l) => l.entry_id && (l.state === "bridged" || l.state === "completed"));
  // A bridged/completed line stays on screen until the agent saves a disposition.
  let connected: (LeadCard & { line: number }) | null = null;
  if (bridgedLine?.entry_id) {
    const { data: pending } = await admin.from("command_dial_attempts").select("id").eq("session_id", session.id).eq("entry_id", bridgedLine.entry_id).eq("outcome", "bridged").is("disposition", null).limit(1);
    const card = cardMap.get(bridgedLine.entry_id);
    if (pending?.length && card) connected = { ...card, line: bridgedLine.line_number, history: await loadLeadHistory(admin, identity.workspaceId, card.contactId) };
  }
  const list = listRes.data as LiveList | null;
  return {
    ok: true,
    provider: "twilio",
    parallel: true,
    session: {
      id: session.id, status: session.status, listId: session.dial_list_id, listName: list?.name || "Dial list", mode: list?.mode || "power3",
      requestedLines: session.requested_lines, effectiveLines: session.effective_lines, batch: session.batch_count,
    },
    lines: [1, 2, 3].map((n) => {
      const l = lines.find((x) => x.line_number === n);
      const card = l?.entry_id ? cardMap.get(l.entry_id) : undefined;
      return { line: n, state: l?.state || "idle", entryId: l?.entry_id || null, leadName: card?.name || null, active: n <= session.effective_lines };
    }),
    connected,
    abandon: { ...stats, limit: ABANDON_RATE_LIMIT, windowDays: 30 },
    counts: listCounts((entriesRes.data || []) as Row[], new Date()),
    ...extra,
  };
}

export async function GET(request: Request) {
  try {
    if (!enabled()) return NextResponse.json(PARALLEL_DIALING_DISABLED, { status: 403, headers });
    const { identity, admin } = await context();
    const sessionId = asUuid(new URL(request.url).searchParams.get("sessionId"));
    let session: Session | null = null;
    if (sessionId) session = await loadSession(admin, identity, sessionId);
    else {
      const { data } = await admin.from("dialer_sessions_v2").select(SESSION_COLUMNS).eq("workspace_id", identity.workspaceId).eq("agent_profile_id", identity.profileId)
        .eq("provider", "twilio").gte("requested_lines", 2).in("status", ["active", "paused"]).order("created_at", { ascending: false }).limit(1);
      session = ((data || [])[0] as Session | undefined) || null;
    }
    if (!session) return NextResponse.json({ ok: true, provider: "twilio", parallel: true, session: null, abandon: { ...(await workspaceAbandonStats(admin, identity.workspaceId)), limit: ABANDON_RATE_LIMIT, windowDays: 30 } }, { headers });
    return NextResponse.json(await buildParallelState(admin, identity, session), { headers });
  } catch (error) {
    return fail(error);
  }
}

async function start(admin: AdminClient, identity: Ident, body: Row) {
  const listId = asUuid(body.listId);
  if (!listId) throw new ParallelRequestError(400, "Pick a dial list first.");
  const list = await loadList(admin, identity, listId);
  if (list.status !== "active") throw new ParallelRequestError(409, "That dial list is not active.");
  if (list.mode !== "power3") throw new ParallelRequestError(409, "Parallel dialing runs on Power3 lists only.");
  const { data: open } = await admin.from("dialer_sessions_v2").select("id").eq("workspace_id", identity.workspaceId).eq("agent_profile_id", identity.profileId).in("status", ["active", "paused"]);
  for (const s of (open || []) as Array<{ id: string }>) {
    await endLeadLegs(admin, s.id, ["dialing", "ringing"]).catch(() => undefined);
    await releaseClaims(admin, s.id);
    await admin.from("dialer_sessions_v2").update({ status: "stopped", ended_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", s.id);
  }
  const { data, error } = await admin.from("dialer_sessions_v2").insert({
    workspace_id: identity.workspaceId, dial_list_id: listId, agent_profile_id: identity.profileId, target_type: "browser", target_phone_e164: null,
    requested_lines: PARALLEL_MAX_LINES, effective_lines: PARALLEL_MAX_LINES, provider: "twilio", status: "active", practice_clock: null,
  }).select(SESSION_COLUMNS).single();
  if (error || !data) throw new Error("SESSION_CREATE_FAILED");
  return data as Session;
}

async function disposition(admin: AdminClient, identity: Ident, session: Session, body: Row) {
  const entryId = asUuid(body.entryId);
  const value = String(body.disposition || "") as DialDisposition;
  if (!entryId || !(DIAL_DISPOSITIONS as readonly string[]).includes(value) || value === "abandoned") throw new ParallelRequestError(400, "Pick a disposition for this call.");
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : "";
  const { data: entry, error } = await admin.from("dial_list_entries").select("id,contact_id,claimed_by_session_id").eq("id", entryId).eq("dial_list_id", session.dial_list_id).maybeSingle();
  if (error || !entry || entry.claimed_by_session_id !== session.id) throw new ParallelRequestError(409, "That call is no longer connected to this session.");
  const list = await loadList(admin, identity, session.dial_list_id);
  // Make sure the lead's leg is down before the agent is freed for the next answer.
  await endLeadLegs(admin, session.id, ["bridged"]).catch(() => undefined);
  await applyLiveDisposition(admin, {
    workspaceId: identity.workspaceId, userId: identity.userId, actorLabel: identity.displayName || "Agent", list, sessionId: session.id,
    entryId, contactId: String(entry.contact_id), disposition: value, note, callbackAt: typeof body.callbackAt === "string" ? body.callbackAt : null, now: new Date(),
  });
  await admin.from("dialer_session_lines_v2").update({ state: "idle", entry_id: null, provider_call_id: null, updated_at: new Date().toISOString() }).eq("session_id", session.id).eq("entry_id", entryId);
  return { entryId, disposition: value };
}

export async function POST(request: Request) {
  try {
    if (!enabled()) return NextResponse.json(PARALLEL_DIALING_DISABLED, { status: 403, headers });
    const body = ((await request.json().catch(() => null)) || {}) as Row;
    const { identity, admin } = await context();
    const action = String(body.action || "");
    if (action === "start") {
      const session = await start(admin, identity, body);
      return NextResponse.json(await buildParallelState(admin, identity, session), { headers });
    }
    const sessionId = asUuid(body.sessionId);
    if (!sessionId) throw new ParallelRequestError(400, "Start a session first.");
    const session = await loadSession(admin, identity, sessionId);
    if (action === "fill") {
      const list = await loadList(admin, identity, session.dial_list_id);
      if (list.mode !== "power3" || list.status !== "active") throw new ParallelRequestError(409, "That dial list is not an active Power3 list.");
      const fill = await fillParallelLines(admin, { userId: identity.userId, session, list, provider: new LiveTwilioDialerProvider() });
      return NextResponse.json(await buildParallelState(admin, identity, await loadSession(admin, identity, session.id), {
        fill: { placed: fill.placed, decisions: fill.decisions, emptyQueue: fill.emptyQueue, blocked: fill.blocked, reduced: fill.reduced, effectiveLines: fill.effectiveLines },
      }), { headers });
    }
    if (action === "disposition") {
      const dispositioned = await disposition(admin, identity, session, body);
      return NextResponse.json(await buildParallelState(admin, identity, await loadSession(admin, identity, session.id), { dispositioned }), { headers });
    }
    if (action === "hangup") {
      await endLeadLegs(admin, session.id, ["bridged"]);
      return NextResponse.json(await buildParallelState(admin, identity, session), { headers });
    }
    if (action === "pause" || action === "resume" || action === "stop") {
      if (session.status === "stopped" || session.status === "completed") throw new ParallelRequestError(409, "This session has ended. Start a new one.");
      if (action !== "resume") await endLeadLegs(admin, session.id, ["dialing", "ringing"]).catch(() => undefined);
      if (action === "stop") {
        await endLeadLegs(admin, session.id, ["bridged"]).catch(() => undefined);
        await releaseClaims(admin, session.id);
      }
      const status = action === "pause" ? "paused" : action === "resume" ? "active" : "stopped";
      await admin.from("dialer_sessions_v2").update({ status, updated_at: new Date().toISOString(), ...(action === "stop" ? { ended_at: new Date().toISOString() } : {}) }).eq("id", session.id);
      return NextResponse.json(await buildParallelState(admin, identity, await loadSession(admin, identity, session.id)), { headers });
    }
    throw new ParallelRequestError(400, "Unknown dialer action.");
  } catch (error) {
    return fail(error);
  }
}
