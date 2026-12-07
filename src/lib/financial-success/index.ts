export const FINANCIAL_SUCCESS_CATEGORIES = [
  'Foundation & protection', 'Spending plan', 'Emergency savings', 'Debt payoff',
  'Credit education', 'Identity protection', 'Taxes & records', 'Business basics',
  'Banking & insurance', 'Income & career', 'Retirement basics', 'Community & accountability',
] as const;
export type FinancialSuccessCategory = (typeof FINANCIAL_SUCCESS_CATEGORIES)[number];
export type Readiness = 'starting' | 'building' | 'steady';
export type Assessment = { readiness: Readiness; focus: FinancialSuccessCategory[]; weeklyMinutes: 15 | 30 | 60; hasBusiness: boolean };
export type Milestone = { id: string; title: string; category: FinancialSuccessCategory; detail: string; done: boolean };
export type Resource = { id: string; category: FinancialSuccessCategory; title: string; description: string; href: string; kind: 'Guide' | 'Tool' | 'Template' };

export const OFFICIAL_RESOURCES: Resource[] = [
  { id:'cfpb-tools', category:'Foundation & protection', title:'CFPB consumer tools', description:'Plain-language consumer financial education and action tools.', href:'https://www.consumerfinance.gov/consumer-tools/', kind:'Guide' },
  { id:'annual-credit', category:'Credit education', title:'AnnualCreditReport.com', description:'Authorized site for free credit reports; review without sharing a report here.', href:'https://www.annualcreditreport.com/', kind:'Tool' },
  { id:'cfpb-credit', category:'Credit education', title:'CFPB credit reports and scores', description:'Learn how reports, scores, and disputes work.', href:'https://www.consumerfinance.gov/consumer-tools/credit-reports-and-scores/', kind:'Guide' },
  { id:'identity-theft', category:'Identity protection', title:'FTC IdentityTheft.gov', description:'Official recovery steps for suspected identity theft.', href:'https://www.identitytheft.gov/', kind:'Tool' },
  { id:'irs-business', category:'Taxes & records', title:'IRS: Starting a business', description:'Official federal starting-a-business overview and tax record guidance.', href:'https://www.irs.gov/businesses/small-businesses-self-employed/starting-a-business', kind:'Guide' },
  { id:'sba-counseling', category:'Business basics', title:'SBA counseling', description:'Find free or low-cost small-business counseling.', href:'https://www.sba.gov/local-assistance', kind:'Tool' },
  { id:'usa-business', category:'Business basics', title:'USA.gov: Start a business', description:'Federal starting-a-business checklist and links to state requirements.', href:'https://www.usa.gov/start-business', kind:'Guide' },
  { id:'fdic', category:'Banking & insurance', title:'FDIC deposit insurance', description:'Learn how federal deposit insurance works.', href:'https://www.fdic.gov/resources/deposit-insurance/', kind:'Guide' },
  { id:'ncua', category:'Banking & insurance', title:'NCUA share insurance', description:'Learn about federal share insurance at credit unions.', href:'https://ncua.gov/support-services/share-insurance-fund', kind:'Guide' },
  { id:'fincen-boi', category:'Business basics', title:'FinCEN beneficial ownership guidance', description:'Current guidance: U.S. companies are exempt; qualifying foreign entities may apply. Always verify current requirements.', href:'https://www.fincen.gov/boi', kind:'Guide' },
  { id:'ca-business', category:'Business basics', title:'California business portal', description:'Official California starting and registry resources.', href:'https://business.ca.gov/', kind:'Guide' },
  { id:'fl-business', category:'Business basics', title:'Florida Sunbiz', description:'Official Florida Division of Corporations registry.', href:'https://dos.fl.gov/sunbiz/', kind:'Tool' },
  { id:'state-registry', category:'Business basics', title:'Find your state business registry', description:'Use your Secretary of State or official state business portal for requirements.', href:'https://www.usa.gov/state-business', kind:'Guide' },
];

