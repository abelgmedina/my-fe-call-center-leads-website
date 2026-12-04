/**
 * Screen-pop matching for answered calls. Pure so it can run in the browser
 * (Twilio Voice SDK events) and be unit-tested.
 *
 * Priority: our own dial-list entry ID, then contact ID (both passed as custom
 * parameters when the CRM places a call), then the remote phone number
 * (outbound: To, inbound: From).
 */
export type ScreenPopQuery = { entryId: string } | { contactId: string } | { phone: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** US-first E.164 normalization; also accepts client:/sip: prefixes Twilio may send. */
export function screenPopPhone(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim().replace(/^(tel:|sip:)/i, '').split('@')[0];
  if (!raw || /^client:/i.test(raw) || /[a-z]/i.test(raw)) return null;
  const digits = raw.replace(/\D/g, '');
  if (raw.startsWith('+') && /^[1-9]\d{7,14}$/.test(digits)) return `+${digits}`;
  if (/^\d{10}$/.test(digits)) return `+1${digits}`;
  if (/^1\d{10}$/.test(digits)) return `+${digits}`;
  return null;
}

function pick(params: Record<string, unknown>, ...names: string[]) {
  for (const name of names) {
    const value = params[name];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

export function screenPopQuery(params: Record<string, unknown>, direction: 'inbound' | 'outbound'): ScreenPopQuery | null {
  const entryId = pick(params, 'entryId', 'EntryId', 'entry_id');
  if (entryId && UUID.test(entryId)) return { entryId };
  const contactId = pick(params, 'contactId', 'ContactId', 'contact_id', 'leadId', 'LeadId');
  if (contactId && UUID.test(contactId)) return { contactId };
  const phone = screenPopPhone(direction === 'inbound' ? pick(params, 'From', 'from') : pick(params, 'To', 'to', 'phone'));
  return phone ? { phone } : null;
}

export function screenPopSearch(query: ScreenPopQuery) {
  const search = new URLSearchParams();
  if ('entryId' in query) search.set('entryId', query.entryId);
  else if ('contactId' in query) search.set('contactId', query.contactId);
  else search.set('phone', query.phone);
  return `/api/command/dialer/screen-pop?${search.toString()}`;
}
