import { NextResponse } from "next/server";
import { CommandAuthError, requireCommandIdentity, type CommandIdentity } from "@/lib/command-crm/auth";
import { getCommandAdminClient } from "@/lib/command-crm/supabase";
import { normalizeCommandPhone } from "@/lib/command-crm/intake-normalize";
import {
  DIAL_DISPOSITIONS, attemptsOnLeadLocalDay, dispositionTransition, entryUpdateForDecision, evaluateDialability,
  nextEffectiveLines, resolveLeadTimezones, type DialDisposition,
} from "@/lib/command-crm/dialer-guard";
import { SimulatedDialerProvider, orchestrateBatch, seedFromString, type AgentTarget } from "@/lib/command-crm/dialer/provider";
import { parsePracticeClock, sessionClock } from "@/lib/command-crm/dialer/clock";
import { decisionSummary, listCounts, loadLeadContext, loadLeadHistory, sessionStats, type AdminClient, type LeadCard } from "@/lib/command-crm/dialer/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };
const SIM_NOTICE = "SIMULATED — no real calls were placed.";
type Row = Record<string, unknown>;
type Session = {
  id: string; workspace_id: string; dial_list_id: string; agent_profile_id: string | null; target_type: "browser" | "phone";
  target_phone_e164: string | null; requested_lines: number; effective_lines: number; status: string; created_at: string;
  practice_clock: string | null; batch_count: number;
};
type DialList = { id: string; name: string; mode: "manual" | "power3" | "ai"; status: string; max_daily_attempts: number; max_total_attempts: number; min_attempt_gap_minutes: number };

class DialerRequestError extends Error {
  constructor(public readonly status: number, public readonly publicMessage: string) {
    super(publicMessage);
  }
}

const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : null);
const SESSION_COLUMNS = "id,workspace_id,dial_list_id,agent_profile_id,target_type,target_phone_e164,requested_lines,effective_lines,status,created_at,practice_clock,batch_count";
const LIST_COLUMNS = "id,name,mode,status,max_daily_attempts,max_total_attempts,min_attempt_gap_minutes";

function fail(error: unknown) {
  if (error instanceof DialerRequestError)
    return NextResponse.json({ ok: false, error: error.publicMessage }, { status: error.status, headers });
  const status = error instanceof CommandAuthError
    ? error.code === "UNAUTHENTICATED" ? 401 : error.code === "FORBIDDEN" ? 403 : error.code === "SETUP_REQUIRED" ? 409 : 503
    : 400;
  return NextResponse.json({ ok: false, error: "Simulated dialer is unavailable. No call was placed." }, { status, headers });
}

async function context() {
  const identity = await requireCommandIdentity();
  if (!identity.profileId || !identity.workspaceId) throw new CommandAuthError("SETUP_REQUIRED");
  const admin = getCommandAdminClient();
  if (!admin) throw new CommandAuthError("CONFIGURATION");
  return { identity: identity as CommandIdentity & { profileId: string; workspaceId: string }, admin };
}

async function loadList(admin: AdminClient, identity: CommandIdentity, listId: string): Promise<DialList> {
  const { data, error } = await admin.from("dial_lists").select(LIST_COLUMNS).eq("id", listId).eq("workspace_id", identity.workspaceId).maybeSingle();
  if (error || !data) throw new DialerRequestError(404, "That dial list is not available.");
  if (identity.role !== "owner") {
    const { data: assigned } = await admin.from("dial_list_agents").select("dial_list_id").eq("dial_list_id", listId).eq("agent_profile_id", identity.profileId || "").maybeSingle();
    if (!assigned) throw new CommandAuthError("FORBIDDEN");
  }
  return data as DialList;
}

async function loadSession(admin: AdminClient, identity: CommandIdentity, sessionId: string): Promise<Session> {
  const { data, error } = await admin.from("dialer_sessions_v2").select(SESSION_COLUMNS).eq("id", sessionId).eq("workspace_id", identity.workspaceId).maybeSingle();
  if (error || !data) throw new DialerRequestError(404, "That dialer session was not found.");
  if (identity.role !== "owner" && data.agent_profile_id !== identity.profileId) throw new CommandAuthError("FORBIDDEN");
  return data as Session;
}

