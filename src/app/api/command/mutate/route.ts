import { NextResponse } from 'next/server';
import { CommandAuthError, requireCommandIdentity } from '@/lib/command-crm/auth';
import { applyCommandMutation, loadCommandSnapshot, type CommandMutation } from '@/lib/command-crm/repository';
import { policyCorrection } from '@/lib/command-crm/policy-correction';
import { recruitCreation } from '@/lib/command-crm/recruit-input';
import { messageDraftInput, messagePermissionInput } from '@/lib/command-crm/message-input';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const allowed = new Set<CommandMutation['type']>([
  'lead.update', 'lead.activity', 'quote.save', 'policy.log', 'policy.update', 'presence.set', 'message.draft', 'message.permission', 'announcement.publish', 'announcement.update', 'announcement.pin', 'announcement.archive', 'resource.save', 'rate-reference.save', 'recruit.create', 'recruit.update',
]);
const stages = new Set(['New', 'Contacted', 'Quoted', 'Appointment', 'Application', 'Closed']);
const policyStatuses = new Set(['Active', 'Pending', 'Lapse risk', 'Draft']);
const presenceStatuses = new Set(['AVAILABLE', 'BREAK', 'OFF']);
const resourceVisibility = new Set(['agency', 'assigned', 'owner']);
const candidateStages = new Set(['new', 'contacted', 'interview', 'invited', 'profile_incomplete', 'contracting', 'ready', 'rejected', 'archived']);
const quoteKeys = new Set(['product', 'age', 'state', 'faceAmount', 'budget', 'carrier', 'tier', 'manualPremium']);
type LeadStageValue = 'New' | 'Contacted' | 'Quoted' | 'Appointment' | 'Application' | 'Closed';

function text(value: unknown, max: number, min = 0) {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim();
  return cleaned.length >= min && cleaned.length <= max ? cleaned : null;
}

function positiveMoney(value: unknown) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= 10_000_000 ? number : undefined;
}

function id(value: unknown) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value) ? value : null;
}

