import { dispositionTransition, entryUpdateForDecision, type DialDisposition, type DialMode } from "../dialer-guard";
import { normalizeCommandPhone } from "../intake-normalize";
import { guardLiveEntry, type LiveGuardResult } from "./live";
import { loadLeadContext, type AdminClient, type LeadCard } from "./session";

type Row = Record<string, unknown>;

export type LiveList = { id: string; name: string; mode: DialMode; status: string; max_daily_attempts: number; max_total_attempts: number; min_attempt_gap_minutes: number };
export type LiveEntry = { id: string; contact_id: string; attempts: number; last_disposition: string | null };

export const LIST_COLUMNS = "id,name,mode,status,max_daily_attempts,max_total_attempts,min_attempt_gap_minutes";

/**
 * Loads everything the guard needs for one entry and evaluates it. Used when an
 * entry is claimed AND again when Twilio asks for TwiML, so a stale claim can
 * never dial a lead that has since become non-dialable.
 */
export async function evaluateEntry(
  admin: AdminClient, workspaceId: string, list: LiveList, entry: LiveEntry, now: Date, manualAcknowledged = false,
): Promise<{ result: LiveGuardResult; card: LeadCard | null }> {
  const leads = await loadLeadContext(admin, workspaceId, [entry]);
  const lead = leads.get(entry.id);
  let phone: string | null = null;
  try {
    phone = lead ? normalizeCommandPhone(lead.rawPhone) : null;
  } catch {
    phone = null;
  }
  const [{ data: past }, { data: suppressedRows }] = await Promise.all([
    admin.from("command_dial_attempts").select("attempted_at").eq("entry_id", entry.id).order("attempted_at", { ascending: false }),
    phone ? admin.from("suppression_list").select("phone_e164").eq("workspace_id", workspaceId).eq("phone_e164", phone) : Promise.resolve({ data: [] as Row[] }),
  ]);
  const result = guardLiveEntry({
    list, entry, lead,
    pastAttempts: ((past || []) as Array<{ attempted_at: string }>).map((r) => r.attempted_at),
    suppressedPhones: new Set(((suppressedRows || []) as Array<{ phone_e164: string }>).map((r) => r.phone_e164)),
    now, manualAcknowledged,
  });
  return { result, card: lead?.card || null };
}

/** Releases a claimed entry back to the queue (or to its terminal state) after a non-dialable decision. */
export async function releaseForDecision(admin: AdminClient, entryId: string, decision: Extract<LiveGuardResult, { ok: false }>["decision"], now: Date) {
  await admin.from("dial_list_entries").update(entryUpdateForDecision(decision, now.toISOString())).eq("id", entryId);
}

/**
 * Records the agent's disposition for the lead on the line: updates the entry,
 * suppression (DNC / wrong number), the attempt and call log, and the lead's
 * activity timeline. Mirrors the simulated dialer's rules.
 */
export async function applyLiveDisposition(
  admin: AdminClient,
  args: {
    workspaceId: string; userId: string; actorLabel: string; list: LiveList; sessionId: string; entryId: string; contactId: string;
    disposition: DialDisposition; note: string; callbackAt: string | null; now: Date;
  },
) {
  const { workspaceId, userId, actorLabel, list, sessionId, entryId, contactId, disposition, note, callbackAt, now } = args;
  const t = dispositionTransition(disposition, now, list.min_attempt_gap_minutes, callbackAt);
  await admin.from("dial_list_entries").update({
    state: t.state, next_eligible_at: t.nextEligibleAt, last_disposition: disposition, claimed_by_session_id: null, claimed_at: null,
    defer_reason: null, skip_reason: t.state === "done" || t.state === "suppressed" ? `disposition:${disposition}` : null, updated_at: now.toISOString(),
  }).eq("id", entryId);
  if (t.suppressReason) {
    const leads = await loadLeadContext(admin, workspaceId, [{ id: entryId, contact_id: contactId }]);
    try {
      const phone = normalizeCommandPhone(leads.get(entryId)?.rawPhone || "");
      await admin.from("suppression_list").upsert(
        { workspace_id: workspaceId, phone_e164: phone, reason: t.suppressReason, source: "dialer_disposition", created_by: userId },
        { onConflict: "workspace_id,phone_e164", ignoreDuplicates: true },
      );
    } catch {
      // An unparseable stored phone cannot be dialed again anyway; the entry is already terminal.
    }
  }
  const { data: attempt } = await admin.from("command_dial_attempts").select("id,provider_call_id")
    .eq("session_id", sessionId).eq("entry_id", entryId).is("disposition", null).order("attempted_at", { ascending: false }).limit(1).maybeSingle();
  if (attempt) {
    await admin.from("command_dial_attempts").update({ disposition, completed_at: now.toISOString() }).eq("id", attempt.id);
    await admin.from("call_logs").update({ disposition }).eq("provider", "twilio").eq("provider_call_id", String(attempt.provider_call_id));
  }
  await admin.from("dialer_session_lines_v2").update({ state: "completed", updated_at: now.toISOString() }).eq("session_id", sessionId).eq("entry_id", entryId);
  await admin.from("activity_events").insert({
    workspace_id: workspaceId, contact_id: contactId, kind: "call",
    body: `Live call — disposition: ${disposition.replace(/_/g, " ")}${note ? `. Note: ${note}` : ""}`,
    created_by: userId, created_by_label: actorLabel,
  });
  return t;
}
