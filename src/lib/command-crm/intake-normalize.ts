export type CommandIntakeSource = 'meta' | 'sheets';

export type NormalizedCommandLead = {
  source: CommandIntakeSource;
  externalEventId: string;
  phoneE164: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  sourceAdSet: string | null;
  sourceCampaign: string | null;
  sourceCreatedAt: string | null;
  leadProfile: Record<string, string | number>;
};

export class CommandIntakeValidationError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = 'CommandIntakeValidationError';
  }
}

type UnknownRecord = Record<string, unknown>;

const ALIASES = {
  externalEventId: ['external_event_id', 'leadgen_id', 'lead_id', 'lead id', 'event_id', 'event id'],
  fullName: ['full_name', 'full name', 'name'],
  firstName: ['first_name', 'first name', 'firstname'],
  lastName: ['last_name', 'last name', 'lastname', 'surname'],
  phone: ['phone', 'phone_number', 'phone number', 'phone_primary', 'mobile', 'cell', 'cell_phone'],
  email: ['email', 'email_address', 'email address'],
  addressLine1: ['address_line1', 'address', 'street_address', 'street address', 'address1'],
  addressLine2: ['address_line2', 'address2', 'unit', 'apt'],
  city: ['city'],
  state: ['state', 'state_or_region', 'address_state'],
  postalCode: ['postal_code', 'zip', 'zip_code', 'zipcode'],
  dob: ['date_of_birth', 'dob', 'birthdate', 'birth date'],
  age: ['age'],
  beneficiaryName: ['beneficiary', 'beneficiary_name', 'beneficiary name'],
  beneficiaryRelationship: ['beneficiary_relationship', 'beneficiary relationship'],
  requestedCoverage: ['requested_coverage', 'coverage', 'coverage_amount', 'coverage amount', 'benefit_amount'],
  coverageNotes: ['coverage_notes', 'coverage notes'],
  source: ['source', 'lead_source', 'lead source'],
  adSet: ['ad_set', 'adset', 'ad_set_name', 'adset_name', 'ad set'],
  campaign: ['campaign', 'campaign_name', 'campaign name'],
  timestamp: ['timestamp', 'created_at', 'created time', 'date', 'lead_created_at'],
  preferredContact: ['preferred_contact', 'preferred contact'],
  timezone: ['timezone', 'time_zone', 'time zone'],
  score: ['lead_score', 'score'],
} as const;

function key(value: string) {
  return value.trim().toLowerCase().replace(/[\s._-]+/g, '_');
}

function isRecord(value: unknown): value is UnknownRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function scalar(value: unknown) {
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim();
  if (Array.isArray(value)) return scalar(value[0]);
  return '';
}

function safeText(value: unknown, max: number, field: string) {
  const cleaned = scalar(value);
  if (!cleaned) return null;
  if (cleaned.length > max) throw new CommandIntakeValidationError(`INVALID_${field}`);
  return cleaned;
}

function fieldMap(payload: unknown) {
  if (!isRecord(payload)) throw new CommandIntakeValidationError('INVALID_PAYLOAD');
  const map = new Map<string, unknown>();
  const merge = (record: UnknownRecord) => {
    for (const [name, value] of Object.entries(record)) {
      if (name === 'field_data' || name === 'data') continue;
      if (scalar(value)) map.set(key(name), value);
    }
  };
  merge(payload);
  if (isRecord(payload.data)) merge(payload.data);
  const fieldData = Array.isArray(payload.field_data)
    ? payload.field_data
    : isRecord(payload.data) && Array.isArray(payload.data.field_data)
      ? payload.data.field_data
      : [];
  for (const item of fieldData) {
    if (!isRecord(item)) continue;
    const name = scalar(item.name);
    if (!name) continue;
    const value = item.values ?? item.value;
    if (scalar(value)) map.set(key(name), value);
  }
  return map;
}

function read(map: Map<string, unknown>, aliases: readonly string[]) {
  for (const alias of aliases) {
    const value = map.get(key(alias));
    if (value !== undefined && scalar(value)) return value;
  }
  return undefined;
}

export function normalizeCommandPhone(value: unknown) {
  const raw = safeText(value, 48, 'PHONE');
  if (!raw) throw new CommandIntakeValidationError('MISSING_PHONE');
  if (/[a-z]/i.test(raw)) throw new CommandIntakeValidationError('INVALID_PHONE');
  const digits = raw.replace(/\D/g, '');
  // Command is intentionally North-America-only while Abel's CA/TX/FL intake
  // is the supported source. Other formats must arrive as explicit E.164.
  if (raw.startsWith('+') && /^[1-9]\d{7,14}$/.test(digits)) return `+${digits}`;
  if (/^\d{10}$/.test(digits)) return `+1${digits}`;
  if (/^1\d{10}$/.test(digits)) return `+${digits}`;
  throw new CommandIntakeValidationError('INVALID_PHONE');
}

function normalizeEmail(value: unknown) {
  const email = safeText(value, 320, 'EMAIL');
  if (!email) return null;
  const normalized = email.toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new CommandIntakeValidationError('INVALID_EMAIL');
  return normalized;
}

