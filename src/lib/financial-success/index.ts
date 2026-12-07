export const FINANCIAL_SUCCESS_CATEGORIES = [
  'Credit Repair', 'Personal Credit Building', 'Business Formation', 'Business Banking',
  'Business Credit Building', 'Funding Center', 'Auto Financing', 'Housing & Real Estate',
  'Taxes & Accounting', 'Business Acumen', 'Financial Literacy', 'AI Financial Coach',
] as const;
export type FinancialSuccessCategory = (typeof FINANCIAL_SUCCESS_CATEGORIES)[number];
export type Readiness = 'starting' | 'building' | 'steady';
export type Assessment = { readiness: Readiness; focus: FinancialSuccessCategory[]; weeklyMinutes: 15 | 30 | 60; hasBusiness: boolean };
export type Milestone = { id: string; title: string; category: FinancialSuccessCategory; detail: string; done: boolean };
export type Resource = { id: string; category: FinancialSuccessCategory; title: string; description: string; href: string; kind: 'Guide' | 'Tool' | 'Template' };

/** Authoritative resources only. Their use here is educational, never individualized advice. */
export const OFFICIAL_RESOURCES: Resource[] = [
  { id:'cfpb-credit-repair', category:'Credit Repair', title:'CFPB: Fixing errors on credit reports', description:'Learn consumer-report dispute rights and next questions; do not upload a report here.', href:'https://www.consumerfinance.gov/ask-cfpb/how-do-i-dispute-an-error-on-my-credit-report-en-314/', kind:'Guide' },
  { id:'annual-credit', category:'Personal Credit Building', title:'AnnualCreditReport.com', description:'Authorized site for free credit reports; review privately.', href:'https://www.annualcreditreport.com/', kind:'Tool' },
  { id:'cfpb-credit', category:'Personal Credit Building', title:'CFPB credit reports and scores', description:'Plain-language education about reports and scores.', href:'https://www.consumerfinance.gov/consumer-tools/credit-reports-and-scores/', kind:'Guide' },
  { id:'sba-formation', category:'Business Formation', title:'SBA: Plan your business', description:'Official small-business starting guidance and local assistance.', href:'https://www.sba.gov/business-guide/plan-your-business', kind:'Guide' },
  { id:'usa-business', category:'Business Formation', title:'USA.gov: Start a business', description:'Federal checklist and official state-requirement links.', href:'https://www.usa.gov/start-business', kind:'Guide' },
  { id:'fincen-boi', category:'Business Formation', title:'FinCEN beneficial ownership guidance', description:'U.S. companies are exempt; qualifying foreign entities may apply. Always verify current guidance.', href:'https://www.fincen.gov/boi', kind:'Guide' },
  { id:'ca-business', category:'Business Formation', title:'California business portal', description:'Official California business and registry resources.', href:'https://business.ca.gov/', kind:'Guide' },
  { id:'fl-business', category:'Business Formation', title:'Florida Sunbiz', description:'Official Florida Division of Corporations registry.', href:'https://dos.fl.gov/sunbiz/', kind:'Tool' },
  { id:'fdic', category:'Business Banking', title:'FDIC deposit insurance', description:'Learn how federal deposit insurance works.', href:'https://www.fdic.gov/resources/deposit-insurance/', kind:'Guide' },
  { id:'ncua', category:'Business Banking', title:'NCUA share insurance', description:'Learn how federal share insurance works at credit unions.', href:'https://ncua.gov/support-services/share-insurance-fund', kind:'Guide' },
  { id:'sba-credit', category:'Business Credit Building', title:'SBA local assistance', description:'Find SBA and partner counseling before making business-credit decisions.', href:'https://www.sba.gov/local-assistance', kind:'Tool' },
  { id:'sba-funding', category:'Funding Center', title:'SBA funding programs', description:'Official overview of SBA-backed funding options and eligibility questions.', href:'https://www.sba.gov/funding-programs', kind:'Guide' },
  { id:'cfpb-auto', category:'Auto Financing', title:'CFPB auto loans', description:'Educational auto-finance guides and shopping questions.', href:'https://www.consumerfinance.gov/consumer-tools/auto-loans/', kind:'Guide' },
  { id:'hud-housing', category:'Housing & Real Estate', title:'HUD housing counseling', description:'Find HUD-approved housing counseling resources.', href:'https://www.hud.gov/housingcounseling', kind:'Tool' },
  { id:'irs-business', category:'Taxes & Accounting', title:'IRS: Starting a business', description:'Official federal tax and record-keeping overview.', href:'https://www.irs.gov/businesses/small-businesses-self-employed/starting-a-business', kind:'Guide' },
  { id:'sba-acumen', category:'Business Acumen', title:'SBA learning center', description:'Official business planning and management learning.', href:'https://www.sba.gov/sba-learning-platform', kind:'Guide' },
  { id:'cfpb-tools', category:'Financial Literacy', title:'CFPB consumer tools', description:'Plain-language consumer financial education.', href:'https://www.consumerfinance.gov/consumer-tools/', kind:'Guide' },
  { id:'coach-resource', category:'AI Financial Coach', title:'CFPB consumer tools', description:'Use official learning resources alongside general coach explanations.', href:'https://www.consumerfinance.gov/consumer-tools/', kind:'Guide' },
];

