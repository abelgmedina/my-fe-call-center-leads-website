import type { getCommandAdminClient } from "../supabase";
import type { GuardResult } from "../dialer-guard";

export type AdminClient = NonNullable<ReturnType<typeof getCommandAdminClient>>;
type Row = Record<string, unknown>;

export type LeadCard = {
  entryId: string;
  contactId: string;
  name: string;
  firstName: string | null;
  phone: string;
  email: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  age: number | null;
  dob: string | null;
  beneficiary: string | null;
  beneficiaryRelationship: string | null;
  coverage: string | null;
  coverageNotes: string | null;
  leadDate: string | null;
  source: string | null;
  sourceTab: string | null;
  /** Unmapped Instant Form / sheet columns, in their original order. */
  formAnswers: Array<{ question: string; answer: string }>;
  consent: { source: string; capturedAt: string; written: boolean } | null;
  attempts: number;
  lastDisposition: string | null;
  /** Most recent notes and call outcomes on this lead (newest first). Filled for the connected lead only. */
  history?: Array<{ at: string; kind: string; body: string; by: string | null }>;
};

const FORM_ANSWERS_SHOWN = 40;

/** Pure: builds the screen-pop card from the contact row, lead profile, and consent. */
export function buildLeadCard(
  entry: { id: string; contact_id: string; attempts?: number; last_disposition?: string | null },
  contact: Row,
  profile: Row,
  consent: { source: string; timestamp: string; text: string | null; url: string | null } | null,
): LeadCard {
  const age = Number(profile.age);
  const firstName = text(contact.first_name);
  const name = [firstName, text(contact.last_name)].filter(Boolean).join(" ") || "Unnamed lead";
  const answers = profile.form_answers && typeof profile.form_answers === "object" && !Array.isArray(profile.form_answers)
    ? Object.entries(profile.form_answers as Row)
        .map(([question, answer]) => ({ question: question.replace(/_/g, " ").trim(), answer: typeof answer === "string" || typeof answer === "number" ? String(answer).trim() : "" }))
        .filter((x) => x.question && x.answer)
        .slice(0, FORM_ANSWERS_SHOWN)
    : [];
  return {
    entryId: entry.id,
    contactId: entry.contact_id,
    name,
    firstName,
    phone: String(contact.phone || ""),
    email: text(contact.email),
    city: text(profile.city),
    state: text(profile.state_or_region),
    zip: text(profile.postal_code),
    age: Number.isFinite(age) && age > 0 ? age : null,
    dob: text(profile.date_of_birth),
    beneficiary: text(profile.beneficiary_name),
    beneficiaryRelationship: text(profile.beneficiary_relationship),
    coverage: text(profile.requested_coverage),
    coverageNotes: text(profile.coverage_notes),
    leadDate: text(profile.source_timestamp),
    source: text(profile.source_label),
    sourceTab: text(profile.source_tab),
    formAnswers: answers,
    consent: consent ? { source: consent.source, capturedAt: consent.timestamp, written: Boolean(consent.text || consent.url) } : null,
    attempts: Number(entry.attempts || 0),
    lastDisposition: entry.last_disposition || null,
  };
}