function normalizeDate(value: unknown, field: string) {
  const raw = safeText(value, 64, field);
  if (!raw) return null;
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const us = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const year = iso ? Number(iso[1]) : us ? Number(us[3]) : NaN;
  const month = iso ? Number(iso[2]) : us ? Number(us[1]) : NaN;
  const day = iso ? Number(iso[3]) : us ? Number(us[2]) : NaN;
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) throw new CommandIntakeValidationError(`INVALID_${field}`);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw new CommandIntakeValidationError(`INVALID_${field}`);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function normalizeTimestamp(value: unknown) {
  const raw = safeText(value, 80, 'TIMESTAMP');
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.valueOf())) throw new CommandIntakeValidationError('INVALID_TIMESTAMP');
  return date.toISOString();
}

function boundedNumber(value: unknown, min: number, max: number, field: string) {
  const raw = safeText(value, 24, field);
  if (!raw) return null;
  const number = Number(raw);
  if (!Number.isInteger(number) || number < min || number > max) throw new CommandIntakeValidationError(`INVALID_${field}`);
  return number;
}

function add(profile: Record<string, string | number>, name: string, value: string | number | null) {
  if (value !== null && value !== '') profile[name] = value;
}

/** Converts Meta/Zapier JSON or a header-keyed Sheet row into the narrow CRM contract. */
export function normalizeCommandLead(payload: unknown, source: CommandIntakeSource): NormalizedCommandLead {
  const fields = fieldMap(payload);
  const eventId = safeText(read(fields, ALIASES.externalEventId), 200, 'EXTERNAL_EVENT_ID');
  if (!eventId) throw new CommandIntakeValidationError('MISSING_EXTERNAL_EVENT_ID');

  const fullName = safeText(read(fields, ALIASES.fullName), 240, 'NAME');
  const explicitFirst = safeText(read(fields, ALIASES.firstName), 120, 'FIRST_NAME');
  const explicitLast = safeText(read(fields, ALIASES.lastName), 120, 'LAST_NAME');
  const pieces = fullName ? fullName.split(/\s+/).filter(Boolean) : [];
  const firstName = explicitFirst || pieces[0] || null;
  const lastName = explicitLast || pieces.slice(1).join(' ') || null;
  if (!firstName && !lastName) throw new CommandIntakeValidationError('MISSING_NAME');

  const phoneE164 = normalizeCommandPhone(read(fields, ALIASES.phone));
  const email = normalizeEmail(read(fields, ALIASES.email));
  const sourceCreatedAt = normalizeTimestamp(read(fields, ALIASES.timestamp));
  const age = boundedNumber(read(fields, ALIASES.age), 0, 120, 'AGE');
  const leadScore = boundedNumber(read(fields, ALIASES.score), 0, 100, 'LEAD_SCORE');

  const profile: Record<string, string | number> = {};
  add(profile, 'address_line1', safeText(read(fields, ALIASES.addressLine1), 240, 'ADDRESS'));
  add(profile, 'address_line2', safeText(read(fields, ALIASES.addressLine2), 120, 'ADDRESS'));
  add(profile, 'city', safeText(read(fields, ALIASES.city), 120, 'CITY'));
  add(profile, 'state_or_region', safeText(read(fields, ALIASES.state), 64, 'STATE')?.toUpperCase() || null);
  add(profile, 'postal_code', safeText(read(fields, ALIASES.postalCode), 24, 'POSTAL_CODE'));
  add(profile, 'date_of_birth', normalizeDate(read(fields, ALIASES.dob), 'DATE_OF_BIRTH'));
  add(profile, 'age', age);
  add(profile, 'beneficiary_name', safeText(read(fields, ALIASES.beneficiaryName), 180, 'BENEFICIARY'));
  add(profile, 'beneficiary_relationship', safeText(read(fields, ALIASES.beneficiaryRelationship), 120, 'BENEFICIARY'));
  add(profile, 'requested_coverage', safeText(read(fields, ALIASES.requestedCoverage), 120, 'COVERAGE'));
  add(profile, 'coverage_notes', safeText(read(fields, ALIASES.coverageNotes), 500, 'COVERAGE'));
  add(profile, 'lead_score', leadScore);
  add(profile, 'source_label', safeText(read(fields, ALIASES.source), 120, 'SOURCE') || (source === 'meta' ? 'Meta lead form' : 'Hosted Sheets import'));
  add(profile, 'source_timestamp', sourceCreatedAt);
  add(profile, 'preferred_contact', safeText(read(fields, ALIASES.preferredContact), 80, 'PREFERRED_CONTACT'));
  add(profile, 'timezone', safeText(read(fields, ALIASES.timezone), 80, 'TIMEZONE'));

  return {
    source,
    externalEventId: eventId,
    phoneE164,
    firstName,
    lastName,
    email,
    sourceAdSet: safeText(read(fields, ALIASES.adSet), 160, 'AD_SET'),
    sourceCampaign: safeText(read(fields, ALIASES.campaign), 160, 'CAMPAIGN'),
    sourceCreatedAt,
    leadProfile: profile,
  };
}

export function recordFromSheetRow(headers: string[], row: string[]) {
  const output: UnknownRecord = {};
  headers.forEach((header, index) => {
    if (header.trim()) output[header] = row[index] || '';
  });
  return output;
}
