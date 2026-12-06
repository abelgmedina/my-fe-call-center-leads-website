import { CommandIntakeValidationError, normalizeCommandPhone } from "./intake-normalize";

export type CsvRow = string[];
export type CsvMappingField =
  | "firstName"
  | "lastName"
  | "fullName"
  | "phone"
  | "email"
  | "address"
  | "city"
  | "state"
  | "zip"
  | "dob"
  | "age"
  | "beneficiary"
  | "beneficiaryRelationship"
  | "coverage"
  | "coverageNotes"
  | "source"
  | "sourceTab"
  | "leadDate"
  | "consentSource"
  | "consentTimestamp"
  | "consentText"
  | "consentUrl";
export type CsvMapping = Partial<Record<CsvMappingField, number>>;
/** Lead profile stored on the assignment. `form_answers` keeps every unmapped column (e.g. Instant Form questions). */
export type CsvLeadProfile = Record<string, string | number | Record<string, string>>;
export const FORM_ANSWER_LIMIT = 40;
export type CsvLead = {
  sourceRow: number;
  phoneE164: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  profile: CsvLeadProfile;
  consentSource: string | null;
  consentTimestamp: string | null;
  consentText: string | null;
  consentUrl: string | null;
};
export type CsvPreviewRow = {
  sourceRow: number;
  outcome: "new" | "duplicate_existing" | "duplicate_file" | "invalid";
  error?: string;
  lead?: CsvLead;
};

export function parseCsv(input: string): CsvRow[] {
  const text = input.replace(/^\uFEFF/, "");
  const rows: CsvRow[] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
      continue;
    }
    if (c === '"') {
      quoted = true;
      continue;
    }
    if (c === ",") {
      row.push(field);
      field = "";
      continue;
    }
    if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      continue;
    }
    if (c === "\r") {
      if (text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      continue;
    }
    field += c;
  }
  if (quoted) throw new Error("CSV_UNCLOSED_QUOTE");
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => v.trim()));
}
const aliases: Record<CsvMappingField, string[]> = {
  firstName: ["first name", "firstname", "first_name"],
  lastName: ["last name", "lastname", "last_name", "surname"],
  fullName: ["full name", "name", "full_name"],
  phone: ["phone", "phone number", "phone_number", "mobile", "cell"],
  email: ["email", "email address", "email_address"],
  address: ["address", "street address", "street", "mailing address"],
  city: ["city", "town"],
  state: ["state", "state or region", "state_or_region"],
  zip: ["zip", "zip code", "zipcode", "postal code", "postal_code"],
  dob: ["dob", "date of birth", "birthdate", "birth date", "birthday"],
  age: ["age"],
  beneficiary: ["beneficiary", "beneficiary name"],
  beneficiaryRelationship: ["beneficiary relationship", "relationship"],
  coverage: ["coverage", "coverage amount", "requested coverage", "benefit amount", "face amount"],
  coverageNotes: ["coverage notes", "notes"],
  source: ["source", "lead source"],
  sourceTab: ["source tab", "tab", "sheet tab", "sheet"],
  leadDate: ["lead date", "date", "created at", "created time", "timestamp", "submitted at"],
  consentSource: ["consent source", "consent_source"],
  consentTimestamp: ["consent timestamp", "consent_timestamp", "consent date"],
  consentText: ["consent text", "consent_text"],
  consentUrl: ["consent url", "consent_url"],
};
const norm = (v: string) =>
  v
    .trim()
    .toLowerCase()
    .replace(/[._-]+/g, " ")
    .replace(/\s+/g, " ");
/**
 * Keyword fallbacks for long Instant Form questions such as
 * "what_is_your_date_of_birth?" or "how_much_coverage_are_you_looking_for?".
 * Only used for fields an exact alias did not map, and never reuses a column.
 */
const keywords: Array<[CsvMappingField, RegExp]> = [
  ["phone", /\bphone\b|\bmobile\b|\bcell\b/],
  ["email", /\bemail\b/],
  ["dob", /\bbirth|\bdob\b/],
  ["beneficiaryRelationship", /beneficiar\w*.*relationship|relationship.*beneficiar/],
  ["beneficiary", /beneficiar/],
  ["coverage", /coverage|benefit amount|face amount|how much (insurance|life)/],
  ["zip", /\bzip\b|postal/],
  ["city", /\bcity\b/],
  ["state", /\bstate\b/],
  ["leadDate", /\bcreated\b|submitted|lead date/],
  ["fullName", /full name/],
];
export function guessCsvMapping(headers: string[]): CsvMapping {
  const mapping: CsvMapping = {};
  const used = new Set<number>();
  (Object.keys(aliases) as CsvMappingField[]).forEach((k) => {
    const index = headers.findIndex((h, i) => !used.has(i) && aliases[k].includes(norm(h)));
    if (index >= 0) {
      mapping[k] = index;
      used.add(index);
    }
  });
  for (const [field, pattern] of keywords) {
    if (mapping[field] !== undefined) continue;
    if (field === "fullName" && (mapping.firstName !== undefined || mapping.lastName !== undefined)) continue;
    const index = headers.findIndex((h, i) => !used.has(i) && pattern.test(norm(h).replace(/[?:]/g, "")));
    if (index >= 0) {
      mapping[field] = index;
      used.add(index);
    }
  }
  return mapping;
}

