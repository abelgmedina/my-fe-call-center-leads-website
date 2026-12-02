import { CommandIntakeValidationError, normalizeCommandPhone } from "./intake-normalize";

export type CsvRow = string[];
export type CsvMappingField =
  | "firstName"
  | "lastName"
  | "fullName"
  | "phone"
  | "email"
  | "state"
  | "zip"
  | "dob"
  | "age"
  | "source"
  | "leadDate"
  | "consentSource"
  | "consentTimestamp"
  | "consentText"
  | "consentUrl";
export type CsvMapping = Partial<Record<CsvMappingField, number>>;
export type CsvLead = {
  sourceRow: number;
  phoneE164: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  profile: Record<string, string | number>;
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
  state: ["state", "state_or_region"],
  zip: ["zip", "zip code", "zipcode", "postal code", "postal_code"],
  dob: ["dob", "date of birth", "birthdate"],
  age: ["age"],
  source: ["source", "lead source"],
  leadDate: ["lead date", "date", "created at", "timestamp"],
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
export function guessCsvMapping(headers: string[]): CsvMapping {
  const mapping: CsvMapping = {};
  (Object.keys(aliases) as CsvMappingField[]).forEach((k) => {
    const index = headers.findIndex((h) => aliases[k].includes(norm(h)));
    if (index >= 0) mapping[k] = index;
  });
  return mapping;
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
export function normalizeCsvLead(row: string[], sourceRow: number, mapping: CsvMapping): CsvLead {
  const full = splitFullName(at(row, mapping, "fullName"));
  const first = at(row, mapping, "firstName") || full.first;
  const last = at(row, mapping, "lastName") || full.last;
  const phoneE164 = normalizeCommandPhone(at(row, mapping, "phone"));
  if (!first && !last) throw new Error("MISSING_NAME");
  const email = at(row, mapping, "email").toLowerCase() || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("INVALID_EMAIL");
  const age = at(row, mapping, "age");
  const profile: Record<string, string | number> = {};
  const add = (k: string, v: string) => {
    if (v) profile[k] = v;
  };
  add("state_or_region", at(row, mapping, "state").toUpperCase());
  add("postal_code", at(row, mapping, "zip"));
  add("date_of_birth", at(row, mapping, "dob"));
  if (age) {
    const n = Number(age);
    if (!Number.isInteger(n) || n < 0 || n > 120) throw new Error("INVALID_AGE");
    profile.age = n;
  }
  add("source_label", at(row, mapping, "source"));
  add("source_timestamp", at(row, mapping, "leadDate"));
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
      const lead = normalizeCsvLead(r, i + 2, mapping);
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