const roadmapLibrary: Record<Readiness, Array<[FinancialSuccessCategory, string, string]>> = {
  starting: [
    ['Foundation & protection', 'Set a private starting point', 'Use a broad readiness check; do not enter balances, account numbers, or report details.'],
    ['Spending plan', 'Make a one-week spending plan', 'Use categories and a next-paycheck plan, not account credentials.'],
    ['Emergency savings', 'Choose a first savings habit', 'Pick a small recurring action that fits your situation.'],
    ['Credit education', 'Learn before taking action', 'Review CFPB and AnnualCreditReport resources privately.'],
  ],
  building: [
    ['Debt payoff', 'Choose one payoff method to learn', 'Compare strategies educationally and decide with a qualified professional if needed.'],
    ['Taxes & records', 'Create a record-keeping routine', 'Organize business and tax questions for an IRS or qualified adviser discussion.'],
    ['Income & career', 'Plan one income-building action', 'Schedule a skill, license, or sales activity you control.'],
    ['Banking & insurance', 'Review protection basics', 'Learn FDIC/NCUA coverage and ask your institution-specific questions directly.'],
  ],
  steady: [
    ['Business basics', 'Check official business requirements', 'Use SBA, USA.gov, and your official state registry; verify FinCEN guidance before acting.'],
    ['Retirement basics', 'Learn plan vocabulary', 'Understand account types and professional questions before choosing products.'],
    ['Identity protection', 'Refresh your security routine', 'Use FTC recovery resources if identity theft is suspected.'],
    ['Community & accountability', 'Set a weekly review', 'Track habits and milestones only; keep personal financial documents private.'],
  ],
};

export function buildRoadmap(assessment: Assessment): Milestone[] {
  const picks = [...roadmapLibrary[assessment.readiness]];
  for (const category of assessment.focus) {
    if (!picks.some(([item]) => item === category)) picks.push([category, `Explore ${category}`, 'Use the educational hub to choose a safe next step.']);
  }
  return picks.slice(0, 6).map(([category, title, detail], index) => ({ id: `step-${index + 1}`, category, title, detail, done: false }));
}

export const SENSITIVE_FINANCIAL_PATTERNS = [
  /\b\d{3}-?\d{2}-?\d{4}\b/, // SSN
  /\b(?:\d[ -]*?){13,19}\b/, // card/account-sized numbers
  /\b(?:password|passcode|login|account\s*(?:number|credential)|routing\s*number|full\s*credit\s*report|exact\s*balance)\b/i,
];
export function containsSensitiveFinancialDetail(value: string) { return SENSITIVE_FINANCIAL_PATTERNS.some((pattern) => pattern.test(value)); }
export function safeText(value: unknown, max = 280) { return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max && !containsSensitiveFinancialDetail(value) ? value.trim() : null; }
export function parseAssessment(value: unknown): Assessment | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as Record<string, unknown>;
  const readiness = input.readiness;
  const weeklyMinutes = input.weeklyMinutes;
  const focus = input.focus;
  if ((readiness !== 'starting' && readiness !== 'building' && readiness !== 'steady') || (weeklyMinutes !== 15 && weeklyMinutes !== 30 && weeklyMinutes !== 60) || !Array.isArray(focus) || focus.length > 4 || !focus.every((item) => typeof item === 'string' && FINANCIAL_SUCCESS_CATEGORIES.includes(item as FinancialSuccessCategory)) || typeof input.hasBusiness !== 'boolean') return null;
  return { readiness, weeklyMinutes, focus: [...new Set(focus)] as FinancialSuccessCategory[], hasBusiness: input.hasBusiness };
}
export function parseProgress(value: unknown): { milestoneId: string; done: boolean; note?: string } | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as Record<string, unknown>;
  if (typeof input.milestoneId !== 'string' || !/^step-[1-9]\d?$/.test(input.milestoneId) || typeof input.done !== 'boolean') return null;
  const note = input.note === undefined ? undefined : safeText(input.note, 280);
  if (input.note !== undefined && !note) return null;
  return { milestoneId: input.milestoneId, done: input.done, ...(note ? { note } : {}) };
}
export function parseAdminMessage(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const input = value as Record<string, unknown>;
  const kind = input.kind;
  const title = safeText(input.title, 120);
  const body = safeText(input.body, 500);
  if ((kind !== 'program' && kind !== 'announcement') || !title || !body || typeof input.published !== 'boolean') return null;
  return { kind, title, body, published: input.published };
}
export function parseContent(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const input = value as Record<string, unknown>;
  const title = safeText(input.title, 120); const summary = safeText(input.summary, 500);
  const category = input.category;
  const href = typeof input.href === 'string' && /^https:\/\/[a-z0-9.-]+\//i.test(input.href) && input.href.length <= 500 ? input.href : null;
  if (!title || !summary || typeof category !== 'string' || !FINANCIAL_SUCCESS_CATEGORIES.includes(category as FinancialSuccessCategory) || !href) return null;
  return { title, summary, category: category as FinancialSuccessCategory, href };
}