function safeUrl(value: unknown) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function failure(error: unknown) {
  if (error instanceof CommandAuthError) {
    const status = error.code === 'UNAUTHENTICATED' ? 401 : error.code === 'FORBIDDEN' ? 403 : error.code === 'SETUP_REQUIRED' ? 409 : 503;
    return NextResponse.json({ ok: false, error: status === 403 ? 'This account is not allowed to change that record.' : 'Command mutation is unavailable.' }, { status, headers: { 'Cache-Control': 'no-store' } });
  }
  return NextResponse.json({ ok: false, error: 'The change could not be saved.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
}

export function readMutation(value: unknown): CommandMutation | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.type !== 'string' || !allowed.has(candidate.type as CommandMutation['type'])) return null;
  if (candidate.type === 'lead.update') {
    const leadId = id(candidate.leadId);
    if (!leadId) return null;
    const stage = candidate.stage === undefined ? undefined : typeof candidate.stage === 'string' && stages.has(candidate.stage) ? candidate.stage as LeadStageValue : null;
    if (stage === null) return null;
    const assignedProfileId = candidate.assignedProfileId === undefined ? undefined : candidate.assignedProfileId === null || candidate.assignedProfileId === '' ? null : id(candidate.assignedProfileId);
    if (assignedProfileId === null && candidate.assignedProfileId !== null && candidate.assignedProfileId !== '') return null;
    const callbackAt = candidate.callbackAt === undefined ? undefined : candidate.callbackAt === null || candidate.callbackAt === '' ? null : text(candidate.callbackAt, 40, 10);
    if (candidate.callbackAt !== undefined && candidate.callbackAt !== null && candidate.callbackAt !== '' && callbackAt === null) return null;
    if (callbackAt && Number.isNaN(new Date(callbackAt).valueOf())) return null;
    return { type: 'lead.update', leadId, ...(stage ? { stage } : {}), ...(assignedProfileId !== undefined ? { assignedProfileId } : {}), ...(callbackAt !== undefined ? { callbackAt } : {}) };
  }
  if (candidate.type === 'lead.activity') {
    const leadId = id(candidate.leadId);
    const kind = candidate.kind;
    const title = text(candidate.title, 160, 1);
    const detail = text(candidate.detail, 2_000, 1);
    if (!leadId || !['note', 'call', 'task', 'system'].includes(String(kind)) || !title || !detail) return null;
    return { type: 'lead.activity', leadId, kind: kind as 'note' | 'call' | 'task' | 'system', title, detail };
  }
  if (candidate.type === 'quote.save') {
    const leadId = id(candidate.leadId);
    const notes = text(candidate.notes, 4_000) || '';
    const raw = candidate.intake;
    if (!leadId || !raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const entries = Object.entries(raw as Record<string, unknown>);
    if (entries.some(([key]) => !quoteKeys.has(key))) return null;
    const intake = Object.fromEntries(entries.filter(([, item]) => ['string', 'number'].includes(typeof item) && String(item).length <= 120));
    const status = candidate.status === undefined ? undefined : ['draft', 'intake_complete', 'needs_review', 'quoted', 'submitted', 'blocked'].includes(String(candidate.status)) ? candidate.status as 'draft' | 'intake_complete' | 'needs_review' | 'quoted' | 'submitted' | 'blocked' : null;
    if (status === null) return null;
    return { type: 'quote.save', leadId, intake, notes, ...(status ? { status } : {}) };
  }
  if (candidate.type === 'policy.log') {
    const leadId = id(candidate.leadId);
    const carrier = text(candidate.carrier, 160, 1);
    const product = text(candidate.product, 160, 1);
    const faceAmount = positiveMoney(candidate.faceAmount);
    const monthlyPremium = positiveMoney(candidate.monthlyPremium);
    const annualPremium = positiveMoney(candidate.annualPremium);
    const status = typeof candidate.status === 'string' && policyStatuses.has(candidate.status) ? candidate.status as 'Active' | 'Pending' | 'Lapse risk' | 'Draft' : null;
    const effectiveDate = candidate.effectiveDate === undefined || candidate.effectiveDate === null || candidate.effectiveDate === '' ? null : text(candidate.effectiveDate, 10, 10);
    if (!leadId || !carrier || !product || faceAmount === null || faceAmount === undefined || monthlyPremium === undefined || annualPremium === undefined || !status || (effectiveDate && !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate))) return null;
    const writingNumber = candidate.writingNumber === undefined ? undefined : text(candidate.writingNumber, 160);
    return { type: 'policy.log', leadId, carrier, product, faceAmount, monthlyPremium, annualPremium, effectiveDate, status, ...(writingNumber !== undefined && writingNumber !== null ? { writingNumber } : {}), lapseRisk: candidate.lapseRisk === true };
  }
  if (candidate.type === 'policy.update') {
    const correction = policyCorrection(candidate);
    return correction ? { type: 'policy.update', ...correction } : null;
  }
  if (candidate.type === 'presence.set') {
    return typeof candidate.status === 'string' && presenceStatuses.has(candidate.status) ? { type: 'presence.set', status: candidate.status as 'AVAILABLE' | 'BREAK' | 'OFF' } : null;
  }
  if (candidate.type === 'message.draft') {
    return messageDraftInput(candidate);
  }
  if (candidate.type === 'message.permission') {
    return messagePermissionInput(candidate);
  }
  if (candidate.type === 'announcement.publish') {
    const title = text(candidate.title, 180, 1);
    const body = text(candidate.body, 4_000, 1);
    const audienceRole = candidate.audienceRole === undefined || candidate.audienceRole === null || candidate.audienceRole === '' ? null : ['owner', 'admin', 'agent'].includes(String(candidate.audienceRole)) ? candidate.audienceRole as 'owner' | 'admin' | 'agent' : null;
    return title && body ? { type: 'announcement.publish', title, body, audienceRole } : null;
  }
  if (candidate.type === 'announcement.update') {
    const announcementId = id(candidate.announcementId);
    const title = text(candidate.title, 180, 1);
    const body = text(candidate.body, 4_000, 1);
    const audienceRole = candidate.audienceRole === undefined || candidate.audienceRole === null || candidate.audienceRole === '' ? null : ['owner', 'admin', 'agent'].includes(String(candidate.audienceRole)) ? candidate.audienceRole as 'owner' | 'admin' | 'agent' : null;
    return announcementId && title && body ? { type: 'announcement.update', announcementId, title, body, audienceRole } : null;
  }
  if (candidate.type === 'announcement.pin') {
    const announcementId = id(candidate.announcementId);
    return announcementId && typeof candidate.pinned === 'boolean' ? { type: 'announcement.pin', announcementId, pinned: candidate.pinned } : null;
  }
  if (candidate.type === 'announcement.archive') {
    const announcementId = id(candidate.announcementId);
    return announcementId ? { type: 'announcement.archive', announcementId } : null;
  }
  if (candidate.type === 'resource.save') {
    const resourceId = candidate.resourceId === undefined ? undefined : id(candidate.resourceId);
    const title = text(candidate.title, 180, 1);
    const category = text(candidate.category, 80, 1);
    const description = text(candidate.description, 4_000) || '';
    const resourceUrl = safeUrl(candidate.resourceUrl);
    const visibility = typeof candidate.visibility === 'string' && resourceVisibility.has(candidate.visibility) ? candidate.visibility as 'agency' | 'assigned' | 'owner' : null;
    if ((candidate.resourceId !== undefined && !resourceId) || !title || !category || resourceUrl === undefined || !visibility || typeof candidate.publish !== 'boolean') return null;
    return { type: 'resource.save', ...(resourceId ? { resourceId } : {}), title, category, description, ...(resourceUrl ? { resourceUrl } : {}), visibility, publish: candidate.publish };
  }
  if (candidate.type === 'recruit.create') {
    const input = recruitCreation(candidate);
    return input ? { type: 'recruit.create', ...input } : null;
  }
  const candidateId = id(candidate.candidateId);
  const stage = typeof candidate.stage === 'string' && candidateStages.has(candidate.stage) ? candidate.stage : null;
  return candidateId && stage ? { type: 'recruit.update', candidateId, stage } : null;
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null) as { mutation?: unknown } | null;
    const mutation = readMutation(body?.mutation);
    if (!mutation) return NextResponse.json({ ok: false, error: 'Invalid command change.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
    const identity = await requireCommandIdentity();
    await applyCommandMutation(identity, mutation);
    const snapshot = await loadCommandSnapshot(identity);
    return NextResponse.json({ ok: true, ...snapshot }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return failure(error);
  }
}
