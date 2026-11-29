import type { DemoPolicy } from '../demo-crm-data';
/** Written production is logged non-draft business, not a future effective date.
 * Period boundaries are UTC until the agency supplies a reporting timezone. */
export function policyMetrics(policies: DemoPolicy[], now = new Date()) {
  const month = now.toISOString().slice(0, 7);
  const today = now.toISOString().slice(0, 10);
  const floor = new Date(now); floor.setUTCDate(floor.getUTCDate() - 6);
  const floorDay = floor.toISOString().slice(0, 10);
  const written = policies.filter(p => p.status !== 'Draft' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(p.draftDate) && p.draftDate <= today);
  const active = policies.filter(p => p.status === 'Active');
  const sum = (rows: DemoPolicy[]) => rows.reduce((total, p) => total + (Number.isFinite(p.annualPremium) ? p.annualPremium : 0), 0);
  return { activeAP: sum(active), activePolicies: active.length, activeClients: new Set(active.map(p => p.leadId)).size,
    monthAP: sum(written.filter(p => p.draftDate.startsWith(month))),
    weekAP: sum(written.filter(p => p.draftDate >= floorDay)), policies: written.length,
    lapseRisk: policies.filter(p => p.lapseRisk || p.status === 'Lapse risk').length };
}
