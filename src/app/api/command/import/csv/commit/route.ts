import { NextResponse } from "next/server";
import { CommandAuthError, requireCommandIdentity, requireCommandImportIdentity } from "@/lib/command-crm/auth";
import { getCommandAdminClient } from "@/lib/command-crm/supabase";
import { normalizeCommandPhone } from "@/lib/command-crm/intake-normalize";
import { CsvMapping, guessCsvMapping, parseCsv, previewCsv } from "@/lib/command-crm/csv-import";
import { importAssignee } from "@/lib/command-crm/agent-import-policy";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
type Input = { csv?: unknown; mapping?: unknown; filename?: unknown; assignProfileId?: unknown };
const uuid = (v: unknown) =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : null;
function validMapping(value: unknown): CsvMapping | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out: CsvMapping = {};
  for (const [key, index] of Object.entries(value as Record<string, unknown>)) {
    if (typeof index === "number" && Number.isInteger(index) && index >= 0 && index < 200)
      out[key as keyof CsvMapping] = index;
  }
  return out;
}
export async function prepare(body: Input) {
  if (typeof body.csv !== "string" || body.csv.length > 5 * 1024 * 1024) throw new Error("INVALID_CSV_SIZE");
  const rows = parseCsv(body.csv);
  if (rows.length < 2 || rows.length > 10001) throw new Error("INVALID_CSV_ROWS");
  const mapping = validMapping(body.mapping) || guessCsvMapping(rows[0]);
  if (mapping.phone === undefined) throw new Error("PHONE_MAPPING_REQUIRED");
  const identity = requireCommandImportIdentity(await requireCommandIdentity());
  const admin = getCommandAdminClient();
  if (!admin) throw new CommandAuthError("CONFIGURATION");
  const phones = new Set<string>();
  const contactByPhone = new Map<string, string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from("contacts")
      .select("id,phone")
      .eq("workspace_id", identity.workspaceId)
      .order("id", { ascending: true })
      .range(from, from + 999);
    if (error) throw new Error("CONTACT_READ_FAILED");
    for (const x of (data || []) as Array<{ id: string; phone: string | null }>) {
      if (typeof x.phone !== "string" || !x.phone.trim()) continue;
      let key = x.phone;
      try {
        key = normalizeCommandPhone(x.phone);
      } catch {}
      phones.add(key);
      if (!contactByPhone.has(key)) contactByPhone.set(key, x.id);
    }
    if (!data || data.length < 1000) break;
  }
  const rowsPreview = previewCsv(rows, mapping, phones);
  const counts = { new: 0, duplicate_existing: 0, duplicate_file: 0, invalid: 0 };
  for (const row of rowsPreview) counts[row.outcome]++;
  return { identity, mapping, rowsPreview, counts, contactByPhone };
}
export function failure(error: unknown) {
  const status =
    error instanceof CommandAuthError
      ? error.code === "UNAUTHENTICATED"
        ? 401
        : error.code === "FORBIDDEN"
          ? 403
          : 503
      : 400;
  return NextResponse.json({ ok: false, error: "CSV import could not be processed." }, { status, headers });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as Input | null;
    if (!body || typeof body.filename !== "string" || !body.filename.trim()) throw new Error("INVALID_BODY");
    const result = await prepare(body);
    const admin = getCommandAdminClient();
    if (!admin) throw new CommandAuthError("CONFIGURATION");
    // An agent can never submit into the owner pool or another agent's queue.
    // Ignore the browser value rather than trusting it; only owners may choose.
    let assignProfileId: string | null = importAssignee(result.identity.role, result.identity.profileId, null);
    if (result.identity.role === "owner" && body.assignProfileId !== undefined && body.assignProfileId !== null && body.assignProfileId !== "") {
      assignProfileId = uuid(body.assignProfileId);
      if (!assignProfileId) throw new Error("INVALID_ASSIGNEE");
      const { data: profile, error: profileError } = await admin
        .from("agent_profiles")
        .select("id")
        .eq("id", assignProfileId)
        .eq("agency_id", result.identity.agencyId)
        .maybeSingle();
      if (profileError || !profile) throw new Error("INVALID_ASSIGNEE");
    }
    // Dedupe must not expose or feed another agent's lead into this import.
    // Existing matches are returned generically as "already in the CRM" but
    // only the importing agent's own assigned contacts may be staged.
    const visibleExisting = new Set<string>();
    if (result.identity.role !== "owner" && result.identity.profileId) {
      const existingIds = [...result.contactByPhone.values()];
      for (let i = 0; i < existingIds.length; i += 500) {
        const { data, error } = await admin
          .from("command_lead_assignments")
          .select("contact_id")
          .eq("workspace_id", result.identity.workspaceId)
          .eq("agent_profile_id", result.identity.profileId)
          .in("contact_id", existingIds.slice(i, i + 500));
        if (error) throw new Error("ASSIGNMENT_READ_FAILED");
        for (const row of (data || []) as Array<{ contact_id: string }>) visibleExisting.add(row.contact_id);
      }
    }
    const batchId = crypto.randomUUID(),
      key = crypto.randomUUID();
    const { error: batchError } = await admin
      .from("command_import_batches")
      .insert({
        id: batchId,
        agency_id: result.identity.agencyId,
        workspace_id: result.identity.workspaceId,
        created_by: result.identity.userId,
        filename: body.filename.trim().slice(0, 255),
        mapping: result.mapping,
        total_rows: result.rowsPreview.length,
        new_count: result.counts.new,
        duplicate_existing_count: result.counts.duplicate_existing,
        duplicate_file_count: result.counts.duplicate_file,
        invalid_count: result.counts.invalid,
        idempotency_key: key,
        requested_assignment_profile_id: assignProfileId,
      });
    if (batchError) throw new Error("BATCH_CREATE_FAILED");
    // Existing leads are staged too (outcome duplicate_existing, linked to the
    // matching contact) so a dial list built from this import includes them.
    // The commit function only inserts outcome = 'new'; existing contacts are never overwritten.
    const staged = result.rowsPreview
      .filter((row) => {
        if (!row.lead || (row.outcome !== "new" && row.outcome !== "duplicate_existing")) return false;
        if (row.outcome !== "duplicate_existing" || result.identity.role === "owner") return true;
        const existingId = result.contactByPhone.get(row.lead.phoneE164);
        return Boolean(existingId && visibleExisting.has(existingId));
      })
      .map((row) => ({
        import_batch_id: batchId,
        workspace_id: result.identity.workspaceId,
        source_row: row.sourceRow,
        phone_e164: row.lead!.phoneE164,
        first_name: row.lead!.firstName,
        last_name: row.lead!.lastName,
        email: row.lead!.email,
        profile: row.lead!.profile,
        consent_source: row.lead!.consentSource,
        consent_timestamp: row.lead!.consentTimestamp,
        consent_text: row.lead!.consentText,
        consent_url: row.lead!.consentUrl,
        outcome: row.outcome,
        ...(row.outcome === "duplicate_existing" && result.contactByPhone.get(row.lead!.phoneE164)
          ? { contact_id: result.contactByPhone.get(row.lead!.phoneE164) }
          : {}),
      }));
    for (let i = 0; i < staged.length; i += 250) {
      const { error } = await admin.from("command_import_leads").insert(staged.slice(i, i + 250));
      if (error) throw new Error("LEAD_STAGE_FAILED");
    }
    const { data, error } = await admin.rpc("command_commit_csv_import", { p_batch: batchId });
    if (error) throw new Error("BATCH_COMMIT_FAILED");
    return NextResponse.json({ ok: true, batchId, assignedProfileId: assignProfileId, result: data, counts: result.counts }, { headers });
  } catch (error) {
    return failure(error);
  }
}