async function releaseSessionClaims(admin: AdminClient, sessionId: string) {
  await admin.from("dial_list_entries").update({ state: "queued", claimed_by_session_id: null, claimed_at: null, updated_at: new Date().toISOString() })
    .eq("claimed_by_session_id", sessionId).eq("state", "dialing");
  await admin.from("dialer_session_lines_v2").update({ state: "idle", entry_id: null, provider_call_id: null, updated_at: new Date().toISOString() }).eq("session_id", sessionId);
}

async function buildState(admin: AdminClient, identity: CommandIdentity, session: Session, extra: Row = {}) {
  const clock = sessionClock(session.practice_clock, session.created_at);
  const [list, linesRes, attemptsRes, entriesRes] = await Promise.all([
    admin.from("dial_lists").select(LIST_COLUMNS).eq("id", session.dial_list_id).maybeSingle(),
    admin.from("dialer_session_lines_v2").select("line_number,state,entry_id,provider_call_id,updated_at").eq("session_id", session.id).order("line_number"),
    admin.from("command_dial_attempts").select("outcome").eq("session_id", session.id),
    admin.from("dial_list_entries").select("id,contact_id,state,skip_reason,defer_reason,next_eligible_at,attempts,last_disposition").eq("dial_list_id", session.dial_list_id).limit(10000),
  ]);
  if (linesRes.error || attemptsRes.error || entriesRes.error) throw new Error("STATE_READ_FAILED");
  const entries = (entriesRes.data || []) as Array<{ id: string; contact_id: string; attempts: number; last_disposition: string | null } & Row>;
  const lineRows = (linesRes.data || []) as Array<{ line_number: number; state: string; entry_id: string | null }>;
  const lineEntries = entries.filter((e) => lineRows.some((l) => l.entry_id === e.id));
  const leadContext = await loadLeadContext(admin, String(identity.workspaceId), lineEntries);
  const lines = Array.from({ length: session.requested_lines }, (_, i) => {
    const row = lineRows.find((l) => l.line_number === i + 1);
    const card = row?.entry_id ? leadContext.get(row.entry_id)?.card || null : null;
    return { line: i + 1, state: row?.state || "idle", entryId: row?.entry_id || null, leadName: card?.name || null, active: i < session.effective_lines };
  });
  const bridged = lineRows.find((l) => l.state === "bridged" && l.entry_id);
  const connectedCard: LeadCard | null = bridged?.entry_id ? leadContext.get(bridged.entry_id)?.card || null : null;
  // Screen pop: the answered lead's full record plus recent notes.
  const connected: LeadCard | null = connectedCard
    ? { ...connectedCard, history: await loadLeadHistory(admin, String(identity.workspaceId), connectedCard.contactId) }
    : null;
  return {
    ok: true,
    provider: "simulated",
    notice: SIM_NOTICE,
    session: {
      id: session.id, status: session.status, listId: session.dial_list_id, listName: (list.data as DialList | null)?.name || "Dial list",
      mode: (list.data as DialList | null)?.mode || "power3", target: session.target_type, targetPhone: session.target_phone_e164,
      requestedLines: session.requested_lines, effectiveLines: session.effective_lines, batches: session.batch_count,
    },
    clock: { now: clock.toISOString(), practice: Boolean(session.practice_clock) },
    lines,
    connected,
    stats: sessionStats((attemptsRes.data || []) as Array<{ outcome: string }>),
    counts: listCounts(entries, clock),
    ...extra,
  };
}

async function latestSession(admin: AdminClient, identity: CommandIdentity, mode: "manual" | "power3") {
  const { data } = await admin.from("dialer_sessions_v2").select(SESSION_COLUMNS + ",dial_lists!inner(mode)")
    .eq("workspace_id", identity.workspaceId).eq("agent_profile_id", identity.profileId || "").in("status", ["active", "paused"])
    .eq("dial_lists.mode", mode).order("created_at", { ascending: false }).limit(1);
  return ((data || [])[0] as unknown as Session | undefined) || null;
}

export async function GET(request: Request) {
  try {
    const { identity, admin } = await context();
    const url = new URL(request.url);
    const mode = url.searchParams.get("mode") === "manual" ? "manual" : "power3";
    const sessionId = uuid(url.searchParams.get("sessionId"));
    const session = sessionId ? await loadSession(admin, identity, sessionId) : await latestSession(admin, identity, mode);
    if (!session) return NextResponse.json({ ok: true, provider: "simulated", notice: SIM_NOTICE, session: null }, { headers });
    return NextResponse.json(await buildState(admin, identity, session), { headers });
  } catch (error) {
    return fail(error);
  }
}

