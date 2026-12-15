import { NextResponse } from "next/server";
import { CommandAuthError, requireCommandIdentity, type CommandIdentity } from "@/lib/command-crm/auth";
import { getCommandAdminClient } from "@/lib/command-crm/supabase";
import { DIAL_DISPOSITIONS, type DialDisposition } from "@/lib/command-crm/dialer-guard";
import { LIVE_DIALING_DISABLED, twilioLiveDialingEnabled } from "@/lib/command-crm/twilio-status";
import { asUuid, refusalMessage } from "@/lib/command-crm/dialer/live";
import { lineBlocksNext } from "@/lib/command-crm/dialer/live-pop";
import { LIST_COLUMNS, applyLiveDisposition, evaluateEntry, releaseForDecision, type LiveEntry, type LiveList } from "@/lib/command-crm/dialer/live-server";
import { listCounts, loadLeadContext, loadLeadHistory, type AdminClient, type LeadCard } from "@/lib/command-crm/dialer/session";

/**
 * Live (Twilio browser) single-line dialer API. Every action first requires the
 * live-dialing switches; with them off this route answers 403 and does nothing.
 * It never places a call itself: the browser phone does, and Twilio's TwiML
 * request (browser-outbound) re-checks every rule before a number is dialed.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };
const MAX_CLAIM_ROUNDS = 25;
type Row = Record<string, unknown>;
type Ident = CommandIdentity & { profileId: string; workspaceId: string };
type Session = { id: string; workspace_id: string; dial_list_id: string; agent_profile_id: string | null; status: string; created_at: string };

class LiveRequestError extends Error {
  constructor(public readonly status: number, public readonly publicMessage: string) {
    super(publicMessage);
  }
}

const SESSION_COLUMNS = "id,workspace_id,dial_list_id,agent_profile_id,status,created_at";

function fail(error: unknown) {
  if (error instanceof LiveRequestError) return NextResponse.json({ ok: false, error: error.publicMessage }, { status: error.status, headers });
  const status = error instanceof CommandAuthError
    ? error.code === "UNAUTHENTICATED" ? 401 : error.code === "FORBIDDEN" ? 403 : error.code === "SETUP_REQUIRED" ? 409 : 503
    : 400;
  return NextResponse.json({ ok: false, error: "The live dialer is unavailable. No call was placed." }, { status, headers });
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
  if (error || !data) throw new LiveRequestError(404, "That dial list is not available.");
  if (identity.role !== "owner") {
    const { data: assigned } = await admin.from("dial_list_agents").select("dial_list_id").eq("dial_list_id", listId).eq("agent_profile_id", identity.profileId).maybeSingle();
    if (!assigned) throw new CommandAuthError("FORBIDDEN");
  }
  return data as LiveList;
}

async function loadSession(admin: AdminClient, identity: Ident, sessionId: string): Promise<Session> {
  const { data, error } = await admin.from("dialer_sessions_v2").select(SESSION_COLUMNS).eq("id", sessionId).eq("workspace_id", identity.workspaceId).eq("provider", "twilio").maybeSingle();
  if (error || !data) throw new LiveRequestError(404, "That dialer session was not found.");
  if (data.agent_profile_id !== identity.profileId) throw new CommandAuthError("FORBIDDEN");
  return data as Session;
}

async function releaseSessionClaims(admin: AdminClient, sessionId: string) {
  const now = new Date().toISOString();
  await admin.from("dial_list_entries").update({ state: "queued", claimed_by_session_id: null, claimed_at: null, updated_at: now }).eq("claimed_by_session_id", sessionId).eq("state", "dialing");
  await admin.from("dialer_session_lines_v2").update({ state: "idle", entry_id: null, provider_call_id: null, updated_at: now }).eq("session_id", sessionId);
}

async function buildState(admin: AdminClient, identity: Ident, session: Session, extra: Row = {}) {
  const [listRes, lineRes, entriesRes] = await Promise.all([
    admin.from("dial_lists").select(LIST_COLUMNS).eq("id", session.dial_list_id).maybeSingle(),
    admin.from("dialer_session_lines_v2").select("state,entry_id,provider_call_id").eq("session_id", session.id).eq("line_number", 1).maybeSingle(),
    admin.from("dial_list_entries").select("id,contact_id,state,skip_reason,defer_reason,next_eligible_at,attempts,last_disposition").eq("dial_list_id", session.dial_list_id).limit(10000),
  ]);
  if (listRes.error || lineRes.error || entriesRes.error) throw new Error("STATE_READ_FAILED");
  const entries = (entriesRes.data || []) as Array<LiveEntry & Row>;
  const line = lineRes.data as { state: string; entry_id: string | null; provider_call_id: string | null } | null;
  let lead: LeadCard | null = null;
  if (line?.entry_id) {
    const entry = entries.find((e) => e.id === line.entry_id);
    if (entry) {
      const ctx = await loadLeadContext(admin, identity.workspaceId, [entry]);
      const card = ctx.get(entry.id)?.card || null;
      if (card) lead = { ...card, history: await loadLeadHistory(admin, identity.workspaceId, card.contactId) };
    }
  }
  const list = listRes.data as LiveList | null;
  return {
    ok: true,
    provider: "twilio",
    session: { id: session.id, status: session.status, listId: session.dial_list_id, listName: list?.name || "Dial list", mode: list?.mode || "power3" },
    line: { state: line?.state || "idle", entryId: line?.entry_id || null },
    lead,
    counts: listCounts(entries, new Date()),
    ...extra,
  };
}

export async function GET(request: Request) {
  try {
    if (!twilioLiveDialingEnabled()) return NextResponse.json(LIVE_DIALING_DISABLED, { status: 403, headers });
    const { identity, admin } = await context();
    const sessionId = asUuid(new URL(request.url).searchParams.get("sessionId"));
    let session: Session | null = null;
    if (sessionId) session = await loadSession(admin, identity, sessionId);
    else {
      const { data } = await admin.from("dialer_sessions_v2").select(SESSION_COLUMNS).eq("workspace_id", identity.workspaceId).eq("agent_profile_id", identity.profileId)
        .eq("provider", "twilio").in("status", ["active", "paused"]).order("created_at", { ascending: false }).limit(1);
      session = ((data || [])[0] as Session | undefined) || null;
    }
    if (!session) return NextResponse.json({ ok: true, provider: "twilio", session: null }, { headers });
    return NextResponse.json(await buildState(admin, identity, session), { headers });
  } catch (error) {
    return fail(error);
  }
}

async function start(admin: AdminClient, identity: Ident, body: Row) {
  const listId = asUuid(body.listId);
  if (!listId) throw new LiveRequestError(400, "Pick a dial list first.");
  const list = await loadList(admin, identity, listId);
  if (list.status !== "active") throw new LiveRequestError(409, "That dial list is not active.");
  if (list.mode === "ai") throw new LiveRequestError(409, "Pick a manual or power dial list.");
  const { data: open } = await admin.from("dialer_sessions_v2").select("id").eq("workspace_id", identity.workspaceId).eq("agent_profile_id", identity.profileId).in("status", ["active", "paused"]);
  for (const s of (open || []) as Array<{ id: string }>) {
    await releaseSessionClaims(admin, s.id);
    await admin.from("dialer_sessions_v2").update({ status: "stopped", ended_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", s.id);
  }
  const { data, error } = await admin.from("dialer_sessions_v2").insert({
    workspace_id: identity.workspaceId, dial_list_id: listId, agent_profile_id: identity.profileId, target_type: "browser", target_phone_e164: null,
    requested_lines: 1, effective_lines: 1, provider: "twilio", status: "active", practice_clock: null,
  }).select(SESSION_COLUMNS).single();
  if (error || !data) throw new Error("SESSION_CREATE_FAILED");
  return data as Session;
}

/** Claims entries one at a time until one passes the guard; non-dialable ones are released with their reason. */
async function next(admin: AdminClient, identity: Ident, session: Session, body: Row) {
  if (session.status !== "active") throw new LiveRequestError(409, "Resume the session to keep dialing.");
  const { data: line } = await admin.from("dialer_session_lines_v2").select("state,entry_id").eq("session_id", session.id).eq("line_number", 1).maybeSingle();
  if (lineBlocksNext(line)) throw new LiveRequestError(409, "Finish the current lead (disposition or skip) before dialing the next one.");
  const list = await loadList(admin, identity, session.dial_list_id);
  const ackEntryId = list.mode === "manual" ? asUuid(body.acknowledgeEntryId) : null;
  const decisions: Row[] = [];
  let needsAcknowledgement: LeadCard | null = null;
  let dial: { entryId: string } | null = null;
  let emptyQueue = false;

  for (let round = 0; round < MAX_CLAIM_ROUNDS && !dial && !needsAcknowledgement; round++) {
    const now = new Date();
    let claimed: { id: string; contact_id: string } | null = null;
    if (ackEntryId && round === 0) {
      const { data, error } = await admin.from("dial_list_entries")
        .update({ state: "dialing", claimed_by_session_id: session.id, claimed_at: now.toISOString(), updated_at: now.toISOString() })
        .eq("id", ackEntryId).eq("dial_list_id", session.dial_list_id).eq("state", "queued").is("claimed_by_session_id", null).select("id,contact_id").maybeSingle();
      if (error) throw new Error("CLAIM_FAILED");
      if (!data) throw new LiveRequestError(409, "That lead is no longer available.");
      claimed = { id: String(data.id), contact_id: String(data.contact_id) };
    } else {
      const { data, error } = await admin.rpc("command_claim_dial_list_entries", { p_session_id: session.id, p_limit: 1, p_now: now.toISOString() });
      if (error) throw new Error("CLAIM_FAILED");
      const row = ((data || []) as Array<{ entry_id: string; contact_id: string }>)[0];
      if (!row) { emptyQueue = true; break; }
      claimed = { id: row.entry_id, contact_id: row.contact_id };
    }
    const { data: entryRow, error: entryError } = await admin.from("dial_list_entries").select("id,contact_id,attempts,last_disposition").eq("id", claimed.id).maybeSingle();
    if (entryError || !entryRow) throw new Error("ENTRY_READ_FAILED");
    const entry = entryRow as LiveEntry;
    const { result, card } = await evaluateEntry(admin, identity.workspaceId, list, entry, now, ackEntryId === entry.id);
    if (result.ok) {
      await admin.from("dialer_session_lines_v2").upsert(
        { session_id: session.id, line_number: 1, entry_id: entry.id, provider_call_id: null, state: "dialing", updated_at: now.toISOString() },
        { onConflict: "session_id,line_number" },
      );
      dial = { entryId: entry.id };
      break;
    }
    await releaseForDecision(admin, entry.id, result.decision, now);
    decisions.push({ entryId: entry.id, lead: card?.name || "Lead", action: result.decision.action, reason: result.decision.reason, message: refusalMessage(result.decision) });
    if (result.decision.action === "acknowledge") needsAcknowledgement = card;
  }
  return buildState(admin, identity, session, { dial, decisions, needsAcknowledgement, emptyQueue });
}