const roadmapLibrary: Record<Readiness, Array<[FinancialSuccessCategory, string, string]>> = {
  starting: [
    ['Financial Literacy', 'Set a private learning baseline', 'Choose a general habit to learn; do not enter balances, account numbers, or report details.'],
    ['Personal Credit Building', 'Review credit basics privately', 'Use CFPB and AnnualCreditReport resources without sharing a report in this hub.'],
    ['Credit Repair', 'Learn your consumer-report rights', 'Read official dispute guidance before taking any action.'],
    ['Business Acumen', 'Choose one weekly business-learning action', 'Use an official SBA lesson or counseling resource.'],
  ],
  building: [
    ['Business Formation', 'Check official formation requirements', 'Use SBA, USA.gov, your state registry, and current FinCEN guidance.'],
    ['Business Banking', 'Learn protection basics', 'Review FDIC/NCUA education and ask institution-specific questions directly.'],
    ['Business Credit Building', 'Prepare questions for qualified guidance', 'Learn concepts only; do not choose a product based on this hub.'],
    ['Taxes & Accounting', 'Create a record-keeping learning routine', 'Organize questions for IRS guidance or a qualified professional.'],
  ],
  steady: [
    ['Funding Center', 'Learn funding vocabulary and eligibility questions', 'Use official SBA funding resources before pursuing any option.'],
    ['Auto Financing', 'Learn auto-finance comparison questions', 'Review CFPB materials; no recommendation or outcome is implied.'],
    ['Housing & Real Estate', 'Find trusted housing education', 'Use HUD-approved counseling for your specific situation.'],
    ['AI Financial Coach', 'Use the coach for a lesson plan', 'Ask general questions only and keep all personal financial data private.'],
  ],
};

export function buildRoadmap(assessment: Assessment): Milestone[] {
  const picks = [...roadmapLibrary[assessment.readiness]];
  for (const category of assessment.focus) if (!picks.some(([item]) => item === category)) picks.push([category, `Explore ${category}`, 'Use the educational hub to choose a safe next step.']);
  return picks.slice(0, 6).map(([category, title, detail], index) => ({ id: `step-${index + 1}`, category, title, detail, done: false }));
}

export const SENSITIVE_FINANCIAL_PATTERNS = [/\b\d{3}-?\d{2}-?\d{4}\b/, /\b(?:\d[ -]*?){13,19}\b/, /\b(?:password|passcode|login|account\s*(?:number|credential)|routing\s*number|full\s*credit\s*report|exact\s*balance|bank\s*account)\b/i];
export function containsSensitiveFinancialDetail(value: string) { return SENSITIVE_FINANCIAL_PATTERNS.some((pattern) => pattern.test(value)); }
export function safeText(value: unknown, max = 280) { return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max && !containsSensitiveFinancialDetail(value) ? value.trim() : null; }
export function parseAssessment(value: unknown): Assessment | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as Record<string, unknown>; const { readiness, weeklyMinutes, focus } = input;
  if ((readiness !== 'starting' && readiness !== 'building' && readiness !== 'steady') || (weeklyMinutes !== 15 && weeklyMinutes !== 30 && weeklyMinutes !== 60) || !Array.isArray(focus) || focus.length > 4 || !focus.every((item) => typeof item === 'string' && FINANCIAL_SUCCESS_CATEGORIES.includes(item as FinancialSuccessCategory)) || typeof input.hasBusiness !== 'boolean') return null;
  return { readiness, weeklyMinutes, focus: [...new Set(focus)] as FinancialSuccessCategory[], hasBusiness: input.hasBusiness };
}
export function parseRoadmap(value: unknown): Milestone[] | null {
  if (!Array.isArray(value) || value.length > 12) return null;
  const parsed = value.map((item) => {
    if (!item || typeof item !== 'object') return null;
    const row = item as Record<string, unknown>; const category = row.category;
    if (typeof row.id !== 'string' || !/^step-[1-9]\d?$/.test(row.id) || typeof category !== 'string' || !FINANCIAL_SUCCESS_CATEGORIES.includes(category as FinancialSuccessCategory) || typeof row.done !== 'boolean') return null;
    const title = safeText(row.title, 120); const detail = safeText(row.detail, 280);
    return title && detail ? { id: row.id, category: category as FinancialSuccessCategory, title, detail, done: row.done } : null;
  });
  return parsed.every((item): item is Milestone => Boolean(item)) ? parsed : null;
}
export function parseProgress(value: unknown): { milestoneId: string; done: boolean; note?: string } | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as Record<string, unknown>;
  if (typeof input.milestoneId !== 'string' || !/^step-[1-9]\d?$/.test(input.milestoneId) || typeof input.done !== 'boolean') return null;
  const note = input.note === undefined ? undefined : safeText(input.note, 280);
  return input.note !== undefined && !note ? null : { milestoneId: input.milestoneId, done: input.done, ...(note ? { note } : {}) };
}
export function parseAdminMessage(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const input = value as Record<string, unknown>; const kind = input.kind; const title = safeText(input.title, 120); const body = safeText(input.body, 500);
  return (kind === 'program' || kind === 'announcement') && title && body && typeof input.published === 'boolean' ? { kind, title, body, published: input.published } : null;
}
export function parseContent(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const input = value as Record<string, unknown>; const title = safeText(input.title, 120); const summary = safeText(input.summary, 500); const category = input.category;
  const href = typeof input.href === 'string' && /^https:\/\/[a-z0-9.-]+\//i.test(input.href) && input.href.length <= 500 ? input.href : null;
  return title && summary && typeof category === 'string' && FINANCIAL_SUCCESS_CATEGORIES.includes(category as FinancialSuccessCategory) && href ? { title, summary, category: category as FinancialSuccessCategory, href } : null;
}