async function start(admin: AdminClient, identity: CommandIdentity & { profileId: string; workspaceId: string }, body: Row) {
  const listId = uuid(body.listId);
  if (!listId) throw new DialerRequestError(400, "Pick a dial list first.");
  const mode = body.mode === "manual" ? "manual" : "power3";
  const list = await loadList(admin, identity, listId);
  if (list.status !== "active") throw new DialerRequestError(409, "That dial list is not active.");
  if (list.mode !== mode) throw new DialerRequestError(409, mode === "manual" ? "Pick a manual dial list." : "Pick a Power3 dial list.");
  let targetPhone: string | null = null;
  if (body.target === "phone") {
    try {
      targetPhone = normalizeCommandPhone(String(body.phone || ""));
    } catch {
      throw new DialerRequestError(400, "Enter a valid agent phone number for call transfers.");
    }
  }
  const practice = parsePracticeClock(body.practiceClock, "simulated");
  if (body.practiceClock && !practice) throw new DialerRequestError(400, "The practice clock must be a valid time within 14 days.");
  const { data: open } = await admin.from("dialer_sessions_v2").select("id").eq("workspace_id", identity.workspaceId).eq("agent_profile_id", identity.profileId).in("status", ["active", "paused"]);
  for (const s of (open || []) as Array<{ id: string }>) {
    await releaseSessionClaims(admin, s.id);
    await admin.from("dialer_sessions_v2").update({ status: "stopped", ended_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", s.id);
  }
  const lines = mode === "manual" ? 1 : 3;
  const { data, error } = await admin.from("dialer_sessions_v2").insert({
    workspace_id: identity.workspaceId, dial_list_id: listId, agent_profile_id: identity.profileId,
    target_type: targetPhone ? "phone" : "browser", target_phone_e164: targetPhone, requested_lines: lines, effective_lines: lines,
    provider: "simulated", status: "active", practice_clock: practice ? practice.toISOString() : null,
  }).select(SESSION_COLUMNS).single();
  if (error || !data) throw new Error("SESSION_CREATE_FAILED");
  return data as Session;
}

async function dialNext(admin: AdminClient, identity: CommandIdentity & { profileId: string; workspaceId: string }, session: Session, body: Row) {
  if (session.status !== "active") throw new DialerRequestError(409, "Resume the session to keep dialing.");
  const { data: pending } = await admin.from("dialer_session_lines_v2").select("entry_id").eq("session_id", session.id).eq("state", "bridged").not("entry_id", "is", null).limit(1);
  if ((pending || []).length) throw new DialerRequestError(409, "Disposition the connected lead before dialing the next batch.");
  const list = await loadList(admin, identity, session.dial_list_id);
  const clock = sessionClock(session.practice_clock, session.created_at);
  const clockIso = clock.toISOString();
  const ackEntryId = list.mode === "manual" ? uuid(body.acknowledgeEntryId) : null;

  let claimed: Array<{ entry_id: string; contact_id: string; phone_e164: string }> = [];
  if (ackEntryId) {
    const { data, error } = await admin.from("dial_list_entries")
      .update({ state: "dialing", claimed_by_session_id: session.id, claimed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", ackEntryId).eq("dial_list_id", session.dial_list_id).eq("state", "queued").is("claimed_by_session_id", null)
      .select("id,contact_id").maybeSingle();
    if (error) throw new Error("CLAIM_FAILED");
    if (!data) throw new DialerRequestError(409, "That lead is no longer available.");
    claimed = [{ entry_id: String(data.id), contact_id: String(data.contact_id), phone_e164: "" }];
  } else {
    const { data, error } = await admin.rpc("command_claim_dial_list_entries", { p_session_id: session.id, p_limit: session.effective_lines, p_now: clockIso });
    if (error) throw new Error("CLAIM_FAILED");
    claimed = (data || []) as typeof claimed;
  }

  const entryIds = claimed.map((c) => c.entry_id);
  const [entriesRes, historyRes] = await Promise.all([
    entryIds.length ? admin.from("dial_list_entries").select("id,contact_id,attempts,last_disposition").in("id", entryIds) : Promise.resolve({ data: [], error: null }),
    entryIds.length ? admin.from("command_dial_attempts").select("entry_id,attempted_at").in("entry_id", entryIds).order("attempted_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
  ]);
  if (entriesRes.error || historyRes.error) throw new Error("ENTRY_READ_FAILED");
  const entries = (entriesRes.data || []) as Array<{ id: string; contact_id: string; attempts: number; last_disposition: string | null }>;
  const leads = await loadLeadContext(admin, identity.workspaceId, entries);
  const phones: Record<string, string | null> = {};
  for (const e of entries) {
    try {
      phones[e.id] = normalizeCommandPhone(leads.get(e.id)?.rawPhone || "");
    } catch {
      phones[e.id] = null;
    }
  }
  const validPhones = Object.values(phones).filter((p): p is string => Boolean(p));
  const { data: suppressedRows } = validPhones.length
    ? await admin.from("suppression_list").select("phone_e164").eq("workspace_id", identity.workspaceId).in("phone_e164", validPhones)
    : { data: [] };
  const suppressed = new Set(((suppressedRows || []) as Array<{ phone_e164: string }>).map((r) => r.phone_e164));
  const history = (historyRes.data || []) as Array<{ entry_id: string; attempted_at: string }>;

  const eligible: Array<{ entry: (typeof entries)[number]; phone: string; card: LeadCard; manualAck: boolean }> = [];
  const outcomes: Array<Row> = [];
  let needsAcknowledgement: LeadCard | null = null;
  for (const entry of entries) {
    const lead = leads.get(entry.id);
    const phone = phones[entry.id];
    if (!lead || !phone) {
      await admin.from("dial_list_entries").update(entryUpdateForDecision({ dialable: false, action: "skip", reason: "invalid_phone" }, new Date().toISOString())).eq("id", entry.id);
      outcomes.push({ entryId: entry.id, action: "skip", reason: "invalid_phone" });
      continue;
    }
    const state = typeof lead.profile.state_or_region === "string" ? lead.profile.state_or_region : null;
    const zip = typeof lead.profile.postal_code === "string" ? lead.profile.postal_code : null;
    const zones = resolveLeadTimezones(state, zip, phone);
    const past = history.filter((h) => h.entry_id === entry.id).map((h) => h.attempted_at);
    const decision = evaluateDialability({
      mode: list.mode, phone, state, zip, consent: lead.consent || undefined, manualAcknowledged: entry.id === ackEntryId,
      suppressed: suppressed.has(phone), attemptsToday: attemptsOnLeadLocalDay(past, zones, clock), attemptsTotal: Math.max(entry.attempts, past.length),
      lastAttemptAt: past[0] || null, lastDisposition: (entry.last_disposition as DialDisposition | null) || null,
      limits: { daily: list.max_daily_attempts, total: list.max_total_attempts, gapMinutes: list.min_attempt_gap_minutes }, now: clock,
    });
    if (!decision.dialable) {
      await admin.from("dial_list_entries").update(entryUpdateForDecision(decision, new Date().toISOString())).eq("id", entry.id);
      if (decision.action === "acknowledge") needsAcknowledgement = lead.card;
      outcomes.push({ entryId: entry.id, lead: lead.card.name, ...decisionSummary(decision) });
      continue;
    }
    eligible.push({ entry, phone, card: lead.card, manualAck: entry.id === ackEntryId && !lead.consent });
  }

  const batchNo = session.batch_count + 1;
  let summary: Row = { placed: 0, bridged: null, abandoned: 0 };
  if (eligible.length) {
    const seed = typeof body.seed === "number" && Number.isFinite(body.seed) ? Number(body.seed) : seedFromString(`${session.id}:${batchNo}`);
    const provider = new SimulatedDialerProvider(seed, { idPrefix: `sim-${session.id.slice(0, 8)}-b${batchNo}` });
    const target: AgentTarget = session.target_type === "phone" && session.target_phone_e164 ? { type: "phone", phone: session.target_phone_e164 } : { type: "browser" };
    const batch = await orchestrateBatch(provider, eligible.map((e, i) => ({ line: i + 1, phone: e.phone, leadId: e.entry.contact_id })), target);
    for (const line of batch.lines) {
      const source = eligible[line.line - 1];
      const autoDisposition: DialDisposition | null =
        line.state === "bridged" ? null : line.state === "abandoned" ? "abandoned" : line.state === "dropped" ? "no_answer" : line.state;
      const { error: attemptError } = await admin.from("command_dial_attempts").insert({
        workspace_id: identity.workspaceId, dial_list_id: session.dial_list_id, entry_id: source.entry.id, session_id: session.id,
        provider: "simulated", provider_call_id: line.call.id, outcome: line.state === "bridged" ? "bridged" : line.state,
        disposition: autoDisposition, attempted_at: clockIso, completed_at: line.state === "bridged" ? null : clockIso,
        metadata: {
          simulated: true, batch: batchNo, line: line.line, practiceClock: Boolean(session.practice_clock),
          ...(line.state === "abandoned" ? { abandonMessage: "played (simulated)" } : {}),
          ...(source.manualAck ? { manualAcknowledgement: { by: identity.userId, at: new Date().toISOString() } } : {}),
          ...(line.state === "bridged" ? { bridgedTo: target.type } : {}),
        },
      });
      if (attemptError) {
        await releaseSessionClaims(admin, session.id);
        throw new Error("ATTEMPT_RECORD_FAILED");
      }
      const base = { attempts: source.entry.attempts + 1, last_attempt_at: clockIso, defer_reason: null, skip_reason: null, updated_at: new Date().toISOString() };
      if (line.state === "bridged") {
        await admin.from("dial_list_entries").update({ ...base, state: "dialing", claimed_by_session_id: session.id }).eq("id", source.entry.id);
      } else {
        const t = dispositionTransition(autoDisposition as DialDisposition, clock, list.min_attempt_gap_minutes);
        await admin.from("dial_list_entries").update({ ...base, state: t.state, next_eligible_at: t.nextEligibleAt, last_disposition: autoDisposition, claimed_by_session_id: null, claimed_at: null }).eq("id", source.entry.id);
      }
      await admin.from("dialer_session_lines_v2").upsert(
        { session_id: session.id, line_number: line.line, entry_id: source.entry.id, provider_call_id: line.call.id, state: line.state, updated_at: new Date().toISOString() },
        { onConflict: "session_id,line_number" },
      );
    }
    const used = new Set(batch.lines.map((l) => l.line));
    for (let n = 1; n <= session.requested_lines; n++)
      if (!used.has(n)) await admin.from("dialer_session_lines_v2").upsert({ session_id: session.id, line_number: n, entry_id: null, provider_call_id: null, state: "idle", updated_at: new Date().toISOString() }, { onConflict: "session_id,line_number" });
    summary = {
      placed: batch.lines.length,
      bridged: batch.connected ? eligible[batch.connected.request.line - 1]?.card.name || null : null,
      abandoned: batch.lines.filter((l) => l.state === "abandoned").length,
      lines: batch.lines.map((l) => ({ line: l.line, state: l.state, lead: eligible[l.line - 1]?.card.name || null })),
    };
  } else {
    for (let n = 1; n <= session.requested_lines; n++)
      await admin.from("dialer_session_lines_v2").upsert({ session_id: session.id, line_number: n, entry_id: null, provider_call_id: null, state: "idle", updated_at: new Date().toISOString() }, { onConflict: "session_id,line_number" });
  }

  const { data: attempts } = await admin.from("command_dial_attempts").select("outcome").eq("session_id", session.id);
  const stats = sessionStats((attempts || []) as Array<{ outcome: string }>);
  const effective = list.mode === "manual" ? 1 : nextEffectiveLines(session.effective_lines, session.requested_lines, stats.answered, stats.abandoned);
  await admin.from("dialer_sessions_v2").update({ batch_count: eligible.length ? batchNo : session.batch_count, effective_lines: effective, updated_at: new Date().toISOString() }).eq("id", session.id);
  const fresh = await loadSession(admin, identity, session.id);
  return buildState(admin, identity, fresh, {
    batch: { ...summary, decisions: outcomes, emptyQueue: !claimed.length },
    needsAcknowledgement,
    pacing: effective < session.effective_lines ? { reduced: true, from: session.effective_lines, to: effective } : effective > session.effective_lines ? { restored: true, from: session.effective_lines, to: effective } : null,
  });
}

async function disposition(admin: AdminClient, identity: CommandIdentity & { profileId: string; workspaceId: string }, session: Session, body: Row) {
  const entryId = uuid(body.entryId);
  const value = String(body.disposition || "") as DialDisposition;
  if (!entryId || !(DIAL_DISPOSITIONS as readonly string[]).includes(value) || value === "abandoned")
    throw new DialerRequestError(400, "Pick a disposition for this call.");
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : "";
  const { data: entry, error } = await admin.from("dial_list_entries").select("id,contact_id,state,claimed_by_session_id").eq("id", entryId).eq("dial_list_id", session.dial_list_id).maybeSingle();
  if (error || !entry || entry.claimed_by_session_id !== session.id) throw new DialerRequestError(409, "That call is no longer connected to this session.");
  const list = await loadList(admin, identity, session.dial_list_id);
  const clock = sessionClock(session.practice_clock, session.created_at);
  const t = dispositionTransition(value, clock, list.min_attempt_gap_minutes, typeof body.callbackAt === "string" ? body.callbackAt : null);
  await admin.from("dial_list_entries").update({
    state: t.state, next_eligible_at: t.nextEligibleAt, last_disposition: value, claimed_by_session_id: null, claimed_at: null,
    defer_reason: null, skip_reason: t.state === "done" || t.state === "suppressed" ? `disposition:${value}` : null, updated_at: new Date().toISOString(),
  }).eq("id", entryId);
  if (t.suppressReason) {
    const leads = await loadLeadContext(admin, identity.workspaceId, [{ id: entryId, contact_id: String(entry.contact_id) }]);
    try {
      const phone = normalizeCommandPhone(leads.get(entryId)?.rawPhone || "");
      await admin.from("suppression_list").upsert(
        { workspace_id: identity.workspaceId, phone_e164: phone, reason: t.suppressReason, source: "dialer_disposition", created_by: identity.userId },
        { onConflict: "workspace_id,phone_e164", ignoreDuplicates: true },
      );
    } catch {
      // An invalid stored phone cannot be dialed again anyway; the entry is already terminal.
    }
  }
  await admin.from("command_dial_attempts").update({ disposition: value, completed_at: clock.toISOString() }).eq("session_id", session.id).eq("entry_id", entryId).eq("outcome", "bridged").is("disposition", null);
  await admin.from("dialer_session_lines_v2").update({ state: "completed", updated_at: new Date().toISOString() }).eq("session_id", session.id).eq("entry_id", entryId);
  await admin.from("activity_events").insert({
    workspace_id: identity.workspaceId, contact_id: entry.contact_id, kind: "call",
    body: `Simulated ${list.mode === "manual" ? "manual" : "Power3"} call — disposition: ${value.replace(/_/g, " ")}${note ? `. Note: ${note}` : ""}`,
    created_by: identity.userId, created_by_label: identity.displayName || "Agent",
  });
  return buildState(admin, identity, await loadSession(admin, identity, session.id), { dispositioned: { entryId, disposition: value } });
}

export async function POST(request: Request) {
  try {
    const body = ((await request.json().catch(() => null)) || {}) as Row;
    const { identity, admin } = await context();
    const action = String(body.action || "");
    if (action === "start") {
      const session = await start(admin, identity, body);
      return NextResponse.json(await buildState(admin, identity, session), { headers });
    }
    const sessionId = uuid(body.sessionId);
    if (!sessionId) throw new DialerRequestError(400, "Start a session first.");
    const session = await loadSession(admin, identity, sessionId);
    if (action === "next") return NextResponse.json(await dialNext(admin, identity, session, body), { headers });
    if (action === "disposition") return NextResponse.json(await disposition(admin, identity, session, body), { headers });
    if (action === "defer") {
      const entryId = uuid(body.entryId);
      if (!entryId) throw new DialerRequestError(400, "Pick a lead to skip.");
      const clock = sessionClock(session.practice_clock, session.created_at);
      await admin.from("dial_list_entries").update({ next_eligible_at: new Date(clock.valueOf() + 60 * 60_000).toISOString(), updated_at: new Date().toISOString() })
        .eq("id", entryId).eq("dial_list_id", session.dial_list_id).eq("state", "queued");
      return NextResponse.json(await buildState(admin, identity, session), { headers });
    }
    if (action === "pause" || action === "resume" || action === "stop") {
      if (session.status === "stopped" || session.status === "completed") throw new DialerRequestError(409, "This session has ended. Start a new one.");
      if (action === "stop") await releaseSessionClaims(admin, session.id);
      const status = action === "pause" ? "paused" : action === "resume" ? "active" : "stopped";
      await admin.from("dialer_sessions_v2").update({ status, updated_at: new Date().toISOString(), ...(action === "stop" ? { ended_at: new Date().toISOString() } : {}) }).eq("id", session.id);
      return NextResponse.json(await buildState(admin, identity, await loadSession(admin, identity, session.id)), { headers });
    }
    throw new DialerRequestError(400, "Unknown dialer action.");
  } catch (error) {
    return fail(error);
  }
}
