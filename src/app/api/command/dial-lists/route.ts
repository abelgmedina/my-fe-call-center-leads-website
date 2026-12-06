import { NextResponse } from "next/server";
import { CommandAuthError, requireCommandIdentity, requireCommandImportIdentity } from "@/lib/command-crm/auth";
import { getCommandAdminClient } from "@/lib/command-crm/supabase";
import { agentOwnedContactIds, dialListProfiles } from "@/lib/command-crm/agent-import-policy";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };
const uuid = (v: unknown) =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : null;
class DialListError extends Error {}
function failure(error: unknown) {
  const status =
    error instanceof CommandAuthError
      ? error.code === "UNAUTHENTICATED"
        ? 401
        : error.code === "FORBIDDEN"
          ? 403
          : 503
      : 400;
  if (error instanceof DialListError) return NextResponse.json({ ok: false, error: error.message }, { status: 400, headers });
  return NextResponse.json({ ok: false, error: "Dial lists are unavailable." }, { status, headers });
}
export async function GET() {
  try {
    const identity = await requireCommandIdentity();
    const admin = getCommandAdminClient();
    if (!admin) throw new CommandAuthError("CONFIGURATION");
    let query = admin
      .from("dial_lists")
      .select("id,name,mode,status,created_at")
      .eq("workspace_id", identity.workspaceId)
      .order("created_at", { ascending: false });
    if (identity.role !== "owner") {
      if (!identity.profileId) return NextResponse.json({ ok: true, lists: [] }, { headers });
      const { data: assigned, error } = await admin
        .from("dial_list_agents")
        .select("dial_list_id")
        .eq("agent_profile_id", identity.profileId);
      if (error) throw new Error("LIST_READ_FAILED");
      const ids = (assigned || []).map((x: { dial_list_id: string }) => x.dial_list_id);
      if (!ids.length) return NextResponse.json({ ok: true, lists: [] }, { headers });
      query = query.in("id", ids);
    }
    const { data, error } = await query;
    if (error) throw new Error("LIST_READ_FAILED");
    return NextResponse.json({ ok: true, lists: data || [] }, { headers });
  } catch (error) {
    return failure(error);
  }
}
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const name = typeof body?.name === "string" ? body.name.trim().slice(0, 160) : "";
    const mode = body?.mode;
    if (!name || !["manual", "power3", "ai"].includes(String(mode))) throw new Error("INVALID_LIST");
    const identity = requireCommandImportIdentity(await requireCommandIdentity());
    const batch = uuid(body?.importBatchId);
    const contacts = Array.isArray(body?.contactIds)
      ? body!.contactIds
          .map(uuid)
          .filter((v): v is string => Boolean(v))
          .slice(0, 10000)
      : [];
    if (!batch && !contacts.length) throw new Error("LIST_SOURCE_REQUIRED");
    const admin = getCommandAdminClient();
    if (!admin) throw new CommandAuthError("CONFIGURATION");
    // An agent-created list is always assigned only to that agent. Owner list
    // assignment remains explicit and may target the owner pool (no profiles).
    const requestedProfiles = Array.isArray(body?.agentProfileIds)
      ? [...new Set(body!.agentProfileIds.map(uuid).filter((v): v is string => Boolean(v)))].slice(0, 100)
      : [];
    const profiles = dialListProfiles(identity.role, identity.profileId, requestedProfiles);
    if (profiles.length) {
      const { data: valid, error } = await admin
        .from("agent_profiles")
        .select("id")
        .eq("agency_id", identity.agencyId)
        .in("id", profiles);
      if (error) throw new Error("PROFILE_READ_FAILED");
      if ((valid || []).length !== profiles.length) throw new DialListError("One or more agents are not in this agency.");
    }
    let contactIds: string[] = [];
    if (batch) {
      // Agents may create lists only from their own import batches. A guessed
      // batch UUID must never disclose or queue another member's leads.
      if (identity.role !== "owner") {
        const { data: ownedBatch, error: batchError } = await admin
          .from("command_import_batches")
          .select("id")
          .eq("id", batch)
          .eq("workspace_id", identity.workspaceId)
          .eq("created_by", identity.userId)
          .maybeSingle();
        if (batchError) throw new Error("BATCH_READ_FAILED");
        if (!ownedBatch) throw new DialListError("That import batch is not available.");
      }
      // New leads plus only the importing agent's own existing matches.
      const { data, error } = await admin
        .from("command_import_leads")
        .select("contact_id,phone_e164,outcome")
        .eq("import_batch_id", batch)
        .eq("workspace_id", identity.workspaceId)
        .in("outcome", ["inserted", "skipped", "duplicate_existing"])
        .order("source_row", { ascending: true });
      if (error) throw new Error("IMPORT_READ_FAILED");
      const rows = (data || []) as Array<{ contact_id: string | null; phone_e164: string | null; outcome: string }>;
      const unmatchedPhones = [...new Set(rows.filter((x) => !x.contact_id && x.phone_e164).map((x) => String(x.phone_e164)))];
      const byPhone = new Map<string, string>();
      for (let i = 0; i < unmatchedPhones.length; i += 500) {
        const { data: found, error: phoneError } = await admin
          .from("contacts")
          .select("id,phone")
          .eq("workspace_id", identity.workspaceId)
          .in("phone", unmatchedPhones.slice(i, i + 500));
        if (phoneError) throw new Error("CONTACT_READ_FAILED");
        for (const c of (found || []) as Array<{ id: string; phone: string }>) if (!byPhone.has(c.phone)) byPhone.set(c.phone, c.id);
      }
      contactIds = [...new Set(
        rows
          .map((x) => x.contact_id || (x.phone_e164 ? byPhone.get(x.phone_e164) || null : null))
          .filter((v): v is string => Boolean(v)),
      )];
    } else {
      for (let i = 0; i < contacts.length; i += 500) {
        const { data, error } = await admin
          .from("contacts")
          .select("id")
          .eq("workspace_id", identity.workspaceId)
          .in("id", contacts.slice(i, i + 500));
        if (error) throw new Error("CONTACT_READ_FAILED");
        contactIds.push(...(data || []).map((x: { id: string }) => x.id));
      }
    }
    if (identity.role !== "owner") {
      const allowed = new Set<string>();
      for (let i = 0; i < contactIds.length; i += 500) {
        const { data, error } = await admin
          .from("command_lead_assignments")
          .select("contact_id")
          .eq("workspace_id", identity.workspaceId)
          .eq("agent_profile_id", identity.profileId!)
          .in("contact_id", contactIds.slice(i, i + 500));
        if (error) throw new Error("ASSIGNMENT_READ_FAILED");
        for (const row of (data || []) as Array<{ contact_id: string }>) allowed.add(row.contact_id);
      }
      contactIds = agentOwnedContactIds(contactIds, allowed);
    }
    if (!contactIds.length) throw new DialListError("No leads were found for this dial list.");
    const { data: list, error: listError } = await admin
      .from("dial_lists")
      .insert({
        agency_id: identity.agencyId,
        workspace_id: identity.workspaceId,
        name,
        mode,
        status: "active",
        created_by: identity.userId,
        source_import_batch_id: batch,
      })
      .select("id,name,mode,status")
      .single();
    if (listError || !list) throw new Error("LIST_CREATE_FAILED");
    for (let i = 0; i < contactIds.length; i += 250) {
      const rows = contactIds
        .slice(i, i + 250)
        .map((contact_id) => ({ dial_list_id: list.id, workspace_id: identity.workspaceId, contact_id }));
      const { error } = await admin
        .from("dial_list_entries")
        .upsert(rows, { onConflict: "dial_list_id,contact_id", ignoreDuplicates: true });
      if (error) throw new Error("ENTRY_CREATE_FAILED");
    }
    if (profiles.length) {
      const { error } = await admin
        .from("dial_list_agents")
        .insert(
          profiles.map((agent_profile_id) => ({
            dial_list_id: list.id,
            agency_id: identity.agencyId,
            agent_profile_id,
          })),
        );
      if (error) throw new Error("ASSIGNMENT_CREATE_FAILED");
    }
    return NextResponse.json({ ok: true, list, entryCount: contactIds.length }, { headers });
  } catch (error) {
    return failure(error);
  }
}