/** Last notes / call outcomes for one lead, newest first. */
export async function loadLeadHistory(admin: AdminClient, workspaceId: string, contactId: string, limit = 6) {
  const { data, error } = await admin
    .from("activity_events")
    .select("kind,body,created_at,created_by_label")
    .eq("workspace_id", workspaceId)
    .eq("contact_id", contactId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return [];
  return ((data || []) as Row[]).map((r) => ({ at: String(r.created_at || ""), kind: String(r.kind || "note"), body: String(r.body || "").slice(0, 500), by: text(r.created_by_label) }));
}

export type SessionStats = {
  dialed: number;
  answered: number;
  connects: number;
  abandoned: number;
  abandonRate: number | null;
  voicemail: number;
  noAnswer: number;
  busy: number;
};

export type ListCounts = {
  total: number;
  ready: number;
  deferred: number;
  dialing: number;
  done: number;
  suppressed: number;
  skipped: number;
  deferredByReason: Record<string, number>;
  skippedByReason: Record<string, number>;
};

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

export function sessionStats(attempts: Array<{ outcome: string }>): SessionStats {
  const count = (outcome: string) => attempts.filter((a) => a.outcome === outcome).length;
  const connects = count("bridged");
  const abandoned = count("abandoned");
  const answered = connects + abandoned;
  const dialed = attempts.filter((a) => !["queued", "skipped"].includes(a.outcome)).length;
  return {
    dialed, answered, connects, abandoned,
    abandonRate: answered ? abandoned / answered : null,
    voicemail: count("voicemail"), noAnswer: count("no_answer") + count("dropped"), busy: count("busy"),
  };
}

export function listCounts(entries: Array<Row>, clock: Date): ListCounts {
  const out: ListCounts = { total: entries.length, ready: 0, deferred: 0, dialing: 0, done: 0, suppressed: 0, skipped: 0, deferredByReason: {}, skippedByReason: {} };
  for (const e of entries) {
    const state = String(e.state || "");
    if (state === "queued") {
      const next = text(e.next_eligible_at);
      if (next && new Date(next).valueOf() > clock.valueOf()) {
        out.deferred++;
        const reason = text(e.defer_reason) || "retry_gap";
        out.deferredByReason[reason] = (out.deferredByReason[reason] || 0) + 1;
      } else out.ready++;
    } else if (state === "dialing") out.dialing++;
    else if (state === "done") out.done++;
    else if (state === "suppressed") out.suppressed++;
    else if (state === "skipped") {
      out.skipped++;
      const reason = text(e.skip_reason) || "unknown";
      out.skippedByReason[reason] = (out.skippedByReason[reason] || 0) + 1;
    }
  }
  return out;
}

export async function loadLeadContext(admin: AdminClient, workspaceId: string, entries: Array<{ id: string; contact_id: string; attempts?: number; last_disposition?: string | null }>) {
  const ids = [...new Set(entries.map((e) => e.contact_id))];
  if (!ids.length) return new Map<string, { card: LeadCard; profile: Row; consent: { source: string; timestamp: string; text: string | null; url: string | null } | null; rawPhone: string }>();
  const [contacts, assignments, consents] = await Promise.all([
    admin.from("contacts").select("id,first_name,last_name,phone,email").eq("workspace_id", workspaceId).in("id", ids),
    admin.from("command_lead_assignments").select("contact_id,lead_profile").eq("workspace_id", workspaceId).in("contact_id", ids),
    admin.from("command_consent_evidence").select("contact_id,source,captured_at,consent_text,consent_url").eq("workspace_id", workspaceId).in("contact_id", ids).order("captured_at", { ascending: false }),
  ]);
  if (contacts.error || assignments.error || consents.error) throw new Error("LEAD_READ_FAILED");
  const contactById = new Map((contacts.data || []).map((c: Row) => [String(c.id), c]));
  const profileById = new Map((assignments.data || []).map((a: Row) => [String(a.contact_id), (a.lead_profile as Row) || {}]));
  const consentById = new Map<string, Row>();
  for (const c of (consents.data || []) as Row[]) if (!consentById.has(String(c.contact_id))) consentById.set(String(c.contact_id), c);
  const out = new Map<string, { card: LeadCard; profile: Row; consent: { source: string; timestamp: string; text: string | null; url: string | null } | null; rawPhone: string }>();
  for (const entry of entries) {
    const contact = contactById.get(entry.contact_id) || {};
    const profile = profileById.get(entry.contact_id) || {};
    const consentRow = consentById.get(entry.contact_id);
    const consent = consentRow
      ? { source: String(consentRow.source), timestamp: String(consentRow.captured_at), text: text(consentRow.consent_text), url: text(consentRow.consent_url) }
      : null;
    out.set(entry.id, {
      profile,
      consent,
      rawPhone: String(contact.phone || ""),
      card: buildLeadCard(entry, contact, profile, consent),
    });
  }
  return out;
}

export function decisionSummary(decision: Exclude<GuardResult, { dialable: true }>) {
  return decision.action === "defer"
    ? { action: decision.action, reason: decision.reason, until: decision.deferUntil }
    : { action: decision.action, reason: decision.reason };
}
