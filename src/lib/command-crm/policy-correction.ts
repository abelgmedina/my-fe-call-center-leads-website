type PolicyStatus = 'Active' | 'Pending' | 'Lapse risk' | 'Draft';
const statuses = new Set<PolicyStatus>(['Active', 'Pending', 'Lapse risk', 'Draft']);
const uuid = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;
const text = (value: unknown, max: number, min = 0) => typeof value === 'string' && value.trim().length >= min && value.trim().length <= max ? value.trim() : null;
const money = (value: unknown) => value === null || value === undefined || value === '' ? null : Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 10_000_000 ? Number(value) : undefined;

/** Validates manual policy-ledger corrections; it never calculates a premium. */
export function policyCorrection(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  const policyId = typeof item.policyId === 'string' && uuid.test(item.policyId) ? item.policyId : null;
  const status = typeof item.status === 'string' && statuses.has(item.status as PolicyStatus) ? item.status as PolicyStatus : null;
  const carrier = item.carrier === undefined ? undefined : text(item.carrier, 160, 1);
  const product = item.product === undefined ? undefined : text(item.product, 160, 1);
  const faceAmount = item.faceAmount === undefined ? undefined : money(item.faceAmount);
  const monthlyPremium = item.monthlyPremium === undefined ? undefined : money(item.monthlyPremium);
  const annualPremium = item.annualPremium === undefined ? undefined : money(item.annualPremium);
  const effectiveDate = item.effectiveDate === undefined ? undefined : item.effectiveDate === null || item.effectiveDate === '' ? null : text(item.effectiveDate, 10, 10);
  const writingNumber = item.writingNumber === undefined ? undefined : item.writingNumber === null || item.writingNumber === '' ? null : text(item.writingNumber, 160);
  if (!policyId || !status || (item.lapseRisk !== undefined && typeof item.lapseRisk !== 'boolean') || carrier === null || product === null || faceAmount === null || faceAmount === undefined || monthlyPremium === undefined || annualPremium === undefined || (effectiveDate !== undefined && effectiveDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) || writingNumber === undefined) return null;
  return { policyId, status, ...(typeof item.lapseRisk === 'boolean' ? { lapseRisk: item.lapseRisk } : {}), ...(carrier !== undefined ? { carrier } : {}), ...(product !== undefined ? { product } : {}), ...(faceAmount !== undefined ? { faceAmount } : {}), ...(monthlyPremium !== undefined ? { monthlyPremium } : {}), ...(annualPremium !== undefined ? { annualPremium } : {}), ...(effectiveDate !== undefined ? { effectiveDate } : {}), ...(writingNumber !== undefined ? { writingNumber } : {}) };
}