async function disposition(admin: AdminClient, identity: Ident, session: Session, body: Row) {
  const entryId = asUuid(body.entryId);
  const value = String(body.disposition || "") as DialDisposition;
  if (!entryId || !(DIAL_DISPOSITIONS as readonly string[]).includes(value) || value === "abandoned") throw new LiveRequestError(400, "Pick a disposition for this call.");
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : "";
  const { data: entry, error } = await admin.from("dial_list_entries").select("id,contact_id,claimed_by_session_id").eq("id", entryId).eq("dial_list_id", session.dial_list_id).maybeSingle();
  if (error || !entry || entry.claimed_by_session_id !== session.id) throw new LiveRequestError(409, "That call is no longer connected to this session.");
  const list = await loadList(admin, identity, session.dial_list_id);
  await applyLiveDisposition(admin, {
    workspaceId: identity.workspaceId, userId: identity.userId, actorLabel: identity.displayName || "Agent", list, sessionId: session.id,
    entryId, contactId: String(entry.contact_id), disposition: value, note, callbackAt: typeof body.callbackAt === "string" ? body.callbackAt : null, now: new Date(),
  });
  return buildState(admin, identity, await loadSession(admin, identity, session.id), { dispositioned: { entryId, disposition: value } });
}

export async function POST(request: Request) {
  try {
    if (!twilioLiveDialingEnabled()) return NextResponse.json(LIVE_DIALING_DISABLED, { status: 403, headers });
    const body = ((await request.json().catch(() => null)) || {}) as Row;
    const { identity, admin } = await context();
    const action = String(body.action || "");
    if (action === "start") {
      const session = await start(admin, identity, body);
      return NextResponse.json(await buildState(admin, identity, session), { headers });
    }
    const sessionId = asUuid(body.sessionId);
    if (!sessionId) throw new LiveRequestError(400, "Start a session first.");
    const session = await loadSession(admin, identity, sessionId);
    if (action === "next") return NextResponse.json(await next(admin, identity, session, body), { headers });
    if (action === "disposition") return NextResponse.json(await disposition(admin, identity, session, body), { headers });
    if (action === "skip") {
      const entryId = asUuid(body.entryId);
      if (!entryId) throw new LiveRequestError(400, "Pick a lead to skip.");
      const now = new Date();
      await admin.from("dial_list_entries").update({ state: "queued", claimed_by_session_id: null, claimed_at: null, next_eligible_at: new Date(now.valueOf() + 60 * 60_000).toISOString(), updated_at: now.toISOString() })
        .eq("id", entryId).eq("dial_list_id", session.dial_list_id).eq("claimed_by_session_id", session.id);
      await admin.from("dialer_session_lines_v2").update({ state: "idle", entry_id: null, provider_call_id: null, updated_at: now.toISOString() }).eq("session_id", session.id).eq("entry_id", entryId);
      return NextResponse.json(await buildState(admin, identity, session), { headers });
    }
    if (action === "pause" || action === "resume" || action === "stop") {
      if (session.status === "stopped" || session.status === "completed") throw new LiveRequestError(409, "This session has ended. Start a new one.");
      if (action === "stop") await releaseSessionClaims(admin, session.id);
      const status = action === "pause" ? "paused" : action === "resume" ? "active" : "stopped";
      await admin.from("dialer_sessions_v2").update({ status, updated_at: new Date().toISOString(), ...(action === "stop" ? { ended_at: new Date().toISOString() } : {}) }).eq("id", session.id);
      return NextResponse.json(await buildState(admin, identity, await loadSession(admin, identity, session.id)), { headers });
    }
    throw new LiveRequestError(400, "Unknown dialer action.");
  } catch (error) {
    return fail(error);
  }
}
