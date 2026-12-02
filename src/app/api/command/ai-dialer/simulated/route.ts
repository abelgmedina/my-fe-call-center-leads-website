import { NextResponse } from "next/server";
import { CommandAuthError, requireCommandIdentity } from "@/lib/command-crm/auth";
import { getCommandAdminClient } from "@/lib/command-crm/supabase";
import { normalizeCommandPhone } from "@/lib/command-crm/intake-normalize";
import { SimulatedBlandProvider } from "@/lib/command-crm/dialer/provider";
import { parsePracticeClock } from "@/lib/command-crm/dialer/clock";
import { listCounts, loadLeadContext } from "@/lib/command-crm/dialer/session";
import {
  attemptsOnLeadLocalDay, entryUpdateForDecision, evaluateDialability, resolveLeadTimezones, type DialDisposition,
} from "@/lib/command-crm/dialer-guard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };
const MAX_PER_REQUEST = 100;
const uuid = (value: unknown) =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value : null;

type Entry = { id: string; contact_id: string; attempts: number; last_attempt_at: string | null; last_disposition: string | null };

class AiQueueError extends Error {
  constructor(public readonly status: number, public readonly publicMessage: string) {
    super(publicMessage);
  }
}

function failure(error: unknown) {
  if (error instanceof AiQueueError) return NextResponse.json({ ok: false, error: error.publicMessage }, { status: error.status, headers });
  const status = error instanceof CommandAuthError ? (error.code === "UNAUTHENTICATED" ? 401 : error.code === "FORBIDDEN" ? 403 : 503) : 400;
  return NextResponse.json({ ok: false, error: "AI queue unavailable. No provider request was sent." }, { status, headers });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const listId = uuid(body?.listId);
    if (!listId) throw new AiQueueError(400, "Pick an AI dial list first.");
    let transferPhone: string;
    try {
      transferPhone = normalizeCommandPhone(String(body?.transferPhone || ""));
    } catch {
      throw new AiQueueError(400, "Enter a valid transfer phone number.");
    }
    const identity = await requireCommandIdentity();
    const admin = getCommandAdminClient();
    if (!admin) throw new CommandAuthError("CONFIGURATION");
    const practice = parsePracticeClock(body?.practiceClock, "simulated");
    if (body?.practiceClock && !practice) throw new AiQueueError(400, "The practice clock must be a valid time within 14 days.");
    const now = practice || new Date();
    const nowIso = now.toISOString();

    const { data: list, error } = await admin.from("dial_lists")
      .select("id,status,max_daily_attempts,max_total_attempts,min_attempt_gap_minutes")
      .eq("id", listId).eq("workspace_id", identity.workspaceId).eq("mode", "ai").maybeSingle();
    if (error || !list || list.status !== "active") throw new AiQueueError(404, "That AI dial list is not available.");
    if (identity.role !== "owner") {
      if (!identity.profileId) throw new CommandAuthError("FORBIDDEN");
      const { data: assignment } = await admin.from("dial_list_agents").select("dial_list_id").eq("dial_list_id", listId).eq("agent_profile_id", identity.profileId).maybeSingle();
      if (!assignment) throw new CommandAuthError("FORBIDDEN");
    }

    const { data: entries, error: entryError } = await admin.from("dial_list_entries")
      .select("id,contact_id,attempts,last_attempt_at,last_disposition")
      .eq("dial_list_id", listId).eq("state", "queued").is("claimed_by_session_id", null)
      .or(`next_eligible_at.is.null,next_eligible_at.lte.${nowIso}`)
      .order("created_at").limit(MAX_PER_REQUEST);
    if (entryError) throw new Error("ENTRY_READ_FAILED");
    const rows = (entries || []) as Entry[];
    const ids = rows.map((e) => e.id);
    const [{ data: history, error: historyError }, leads] = await Promise.all([
      ids.length ? admin.from("command_dial_attempts").select("entry_id,attempted_at").in("entry_id", ids).order("attempted_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
      loadLeadContext(admin, String(identity.workspaceId), rows),
    ]);
    if (historyError) throw new Error("ATTEMPT_READ_FAILED");

    const batchTag = `${listId.slice(0, 8)}-${Date.now().toString(36)}`;
    const provider = new SimulatedBlandProvider(typeof body?.seed === "number" ? body.seed : Date.now() & 0xffffffff, `sim-ai-${batchTag}`);
    const result = { queued: 0, skipped: 0, deferred: 0, reasons: {} as Record<string, number> };
    const bump = (reason: string) => (result.reasons[reason] = (result.reasons[reason] || 0) + 1);

    for (const entry of rows) {
      // Claim first: a concurrent queue request sees this entry as dialing and leaves it alone.
      const { data: claim, error: claimError } = await admin.from("dial_list_entries")
        .update({ state: "dialing", claimed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq("id", entry.id).eq("state", "queued").is("claimed_by_session_id", null).select("id").maybeSingle();
      if (claimError) throw new Error("ENTRY_CLAIM_FAILED");
      if (!claim) continue;
      const lead = leads.get(entry.id);
      let phone: string;
      try {
        phone = normalizeCommandPhone(lead?.rawPhone || "");
      } catch {
        await admin.from("dial_list_entries").update(entryUpdateForDecision({ dialable: false, action: "skip", reason: "invalid_phone" }, new Date().toISOString())).eq("id", entry.id);
        result.skipped++;
        bump("invalid_phone");
        continue;
      }
      const { data: suppression } = await admin.from("suppression_list").select("id").eq("workspace_id", identity.workspaceId).eq("phone_e164", phone).maybeSingle();
      const profile = lead?.profile || {};
      const state = typeof profile.state_or_region === "string" ? profile.state_or_region : null;
      const zip = typeof profile.postal_code === "string" ? profile.postal_code : null;
      const past = ((history || []) as Array<{ entry_id: string; attempted_at: string }>).filter((h) => h.entry_id === entry.id).map((h) => h.attempted_at);
      const decision = evaluateDialability({
        mode: "ai", phone, state, zip, consent: lead?.consent || undefined, suppressed: Boolean(suppression),
        attemptsToday: attemptsOnLeadLocalDay(past, resolveLeadTimezones(state, zip, phone), now),
        attemptsTotal: Math.max(entry.attempts, past.length), lastAttemptAt: entry.last_attempt_at || past[0] || null,
        lastDisposition: (entry.last_disposition as DialDisposition | null) || null,
        limits: { daily: list.max_daily_attempts, total: list.max_total_attempts, gapMinutes: list.min_attempt_gap_minutes }, now,
      });
      if (!decision.dialable) {
        await admin.from("dial_list_entries").update(entryUpdateForDecision(decision, new Date().toISOString())).eq("id", entry.id);
        if (decision.action === "defer") result.deferred++;
        else result.skipped++;
        bump(decision.reason);
        continue;
      }
      const call = await provider.queueAiCall({ phone, leadId: entry.contact_id, transferPhoneNumber: transferPhone });
      const { error: logError } = await admin.from("call_logs").insert({
        workspace_id: identity.workspaceId, lead_id: entry.contact_id, provider: "simulated", provider_call_id: call.providerCallId,
        direction: "outbound", to_number: phone, transferred_to: transferPhone, status: "queued",
        raw_payload: { simulated: true, listId, practiceClock: Boolean(practice) },
      });
      const { error: attemptError } = await admin.from("command_dial_attempts").insert({
        workspace_id: identity.workspaceId, dial_list_id: listId, entry_id: entry.id, provider: "simulated",
        provider_call_id: call.providerCallId, outcome: "queued", attempted_at: nowIso,
        metadata: { simulated: true, ai: true, practiceClock: Boolean(practice) },
      });
      if (logError || attemptError) {
        await admin.from("dial_list_entries").update({ state: "queued", claimed_at: null, updated_at: new Date().toISOString() }).eq("id", entry.id);
        throw new Error("ATTEMPT_RECORD_FAILED");
      }
      // A real Bland webhook would report the outcome; in Preview the lead simply waits out the retry gap.
      await admin.from("dial_list_entries").update({
        state: "queued", attempts: entry.attempts + 1, last_attempt_at: nowIso, claimed_at: null, skip_reason: null,
        next_eligible_at: new Date(now.valueOf() + list.min_attempt_gap_minutes * 60_000).toISOString(), defer_reason: "attempt_gap",
        updated_at: new Date().toISOString(),
      }).eq("id", entry.id);
      result.queued++;
    }

    const { data: all } = await admin.from("dial_list_entries").select("state,skip_reason,defer_reason,next_eligible_at").eq("dial_list_id", listId).limit(10000);
    return NextResponse.json(
      { ok: true, ...result, counts: listCounts((all || []) as Array<Record<string, unknown>>, now), clock: { now: nowIso, practice: Boolean(practice) }, notice: "SIMULATED AI queue only — no Bland request was sent." },
      { headers },
    );
  } catch (error) {
    return failure(error);
  }
}
