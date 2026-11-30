import type { CommandCall, CommandLead, CommandPolicy } from './types';

function localDay(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return year + '-' + month + '-' + day;
}

/**
 * Durable callbacks carry their actual task timestamp. Preview fixtures predate
 * that field, so their explicit "Today" label remains a display-only fallback.
 */
export function callbacksDueToday(leads: Pick<CommandLead, 'callbackAt' | 'callbackDueAt'>[], now = new Date()) {
  const today = localDay(now);
  return leads.filter((lead) => {
    if (lead.callbackDueAt) {
      const due = new Date(lead.callbackDueAt);
      return !Number.isNaN(due.valueOf()) && localDay(due) === today;
    }
    return /^Today(?:\b|\s|·)/.test(lead.callbackAt);
  }).length;
}

/** Queue status is durable provider/CRM data and arrives lower-case; demo data
 * uses title case. Normalize at the read boundary so both surfaces agree. */
export function queuedCalls<T extends Pick<CommandCall, 'direction' | 'disposition'>>(calls: T[], direction?: CommandCall['direction']): T[] {
  return calls.filter((call) => (!direction || call.direction === direction) && ['queued', 'callback'].includes(call.disposition.trim().toLowerCase()));
}
/** Written production is logged non-draft business, not a future effective date.
 * Period boundaries are UTC until the agency supplies a reporting timezone. */
export function policyMetrics(policies: CommandPolicy[], now = new Date()) {
  const month = now.toISOString().slice(0, 7);
  const today = now.toISOString().slice(0, 10);
  const floor = new Date(now); floor.setUTCDate(floor.getUTCDate() - 6);
  const floorDay = floor.toISOString().slice(0, 10);
  const written = policies.filter(p => p.status !== 'Draft' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(p.draftDate) && p.draftDate <= today);
  const active = policies.filter(p => p.status === 'Active');
  const sum = (rows: CommandPolicy[]) => rows.reduce((total, p) => total + (Number.isFinite(p.annualPremium) ? p.annualPremium : 0), 0);
  return { activeAP: sum(active), activePolicies: active.length, activeClients: new Set(active.map(p => p.leadId)).size,
    monthAP: sum(written.filter(p => p.draftDate.startsWith(month))),
    weekAP: sum(written.filter(p => p.draftDate >= floorDay)), policies: written.length,
    lapseRisk: policies.filter(p => p.lapseRisk || p.status === 'Lapse risk').length };
}
