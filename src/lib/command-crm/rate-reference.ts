export type RateReferenceInput = {
  product: string;
  carrier?: string;
  source: string;
  effectiveDate: string;
  notes?: string;
};
export type StoredRateReference = Required<RateReferenceInput>;
const MARKER = 'UPLINE_COMMAND_RATE_REFERENCE_V1';
const DATE = /^\d{4}-\d{2}-\d{2}$/;
function clean(value: unknown, limit: number) { return typeof value === 'string' ? value.trim().slice(0, limit) : ''; }
/** Validates a source record, never a carrier rate or premium. */
export function rateReferenceInput(value: unknown): StoredRateReference | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as Record<string, unknown>;
  const product = clean(input.product, 160);
  const carrier = clean(input.carrier, 160);
  const source = clean(input.source, 500);
  const effectiveDate = clean(input.effectiveDate, 10);
  const notes = clean(input.notes, 4000);
  if (!product || !source || !DATE.test(effectiveDate) || Number.isNaN(Date.parse(effectiveDate + 'T00:00:00Z'))) return null;
  return { product, carrier, source, effectiveDate, notes };
}
/** Versioned envelope inside the existing owner-managed resource library. */
export function encodeRateReference(value: StoredRateReference) { return MARKER + '\n' + JSON.stringify(value); }
export function decodeRateReference(value: unknown): StoredRateReference | null {
  if (typeof value !== 'string' || !value.startsWith(MARKER + '\n')) return null;
  try { return rateReferenceInput(JSON.parse(value.slice(MARKER.length + 1))); } catch { return null; }
}
export function rateReferenceTitle(value: Pick<StoredRateReference, 'product' | 'carrier'>) { return value.carrier ? value.product + ' · ' + value.carrier : value.product; }
