export type MessageDraftInput = { type: 'message.draft'; leadId: string; channel: 'sms' | 'email'; purpose: 'marketing' | 'transactional'; body: string; subject?: string };
export type MessagePermissionInput = { type: 'message.permission'; leadId: string; channel: 'sms' | 'email'; purpose: 'marketing' | 'transactional'; status: 'unknown' | 'granted' | 'denied' | 'do_not_contact'; source: string; evidenceRef?: string };

const isId = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value) ? value : null;
const boundedText = (value: unknown, max: number, min = 0) => {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim();
  return cleaned.length >= min && cleaned.length <= max ? cleaned : null;
};

export function messageDraftInput(value: Record<string, unknown>): MessageDraftInput | null {
  const leadId = isId(value.leadId); const channel = value.channel === 'sms' || value.channel === 'email' ? value.channel : null; const purpose = value.purpose === 'marketing' || value.purpose === 'transactional' ? value.purpose : null; const body = boundedText(value.body, 4_000, 1); const subject = value.subject === undefined || value.subject === '' ? undefined : boundedText(value.subject, 200, 1);
  return leadId && channel && purpose && body && subject !== null ? { type: 'message.draft', leadId, channel, purpose, body, ...(subject ? { subject } : {}) } : null;
}

export function messagePermissionInput(value: Record<string, unknown>): MessagePermissionInput | null {
  const leadId = isId(value.leadId); const channel = value.channel === 'sms' || value.channel === 'email' ? value.channel : null; const purpose = value.purpose === 'marketing' || value.purpose === 'transactional' ? value.purpose : null; const status = ['unknown', 'granted', 'denied', 'do_not_contact'].includes(String(value.status)) ? value.status as MessagePermissionInput['status'] : null; const source = boundedText(value.source, 160, 1); const evidenceRef = value.evidenceRef === undefined || value.evidenceRef === '' ? undefined : boundedText(value.evidenceRef, 500, 1);
  return leadId && channel && purpose && status && source && evidenceRef !== null ? { type: 'message.permission', leadId, channel, purpose, status, source, ...(evidenceRef ? { evidenceRef } : {}) } : null;
}
