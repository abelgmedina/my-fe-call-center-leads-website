export type LeadStage = 'New' | 'Contacted' | 'Quoted' | 'Appointment' | 'Application' | 'Closed';
export type AgentAvailability = 'AVAILABLE' | 'BREAK' | 'OFF';

export type CommandLeadProfile = { city?: string; zip?: string; dob?: string; beneficiary?: string; beneficiaryRelationship?: string; coverage?: string; coverageNotes?: string; leadDate?: string; sourceTab?: string; formAnswers?: Array<{ question: string; answer: string }> };
export type CommandLead = { id: string; name: string; phone: string; email: string; state: string; age: number; source: string; stage: LeadStage; assignedTo: string; assignedProfileId?: string; score: number; consent: 'Documented' | 'Needs review'; callbackAt: string; callbackDueAt?: string; lastActivity: string; tags: string[]; profile?: CommandLeadProfile };
export type CommandTimelineItem = { id: string; leadId: string; kind: 'call' | 'text' | 'note' | 'quote' | 'disposition'; title: string; detail: string; at: string };
export type CommandPolicy = { id: string; leadId: string; client: string; carrier: string; product: string; faceAmount: number; premium: number; annualPremium: number; effectiveDate: string; status: 'Active' | 'Pending' | 'Lapse risk' | 'Draft'; draftDate: string; writingNumber: string; lapseRisk: boolean };
export type CommandQuote = { id: string; leadId: string; leadName: string; carrier: string; product: 'Final Expense' | 'Term'; tier: string; faceAmount: number; monthlyPremium: number; createdAt: string };
export type CommandMessage = { id: string; leadId: string; body: string; at: string; direction: 'inbound' | 'outbound' | 'system'; channel?: 'SMS' | 'Email'; status?: 'Draft' | 'Received' | 'Blocked' };
export type CommandMessagePermission = { leadId: string; channel: 'SMS' | 'Email'; purpose: 'Marketing' | 'Transactional'; status: 'Unknown' | 'Documented' | 'Denied' | 'Do not contact'; source: string; capturedAt: string };
export type CommandCall = { id: string; leadId: string; leadName: string; direction: 'Inbound' | 'Outbound'; disposition: string; at: string; duration: string; note: string };
export type CommandAgent = { id: string; name: string; contractLevel: string; availability: AgentAvailability; weekAP: number; monthAP: number; policies: number; calls: number };
export type CommandRecruit = { id: string; name: string; email: string; phone: string; stage: 'New' | 'Interview' | 'Contracting' | 'Activated' | 'Rejected' | 'Archived'; owner: string; updatedAt: string };
export type CommandAnnouncement = { id: string; title: string; body: string; author: string; createdAt: string; pinned: boolean };
export type CommandResource = { id: string; title: string; category: string; summary: string; asOf: string; access: 'Agency' | 'Assigned' | 'Owner'; visibility?: 'agency' | 'assigned' | 'owner'; sourceUrl?: string };
export type CommandRateReference = { id: string; product: string; carrier: string; source: string; effectiveDate: string; sourceUrl?: string; notes: string; updatedAt: string };
export type CommandTemplate = { id: string; title: string; channel: 'SMS' | 'Email'; body: string; status: 'Draft' | 'Approved for preview' };
export type CommandDialerLine = { line: 1 | 2 | 3; leadId?: string; state: 'Ready' | 'Previewing' | 'Wrap-up' };
export type CommandWorkspace = { leads: CommandLead[]; timeline: CommandTimelineItem[]; policies: CommandPolicy[]; quotes: CommandQuote[]; messages: CommandMessage[]; messagePermissions: CommandMessagePermission[]; calls: CommandCall[]; agents: CommandAgent[]; recruits: CommandRecruit[]; announcements: CommandAnnouncement[]; resources: CommandResource[]; rateReferences: CommandRateReference[]; templates: CommandTemplate[]; availability: AgentAvailability; dialerLines: CommandDialerLine[] };

/** The durable empty state is never populated from demo fixtures. */
export function createEmptyCommandWorkspace(): CommandWorkspace {
  return { leads: [], timeline: [], policies: [], quotes: [], messages: [], messagePermissions: [], calls: [], agents: [], recruits: [], announcements: [], resources: [], rateReferences: [], templates: [], availability: 'OFF', dialerLines: [{ line: 1, state: 'Ready' }, { line: 2, state: 'Ready' }, { line: 3, state: 'Ready' }] };
}