/** Whole years between a YYYY-MM-DD / M/D/YYYY birth date and `now`; null when unparseable. */
export function ageFromDob(value: string, now = new Date()): number | null {
  const iso = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const us = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const y = iso ? Number(iso[1]) : us ? Number(us[3]) : NaN;
  const m = iso ? Number(iso[2]) : us ? Number(us[1]) : NaN;
  const d = iso ? Number(iso[3]) : us ? Number(us[2]) : NaN;
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d) || m < 1 || m > 12 || d < 1 || d > 31) return null;
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) age -= 1;
  return age >= 0 && age <= 120 ? age : null;
}
const at = (row: string[], mapping: CsvMapping, key: CsvMappingField) => {
  const i = mapping[key];
  return i === undefined ? "" : String(row[i] || "").trim();
};
function date(v: string) {
  if (!v) return null;
  const parsed = new Date(v);
  if (Number.isNaN(parsed.valueOf())) throw new Error("INVALID_DATE");
  return parsed.toISOString();
}
const NAME_SUFFIX = /^(jr|sr|ii|iii|iv|v|md|phd|esq)\.?$/i;
/**
 * Splits a single "name" column. Handles "First Last", "First Middle Last",
 * "Last, First", "Last, First Middle", "Last, First, Jr." and "First Last, Jr.".
 */
export function splitFullName(value: string): { first: string | null; last: string | null } {
  const clean = value.trim().replace(/\s+/g, " ");
  if (!clean) return { first: null, last: null };
  const segments = clean.split(",").map((s) => s.trim()).filter(Boolean);
  if (segments.length >= 2 && !NAME_SUFFIX.test(segments[1])) {
    const suffix = segments.slice(2).join(" ");
    return { first: segments[1] || null, last: [segments[0], suffix].filter(Boolean).join(" ") || null };
  }
  const words = segments[0].split(" ");
  const suffix = segments.slice(1).join(" ");
  return { first: words[0] || null, last: [words.slice(1).join(" "), suffix].filter(Boolean).join(" ") || null };
}
export function normalizeCsvLead(row: string[], sourceRow: number, mapping: CsvMapping, headers: string[] = []): CsvLead {
  const full = splitFullName(at(row, mapping, "fullName"));
  const first = at(row, mapping, "firstName") || full.first;
  const last = at(row, mapping, "lastName") || full.last;
  const phoneE164 = normalizeCommandPhone(at(row, mapping, "phone"));
  if (!first && !last) throw new Error("MISSING_NAME");
  const email = at(row, mapping, "email").toLowerCase() || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("INVALID_EMAIL");
  const age = at(row, mapping, "age");
  const profile: CsvLeadProfile = {};
  const add = (k: string, v: string, max = 240) => {
    if (v) profile[k] = v.slice(0, max);
  };
  add("address", at(row, mapping, "address"), 240);
  add("city", at(row, mapping, "city"), 120);
  add("state_or_region", at(row, mapping, "state").toUpperCase(), 64);
  add("postal_code", at(row, mapping, "zip"), 24);
  add("date_of_birth", at(row, mapping, "dob"), 64);
  if (age) {
    const n = Number(age);
    if (!Number.isInteger(n) || n < 0 || n > 120) throw new Error("INVALID_AGE");
    profile.age = n;
  } else if (typeof profile.date_of_birth === "string") {
    const derived = ageFromDob(profile.date_of_birth);
    if (derived !== null) profile.age = derived;
  }
  add("beneficiary_name", at(row, mapping, "beneficiary"), 180);
  add("beneficiary_relationship", at(row, mapping, "beneficiaryRelationship"), 120);
  add("requested_coverage", at(row, mapping, "coverage"), 120);
  add("coverage_notes", at(row, mapping, "coverageNotes"), 500);
  add("source_label", at(row, mapping, "source"), 120);
  add("source_tab", at(row, mapping, "sourceTab"), 120);
  add("source_timestamp", at(row, mapping, "leadDate"), 80);
  // Keep every other non-empty column as a form answer so the screen pop can show it.
  if (headers.length) {
    const mapped = new Set(Object.values(mapping));
    const answers: Record<string, string> = {};
    let count = 0;
    headers.forEach((header, index) => {
      if (count >= FORM_ANSWER_LIMIT || mapped.has(index)) return;
      const label = header.trim().slice(0, 120);
      const value = String(row[index] || "").trim();
      if (!label || !value) return;
      answers[label] = value.slice(0, 500);
      count += 1;
    });
    if (count) profile.form_answers = answers;
  }
  const source = at(row, mapping, "consentSource") || null;
  const timestamp = date(at(row, mapping, "consentTimestamp"));
  const text = at(row, mapping, "consentText") || null;
  const url = at(row, mapping, "consentUrl") || null;
  if (url && !/^https?:\/\//.test(url)) throw new Error("INVALID_CONSENT_URL");
  return {
    sourceRow,
    phoneE164,
    firstName: first,
    lastName: last,
    email,
    profile,
    consentSource: source,
    consentTimestamp: timestamp,
    consentText: text,
    consentUrl: url,
  };
}
export function previewCsv(
  rows: CsvRow[],
  mapping: CsvMapping,
  existingPhones: ReadonlySet<string> = new Set(),
): CsvPreviewRow[] {
  if (rows.length < 2) return [];
  const seen = new Set<string>();
  return rows.slice(1, 10001).map((r, i) => {
    try {
      const lead = normalizeCsvLead(r, i + 2, mapping, rows[0]);
      const outcome = seen.has(lead.phoneE164)
        ? "duplicate_file"
        : existingPhones.has(lead.phoneE164)
          ? "duplicate_existing"
          : "new";
      seen.add(lead.phoneE164);
      return { sourceRow: i + 2, outcome, lead };
    } catch (error) {
      return {
        sourceRow: i + 2,
        outcome: "invalid",
        error:
          error instanceof CommandIntakeValidationError
            ? error.code
            : error instanceof Error
              ? error.message
              : "INVALID_ROW",
      };
    }
  });
}
