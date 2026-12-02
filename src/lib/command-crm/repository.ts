import 'server-only';

import type { AgentAvailability, CommandAgent, CommandAnnouncement, CommandCall, CommandLead, CommandMessage, CommandMessagePermission, CommandPolicy, CommandQuote, CommandRateReference, CommandRecruit, CommandResource, CommandTimelineItem, CommandWorkspace, LeadStage } from './types';
import type { CommandIdentity } from './auth';
import { CommandAuthError } from './auth';
import { getCommandAdminClient } from './supabase';
import { canTransitionRecruitStage, recruitPipelineStage } from './recruit-input';
import { canReadAnnouncement, canReadResource } from './content-access';
import { policyMetrics } from './metrics';
import { manualQuotePreparation } from './quote-intake';
import { decodeRateReference, encodeRateReference, rateReferenceInput, rateReferenceTitle } from './rate-reference';

type Row = Record<string, unknown>;

export type CommandSnapshot = {
  workspace: CommandWorkspace;
  role: CommandIdentity['role'];
  displayName: string;
  liveData: true;
};

export type CommandMutation =
  | { type: 'lead.update'; leadId: string; stage?: LeadStage; assignedProfileId?: string | null; callbackAt?: string | null }
  | { type: 'lead.activity'; leadId: string; kind: 'note' | 'call' | 'task' | 'system'; title: string; detail: string }
  | { type: 'quote.save'; leadId: string; intake: Record<string, unknown>; notes: string; status?: 'draft' | 'intake_complete' | 'needs_review' | 'quoted' | 'submitted' | 'blocked' }
  | { type: 'policy.log'; leadId: string; carrier: string; product: string; faceAmount: number; monthlyPremium?: number | null; annualPremium?: number | null; effectiveDate?: string | null; status: 'Active' | 'Pending' | 'Lapse risk' | 'Draft'; writingNumber?: string; lapseRisk?: boolean }
  | { type: 'policy.update'; policyId: string; status: 'Active' | 'Pending' | 'Lapse risk' | 'Draft'; lapseRisk?: boolean; carrier?: string; product?: string; faceAmount?: number; monthlyPremium?: number | null; annualPremium?: number | null; effectiveDate?: string | null; writingNumber?: string | null }
  | { type: 'presence.set'; status: AgentAvailability }
  | { type: 'message.draft'; leadId: string; channel: 'sms' | 'email'; purpose: 'marketing' | 'transactional'; body: string; subject?: string }
  | { type: 'message.permission'; leadId: string; channel: 'sms' | 'email'; purpose: 'marketing' | 'transactional'; status: 'unknown' | 'granted' | 'denied' | 'do_not_contact'; source: string; evidenceRef?: string }
  | { type: 'announcement.publish'; title: string; body: string; audienceRole?: 'owner' | 'admin' | 'agent' | null }
  | { type: 'announcement.update'; announcementId: string; title: string; body: string; audienceRole?: 'owner' | 'admin' | 'agent' | null }
  | { type: 'announcement.pin'; announcementId: string; pinned: boolean }
  | { type: 'announcement.archive'; announcementId: string }
  | { type: 'resource.save'; resourceId?: string; title: string; category: string; description: string; resourceUrl?: string | null; visibility: 'agency' | 'assigned' | 'owner'; publish: boolean }
  | { type: 'rate-reference.save'; resourceId?: string; product: string; carrier?: string; source: string; effectiveDate: string; notes?: string; sourceUrl?: string | null }
  | { type: 'recruit.create'; name: string; email?: string; phone?: string; source: string }
  | { type: 'recruit.update'; candidateId: string; stage: string };

const STAGES: LeadStage[] = ['New', 'Contacted', 'Quoted', 'Appointment', 'Application', 'Closed'];
const POLICY_STATUS: Record<string, CommandPolicy['status']> = {
  active: 'Active',
  pending: 'Pending',
  lapse_risk: 'Lapse risk',
  draft: 'Draft',
};

function admin() {
  const client = getCommandAdminClient();
  if (!client) throw new CommandAuthError('CONFIGURATION');
  return client;
}

function asRows(value: unknown): Row[] {
  return Array.isArray(value) ? value as Row[] : [];
}

function asRow(value: unknown): Row | null {
  return value && typeof value === 'object' ? value as Row : null;
}

function stageFor(value: unknown): LeadStage {
  const candidate = String(value || '').trim();
  return STAGES.includes(candidate as LeadStage) ? candidate as LeadStage : 'New';
}

function iso(value: unknown) {
  const date = value ? new Date(String(value)) : null;
  return date && !Number.isNaN(date.valueOf()) ? date.toISOString() : '';
}

function displayDate(value: unknown) {
  const normalized = iso(value);
  if (!normalized) return 'Not scheduled';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(normalized));
}

function day(value: unknown) {
  const normalized = iso(value);
  return normalized ? normalized.slice(0, 10) : '';
}

function fullName(row: Row | null | undefined) {
  const name = [row?.first_name, row?.last_name].filter((part): part is string => typeof part === 'string' && Boolean(part.trim())).join(' ').trim();
  const email = typeof row?.email === 'string' ? row.email : '';
  return name || email || 'Unnamed contact';
}

function cents(value: unknown) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.round(numeric) : 0;
}

function dollars(value: unknown) {
  return cents(value) / 100;
}

function statusForPolicy(value: unknown): CommandPolicy['status'] {
  return POLICY_STATUS[String(value || '').toLowerCase()] || 'Draft';
}

function availability(value: unknown): AgentAvailability {
  const raw = String(value || '').toUpperCase();
  return raw === 'AVAILABLE' ? 'AVAILABLE' : raw === 'BREAK' || raw === 'BUSY' || raw === 'WRAP_UP' ? 'BREAK' : 'OFF';
}

function leadProfileValue(profile: Row | undefined, key: string) {
  const value = profile?.[key];
  return typeof value === 'string' || typeof value === 'number' ? value : undefined;
}

function uuidList(values: unknown[]) {
  return [...new Set(values.filter((value): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)))];
}

async function must<T>(query: PromiseLike<{ data: T | null; error: { message: string } | null }>) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

async function commandLeadScope(identity: CommandIdentity, leadId: string) {
  if (!identity.workspaceId) throw new CommandAuthError('SETUP_REQUIRED');
  const client = admin();
  const assignment = asRow(await must(client
    .from('command_lead_assignments')
    .select('*')
    .eq('agency_id', identity.agencyId)
    .eq('workspace_id', identity.workspaceId)
    .eq('contact_id', leadId)
    .maybeSingle()));
  if (!assignment) throw new CommandAuthError('FORBIDDEN');
  if (identity.role !== 'owner' && assignment.agent_profile_id !== identity.profileId) throw new CommandAuthError('FORBIDDEN');
  return assignment;
}

async function commandPolicyScope(identity: CommandIdentity, policyId: string) {
  if (!identity.workspaceId) throw new CommandAuthError('SETUP_REQUIRED');
  const policy = asRow(await must(admin().from('policy_records').select('*').eq('id', policyId).eq('agency_id', identity.agencyId).eq('workspace_id', identity.workspaceId).maybeSingle()));
  if (!policy || (identity.role !== 'owner' && (!identity.profileId || String(policy.agent_profile_id || '') !== identity.profileId))) throw new CommandAuthError('FORBIDDEN');
  return policy;
}

function minuteDate(value: string | null | undefined) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? null : parsed.toISOString();
}

/**
 * Hydrates Command UI from relational rows. A service role does the server
 * joins, but scope is established from the authenticated Supabase user and
 * mirrored by assignment RLS in migration 0008.
 */
export async function loadCommandSnapshot(identity: CommandIdentity): Promise<CommandSnapshot> {
  if (!identity.workspaceId) throw new CommandAuthError('SETUP_REQUIRED');
  const client = admin();
  const isOwner = identity.role === 'owner';

  let assignmentQuery = client
    .from('command_lead_assignments')
    .select('*')
    .eq('agency_id', identity.agencyId)
    .eq('workspace_id', identity.workspaceId);
  if (!isOwner) assignmentQuery = assignmentQuery.eq('agent_profile_id', identity.profileId || '__missing_profile__');
  const assignments = asRows(await must(assignmentQuery));
  const contactIds = uuidList(assignments.map((row) => row.contact_id));

  // A reassigned lead must disappear from the former agent's operational
  // record, notes, tasks, and calls. Their policy ledger remains visible in
  // Book of Business, with only the minimum client display data projected by
  // this server-authorized snapshot.
  let policyQuery = client
    .from('policy_records')
    .select('*')
    .eq('agency_id', identity.agencyId)
    .eq('workspace_id', identity.workspaceId);
  if (!isOwner) policyQuery = policyQuery.eq('agent_profile_id', identity.profileId || '__missing_profile__');
  const policies = asRows(await must(policyQuery));
  const policyContactIds = uuidList(policies.map((row) => row.contact_id));
  const visibleContactIds = [...new Set([...contactIds, ...policyContactIds])];

  const [contactsRaw, profilesRaw, presenceRaw, quotesRaw, recruitingRaw, announcementsRaw, resourcesRaw, resourceAssignmentsRaw] = await Promise.all([
    visibleContactIds.length ? must(client.from('contacts').select('*').eq('workspace_id', identity.workspaceId).in('id', visibleContactIds)) : Promise.resolve([]),
    isOwner
      ? must(client.from('agent_profiles').select('*').eq('agency_id', identity.agencyId))
      : identity.profileId ? must(client.from('agent_profiles').select('*').eq('id', identity.profileId)) : Promise.resolve([]),
    isOwner
      ? must(client.from('agent_presence').select('*').eq('agency_id', identity.agencyId))
      : identity.profileId ? must(client.from('agent_presence').select('*').eq('agency_id', identity.agencyId).eq('agent_profile_id', identity.profileId)) : Promise.resolve([]),
    contactIds.length ? must(client.from('quote_workspaces').select('*').eq('agency_id', identity.agencyId).eq('workspace_id', identity.workspaceId).in('contact_id', contactIds)) : Promise.resolve([]),
    isOwner ? must(client.from('recruiting_candidates').select('*').eq('agency_id', identity.agencyId).order('updated_at', { ascending: false })) : Promise.resolve([]),
    must(client.from('announcements').select('*').eq('agency_id', identity.agencyId).is('archived_at', null).order('published_at', { ascending: false })),
    must(client.from('resource_library').select('*').eq('agency_id', identity.agencyId).is('archived_at', null).order('published_at', { ascending: false })),
    identity.profileId ? must(client.from('resource_assignments').select('*').eq('agency_id', identity.agencyId).eq('agent_profile_id', identity.profileId)) : Promise.resolve([]),
  ]);

  const contacts = asRows(contactsRaw);
  const profiles = asRows(profilesRaw);
  const presence = asRows(presenceRaw);
  const quotes = asRows(quotesRaw);
  const recruiting = asRows(recruitingRaw);
  const announcements = asRows(announcementsRaw);
  const resources = asRows(resourcesRaw);
  const resourceAssignments = asRows(resourceAssignmentsRaw);

  const assignedProfileIds = uuidList(assignments.map((row) => row.agent_profile_id));

  const [opportunitiesRaw, tasksRaw, activitiesRaw, permissionsRaw, profilesForLeadsRaw, callsRaw, messagesRaw] = await Promise.all([
    contactIds.length ? must(client.from('opportunities').select('*').eq('workspace_id', identity.workspaceId).in('contact_id', contactIds).order('updated_at', { ascending: false })) : Promise.resolve([]),
    contactIds.length ? must(client.from('follow_up_tasks').select('*').eq('workspace_id', identity.workspaceId).in('contact_id', contactIds).order('due_at', { ascending: true })) : Promise.resolve([]),
    contactIds.length ? must(client.from('activity_events').select('*').eq('workspace_id', identity.workspaceId).in('contact_id', contactIds).order('created_at', { ascending: false }).limit(500)) : Promise.resolve([]),
    contactIds.length ? must(client.from('contact_permissions').select('*').eq('workspace_id', identity.workspaceId).in('contact_id', contactIds)) : Promise.resolve([]),
    assignedProfileIds.length ? must(client.from('agent_profiles').select('*').eq('agency_id', identity.agencyId).in('id', assignedProfileIds)) : Promise.resolve([]),
    contactIds.length ? must(client.from('call_events').select('*').eq('agency_id', identity.agencyId).in('contact_id', contactIds).order('created_at', { ascending: false }).limit(200)) : Promise.resolve([]),
    contactIds.length ? must(client.from('messages').select('*').eq('workspace_id', identity.workspaceId).in('contact_id', contactIds).order('created_at', { ascending: true }).limit(500)) : Promise.resolve([]),
  ]);
  const opportunities = asRows(opportunitiesRaw);
  const tasks = asRows(tasksRaw);
  const activities = asRows(activitiesRaw);
  const permissions = asRows(permissionsRaw);
  const calls = asRows(callsRaw);
  const messages = asRows(messagesRaw);

  const contactById = new Map(contacts.map((row) => [String(row.id), row]));
  const assignmentByContact = new Map(assignments.map((row) => [String(row.contact_id), row]));
  const opportunityByContact = new Map<string, Row>();
  opportunities.forEach((row) => { if (!opportunityByContact.has(String(row.contact_id))) opportunityByContact.set(String(row.contact_id), row); });
  const taskByContact = new Map<string, Row>();
  tasks.forEach((row) => { if (!taskByContact.has(String(row.contact_id))) taskByContact.set(String(row.contact_id), row); });
  const profileById = new Map([...profiles, ...asRows(profilesForLeadsRaw)].map((row) => [String(row.id), row]));
  const leadProfileByContact = new Map(assignments.map((row) => [String(row.contact_id), asRow(row.lead_profile) || {}]));
  const permissionByContact = new Map(permissions.map((row) => [String(row.contact_id), row]));

  const leads: CommandLead[] = contacts.filter((contact) => assignmentByContact.has(String(contact.id))).map((contact) => {
    const id = String(contact.id);
    const assignment = assignmentByContact.get(id);
    const profile = leadProfileByContact.get(id);
    const agent = assignment ? profileById.get(String(assignment.agent_profile_id)) : null;
    const opportunity = opportunityByContact.get(id);
    const task = taskByContact.get(id);
    const permission = permissionByContact.get(id);
    const age = Number(leadProfileValue(profile, 'age') || 0);
    return {
      id,
      name: fullName(contact),
      phone: String(contact.phone || 'No phone'),
      email: String(contact.email || ''),
      state: String(leadProfileValue(profile, 'state_or_region') || ''),
      age: Number.isFinite(age) ? age : 0,
      source: String(assignment?.source_ad_set || assignment?.source_campaign || assignment?.source || leadProfileValue(profile, 'source_label') || contact.source || 'Unknown'),
      stage: stageFor(opportunity?.stage),
      assignedTo: agent ? fullName(agent) : 'Unassigned',
      ...(typeof assignment?.agent_profile_id === 'string' ? { assignedProfileId: assignment.agent_profile_id } : {}),
      score: Number(leadProfileValue(profile, 'lead_score') || 0),
      consent: permission?.status === 'granted' ? 'Documented' : 'Needs review',
      callbackAt: displayDate(task?.due_at || contact.next_follow_up),
      ...(iso(task?.due_at || contact.next_follow_up) ? { callbackDueAt: iso(task?.due_at || contact.next_follow_up) || undefined } : {}),
      lastActivity: displayDate(opportunity?.updated_at || contact.updated_at || contact.created_at),
      tags: Array.isArray(contact.tags) ? contact.tags.map(String) : [],
    };
  });

  const timeline: CommandTimelineItem[] = activities.map((row) => ({
    id: String(row.id),
    leadId: String(row.contact_id || ''),
    kind: row.kind === 'call' ? 'call' : row.kind === 'sms' ? 'text' : row.kind === 'system' ? 'disposition' : 'note',
    title: String(row.kind || 'activity').replace(/^./, (letter) => letter.toUpperCase()),
    detail: String(row.body || ''),
    at: displayDate(row.created_at),
  }));

  const messageRows: CommandMessage[] = messages.map((row) => ({
    id: String(row.id), leadId: String(row.contact_id || ''), body: String(row.body || ''), at: displayDate(row.created_at),
    direction: row.direction === 'inbound' ? 'inbound' : 'outbound', channel: row.channel === 'email' ? 'Email' : 'SMS',
    status: row.status === 'draft' ? 'Draft' : row.status === 'blocked' ? 'Blocked' : 'Received',
  }));
  const messagePermissions: CommandMessagePermission[] = permissions.map((row) => ({
    leadId: String(row.contact_id || ''), channel: row.channel === 'email' ? 'Email' : 'SMS', purpose: row.purpose === 'transactional' ? 'Transactional' : 'Marketing',
    status: row.status === 'granted' ? 'Documented' : row.status === 'denied' ? 'Denied' : row.status === 'do_not_contact' ? 'Do not contact' : 'Unknown',
    source: String(row.source || 'Not recorded'), capturedAt: displayDate(row.captured_at || row.updated_at || row.created_at),
  }));

  const quoteRows: CommandQuote[] = quotes.map((row) => {
    const intake = asRow(row.intake) || {};
    const contact = contactById.get(String(row.contact_id));
    return {
      id: String(row.id),
      leadId: String(row.contact_id),
      leadName: fullName(contact),
      carrier: String(intake.carrier || 'Manual carrier entry required'),
      product: intake.product === 'Term' ? 'Term' : 'Final Expense',
      tier: String(intake.tier || 'Manual review'),
      faceAmount: Number(intake.faceAmount || 0),
      // No client-side rate calculation: a zero here means manual entry,
      // never a quoted premium.
      monthlyPremium: Number(intake.monthlyPremium || 0),
      createdAt: displayDate(row.updated_at || row.created_at),
    };
  });

  const book: CommandPolicy[] = policies.map((row) => {
    const contact = contactById.get(String(row.contact_id));
    return {
      id: String(row.id),
      leadId: String(row.contact_id),
      client: fullName(contact),
      carrier: String(row.carrier_name || 'Manual carrier entry required'),
      product: String(row.product_name || 'Final Expense'),
      faceAmount: dollars(row.face_amount_cents),
      premium: dollars(row.monthly_premium_cents),
      annualPremium: dollars(row.annualized_premium_cents),
      effectiveDate: day(row.effective_date),
      status: statusForPolicy(row.status),
      draftDate: day(row.written_at || row.created_at),
      writingNumber: String(row.source_reference || ''),
      lapseRisk: Boolean(row.lapse_risk),
    };
  });

  const agents: CommandAgent[] = profiles.map((profile) => {
    const profilePolicies = book.filter((policy) => {
      const policyRow = policies.find((row) => String(row.id) === policy.id);
      return policyRow?.agent_profile_id === profile.id;
    });
    const profilePresence = presence.find((row) => String(row.agent_profile_id) === String(profile.id));
    const metrics = policyMetrics(profilePolicies);
    return {
      id: String(profile.id),
      name: fullName(profile),
      contractLevel: String(profile.onboarding_status || 'Agent'),
      availability: availability(profilePresence?.status),
      weekAP: metrics.weekAP,
      monthAP: metrics.monthAP,
      policies: metrics.policies,
      calls: calls.filter((call) => String(call.agent_profile_id || '') === String(profile.id)).length,
    };
  });

  const recruits: CommandRecruit[] = recruiting.map((row) => ({
    id: String(row.id),
    name: String(row.full_name || 'Unnamed candidate'),
    email: String(row.email || ''),
    phone: String(row.phone || ''),
    stage: recruitPipelineStage(row.stage),
    owner: fullName(profileById.get(String(row.owner_profile_id))),
    updatedAt: displayDate(row.updated_at || row.created_at),
  }));

  const visibleAnnouncements = announcements.filter((row) => canReadAnnouncement(row, identity.role));
  const announcementRows: CommandAnnouncement[] = visibleAnnouncements.map((row) => ({
    id: String(row.id),
    title: String(row.title),
    body: String(row.body),
    author: 'Upline Command',
    createdAt: displayDate(row.published_at || row.created_at),
    pinned: Boolean(row.pinned),
  }));

  const assignedResourceIds = new Set(resourceAssignments.map((row) => String(row.resource_id)));
  const resourceRows: CommandResource[] = resources
    .filter((row) => canReadResource(row, identity.role, assignedResourceIds))
    .map((row) => ({
      id: String(row.id),
      title: String(row.title),
      category: String(row.category),
      summary: String(row.description || ''),
      asOf: displayDate(row.published_at || row.updated_at || row.created_at),
      access: row.visibility === 'assigned' ? 'Assigned' : row.visibility === 'owner' ? 'Owner' : 'Agency',
      visibility: row.visibility === 'assigned' ? 'assigned' : row.visibility === 'owner' ? 'owner' : 'agency',
      ...(typeof row.resource_url === 'string' && row.resource_url ? { sourceUrl: row.resource_url } : {}),
    }));

  const rateReferences: CommandRateReference[] = resources.map((row) => {
    const reference = decodeRateReference(row.description);
    if (!reference) return null;
    return { id: String(row.id), product: reference.product, carrier: reference.carrier, source: reference.source, effectiveDate: reference.effectiveDate, notes: reference.notes, ...(typeof row.resource_url === 'string' && row.resource_url ? { sourceUrl: row.resource_url } : {}), updatedAt: displayDate(row.updated_at || row.created_at) };
  }).filter((reference): reference is CommandRateReference => Boolean(reference));

  const callRows: CommandCall[] = calls.map((row) => {
    const contact = contactById.get(String(row.contact_id));
    const startedAt = iso(row.started_at);
    const endedAt = iso(row.ended_at);
    return {
      id: String(row.id),
      leadId: String(row.contact_id || ''),
      leadName: fullName(contact),
      direction: row.direction === 'inbound' ? 'Inbound' : 'Outbound',
      disposition: String(row.disposition || row.status || 'Queued'),
      at: displayDate(row.started_at || row.created_at),
      duration: startedAt && endedAt ? `${Math.max(0, Math.round((new Date(endedAt).valueOf() - new Date(startedAt).valueOf()) / 1000))}s` : '—',
      note: String(row.transcript_summary || 'No call note recorded.'),
    };
  });

  const ownPresence = presence.find((row) => String(row.agent_profile_id) === String(identity.profileId));
  return {
    role: identity.role,
    displayName: identity.displayName,
    liveData: true,
    workspace: {
      leads,
      timeline,
      policies: book,
      quotes: quoteRows,
      messages: messageRows,
      messagePermissions,
      calls: callRows,
      agents,
      recruits,
      announcements: announcementRows,
      resources: resourceRows,
      rateReferences,
      templates: [],
      availability: availability(ownPresence?.status),
      dialerLines: [{ line: 1, state: 'Ready' }, { line: 2, state: 'Ready' }, { line: 3, state: 'Ready' }],
    },
  };
}

async function updateLead(identity: CommandIdentity, mutation: Extract<CommandMutation, { type: 'lead.update' }>) {
  const client = admin();
  const assignment = await commandLeadScope(identity, mutation.leadId);
  if (mutation.assignedProfileId !== undefined) {
    if (identity.role !== 'owner') throw new CommandAuthError('FORBIDDEN');
    const target = mutation.assignedProfileId || null;
    await must(client.from('command_lead_assignments').update({
      agent_profile_id: target,
      assigned_by: target ? identity.userId : null,
      assigned_at: target ? new Date().toISOString() : null,
    }).eq('id', assignment.id));
  }
  if (mutation.stage) {
    const existing = asRow(await must(client.from('opportunities').select('*').eq('workspace_id', identity.workspaceId).eq('contact_id', mutation.leadId).order('created_at', { ascending: true }).limit(1).maybeSingle()));
    if (existing) {
      await must(client.from('opportunities').update({ stage: mutation.stage }).eq('id', existing.id));
    } else {
      const created = asRow(await must(client
        .from('opportunities')
        .insert({ workspace_id: identity.workspaceId, contact_id: mutation.leadId, stage: mutation.stage, title: 'Final expense lead' })
        .select('*')
        .single()));
      if (!created?.id) throw new Error('Opportunity creation did not return an id.');
      // Migration 0008 permits this null → UUID link exactly once; it is how
      // intake and later lead-stage edits preserve one canonical pipeline row.
      await must(client.from('command_lead_assignments').update({ opportunity_id: created.id }).eq('id', assignment.id));
    }
    await must(client.from('activity_events').insert({ workspace_id: identity.workspaceId, contact_id: mutation.leadId, kind: 'system', body: `Pipeline stage updated to ${mutation.stage}.`, created_by: identity.userId, created_by_label: identity.displayName }));
  }
  if (mutation.callbackAt !== undefined) {
    const dueAt = minuteDate(mutation.callbackAt);
    const existingTask = asRow(await must(client.from('follow_up_tasks').select('*').eq('workspace_id', identity.workspaceId).eq('contact_id', mutation.leadId).eq('title', 'Lead callback').eq('status', 'open').order('due_at', { ascending: true }).limit(1).maybeSingle()));
    if (existingTask) await must(client.from('follow_up_tasks').update(dueAt ? { due_at: dueAt } : { status: 'cancelled' }).eq('id', existingTask.id));
    else if (dueAt) await must(client.from('follow_up_tasks').insert({ workspace_id: identity.workspaceId, contact_id: mutation.leadId, title: 'Lead callback', due_at: dueAt, priority: 'normal' }));
  }
}

async function addActivity(identity: CommandIdentity, mutation: Extract<CommandMutation, { type: 'lead.activity' }>) {
  if (!mutation.detail.trim()) return;
  await commandLeadScope(identity, mutation.leadId);
  await must(admin().from('activity_events').insert({
    workspace_id: identity.workspaceId,
    contact_id: mutation.leadId,
    kind: mutation.kind,
    body: `${mutation.title.trim()}: ${mutation.detail.trim()}`,
    created_by: identity.userId,
    created_by_label: identity.displayName,
  }));
}

async function saveQuote(identity: CommandIdentity, mutation: Extract<CommandMutation, { type: 'quote.save' }>) {
  const assignment = await commandLeadScope(identity, mutation.leadId);
  const intake = manualQuotePreparation(mutation.intake);
  await must(admin().from('quote_workspaces').insert({
    agency_id: identity.agencyId,
    workspace_id: identity.workspaceId,
    contact_id: mutation.leadId,
    agent_profile_id: identity.profileId || assignment.agent_profile_id || null,
    status: mutation.status || 'needs_review',
    intake,
    recommendation_notes: mutation.notes.trim(),
    created_by: identity.userId,
  }));
  await must(admin().from('activity_events').insert({ workspace_id: identity.workspaceId, contact_id: mutation.leadId, kind: 'note', body: 'Quote preparation saved. Premium must be entered from approved carrier/rater data.', created_by: identity.userId, created_by_label: identity.displayName }));
}

async function logPolicy(identity: CommandIdentity, mutation: Extract<CommandMutation, { type: 'policy.log' }>) {
  const assignment = await commandLeadScope(identity, mutation.leadId);
  const writingAgentId = identity.profileId || assignment.agent_profile_id;
  if (!writingAgentId) throw new CommandAuthError('SETUP_REQUIRED');
  const faceAmount = Math.max(0, Number(mutation.faceAmount || 0));
  const monthly = mutation.monthlyPremium == null ? null : Math.max(0, Number(mutation.monthlyPremium));
  const annual = mutation.annualPremium == null ? (monthly == null ? null : monthly * 12) : Math.max(0, Number(mutation.annualPremium));
  await must(admin().from('policy_records').insert({
    agency_id: identity.agencyId,
    workspace_id: identity.workspaceId,
    contact_id: mutation.leadId,
    agent_profile_id: writingAgentId,
    carrier_name: mutation.carrier.trim(),
    product_name: mutation.product.trim(),
    face_amount_cents: Math.round(faceAmount * 100),
    monthly_premium_cents: monthly == null ? null : Math.round(monthly * 100),
    annualized_premium_cents: annual == null ? null : Math.round(annual * 100),
    effective_date: mutation.effectiveDate || null,
    written_at: new Date().toISOString(),
    status: mutation.status === 'Lapse risk' ? 'lapse_risk' : mutation.status.toLowerCase(),
    source_reference: mutation.writingNumber?.trim() || null,
    lapse_risk: Boolean(mutation.lapseRisk),
    created_by: identity.userId,
  }));
  await must(admin().from('activity_events').insert({ workspace_id: identity.workspaceId, contact_id: mutation.leadId, kind: 'system', body: `Policy logged: ${mutation.carrier.trim()} · ${mutation.product.trim()}.`, created_by: identity.userId, created_by_label: identity.displayName }));
}

async function updatePolicy(identity: CommandIdentity, mutation: Extract<CommandMutation, { type: 'policy.update' }>) {
  const policy = await commandPolicyScope(identity, mutation.policyId);
  const lapseRisk = mutation.status === 'Lapse risk' || Boolean(mutation.lapseRisk);
  const values: Record<string, unknown> = { status: mutation.status === 'Lapse risk' ? 'lapse_risk' : mutation.status.toLowerCase(), lapse_risk: lapseRisk };
  if (mutation.carrier !== undefined) values.carrier_name = mutation.carrier.trim();
  if (mutation.product !== undefined) values.product_name = mutation.product.trim();
  if (mutation.faceAmount !== undefined) values.face_amount_cents = Math.round(mutation.faceAmount * 100);
  if (mutation.monthlyPremium !== undefined) values.monthly_premium_cents = mutation.monthlyPremium == null ? null : Math.round(mutation.monthlyPremium * 100);
  if (mutation.annualPremium !== undefined) values.annualized_premium_cents = mutation.annualPremium == null ? null : Math.round(mutation.annualPremium * 100);
  if (mutation.effectiveDate !== undefined) values.effective_date = mutation.effectiveDate;
  if (mutation.writingNumber !== undefined) values.source_reference = mutation.writingNumber?.trim() || null;
  await must(admin().from('policy_records').update(values).eq('id', mutation.policyId).eq('agency_id', identity.agencyId).eq('workspace_id', identity.workspaceId));
  const correction = mutation.carrier !== undefined || mutation.product !== undefined || mutation.faceAmount !== undefined || mutation.monthlyPremium !== undefined || mutation.annualPremium !== undefined || mutation.effectiveDate !== undefined || mutation.writingNumber !== undefined;
  await must(admin().from('activity_events').insert({ workspace_id: identity.workspaceId, contact_id: String(policy.contact_id), kind: 'system', body: correction ? `Policy record corrected; status is ${mutation.status}.` : `Policy status updated to ${mutation.status}.`, created_by: identity.userId, created_by_label: identity.displayName }));
}

async function setPresence(identity: CommandIdentity, status: AgentAvailability) {
  if (!identity.profileId) throw new CommandAuthError('SETUP_REQUIRED');
  const mapped = status === 'AVAILABLE' ? 'available' : status === 'BREAK' ? 'wrap_up' : 'offline';
  await must(admin().from('agent_presence').upsert({ agency_id: identity.agencyId, agent_profile_id: identity.profileId, status: mapped, updated_at: new Date().toISOString() }, { onConflict: 'agency_id,agent_profile_id' }));
}

async function saveMessageDraft(identity: CommandIdentity, mutation: Extract<CommandMutation, { type: 'message.draft' }>) {
  await commandLeadScope(identity, mutation.leadId);
  const client = admin();
  const contact = asRow(await must(client.from('contacts').select('id,phone,email').eq('workspace_id', identity.workspaceId).eq('id', mutation.leadId).maybeSingle()));
  if (!contact || (mutation.channel === 'sms' && !contact.phone) || (mutation.channel === 'email' && !contact.email)) throw new CommandAuthError('FORBIDDEN');
  const existing = asRow(await must(client.from('message_threads').select('id').eq('workspace_id', identity.workspaceId).eq('contact_id', mutation.leadId).eq('channel', mutation.channel).order('updated_at', { ascending: false }).limit(1).maybeSingle()));
  const thread = existing || asRow(await must(client.from('message_threads').insert({ workspace_id: identity.workspaceId, contact_id: mutation.leadId, channel: mutation.channel, provider_account_ref: 'delivery-disabled', owned_destination: 'delivery-disabled', subject: mutation.subject || null, paused_outreach: false }).select('id').single()));
  if (!thread?.id) throw new Error('Message draft thread creation did not return an id.');
  const now = new Date().toISOString();
  await must(client.from('messages').insert({ workspace_id: identity.workspaceId, thread_id: thread.id, contact_id: mutation.leadId, channel: mutation.channel, direction: 'outbound', purpose: mutation.purpose, status: 'draft', body: mutation.body, subject: mutation.subject || null }));
  await must(client.from('message_threads').update({ last_message_at: now, updated_at: now }).eq('id', thread.id).eq('workspace_id', identity.workspaceId));
  await must(client.from('activity_events').insert({ workspace_id: identity.workspaceId, contact_id: mutation.leadId, kind: mutation.channel === 'sms' ? 'sms' : 'email', body: 'Stored ' + mutation.channel.toUpperCase() + ' draft. Delivery is disabled.', created_by: identity.userId, created_by_label: identity.displayName }));
}

async function saveMessagePermission(identity: CommandIdentity, mutation: Extract<CommandMutation, { type: 'message.permission' }>) {
  await commandLeadScope(identity, mutation.leadId);
  const client = admin(); const now = new Date().toISOString();
  await must(client.from('contact_permissions').upsert({ workspace_id: identity.workspaceId, contact_id: mutation.leadId, channel: mutation.channel, purpose: mutation.purpose, status: mutation.status, source: mutation.source, evidence_ref: mutation.evidenceRef || null, captured_at: now, updated_at: now }, { onConflict: 'workspace_id,contact_id,channel,purpose' }));
  if (mutation.status === 'do_not_contact') await must(client.from('message_threads').update({ paused_outreach: true, updated_at: now }).eq('workspace_id', identity.workspaceId).eq('contact_id', mutation.leadId).eq('channel', mutation.channel));
  await must(client.from('activity_events').insert({ workspace_id: identity.workspaceId, contact_id: mutation.leadId, kind: 'permission', body: mutation.channel.toUpperCase() + ' ' + mutation.purpose + ' permission recorded as ' + mutation.status + '.', created_by: identity.userId, created_by_label: identity.displayName }));
}

async function mutateOwnerContent(identity: CommandIdentity, mutation: Extract<CommandMutation, { type: 'announcement.publish' | 'announcement.update' | 'announcement.pin' | 'announcement.archive' | 'resource.save' | 'rate-reference.save' | 'recruit.create' | 'recruit.update' }>) {
  if (identity.role !== 'owner') throw new CommandAuthError('FORBIDDEN');
  const client = admin();
  if (mutation.type === 'announcement.publish') {
    await must(client.from('announcements').insert({ agency_id: identity.agencyId, title: mutation.title.trim(), body: mutation.body.trim(), audience_role: mutation.audienceRole || null, published_at: new Date().toISOString(), created_by: identity.userId }));
    return;
  }
  if (mutation.type === 'announcement.update') {
    await must(client.from('announcements').update({ title: mutation.title.trim(), body: mutation.body.trim(), audience_role: mutation.audienceRole || null }).eq('id', mutation.announcementId).eq('agency_id', identity.agencyId).is('archived_at', null));
    return;
  }
  if (mutation.type === 'announcement.pin') {
    await must(client.from('announcements').update({ pinned: mutation.pinned }).eq('id', mutation.announcementId).eq('agency_id', identity.agencyId));
    return;
  }
  if (mutation.type === 'announcement.archive') {
    await must(client.from('announcements').update({ archived_at: new Date().toISOString(), pinned: false }).eq('id', mutation.announcementId).eq('agency_id', identity.agencyId).is('archived_at', null));
    return;
  }
  if (mutation.type === 'rate-reference.save') {
    const reference = rateReferenceInput(mutation);
    if (!reference) throw new CommandAuthError('FORBIDDEN');
    const values = { agency_id: identity.agencyId, title: rateReferenceTitle(reference), category: 'Approved rate reference', description: encodeRateReference(reference), resource_url: mutation.sourceUrl?.trim() || null, visibility: 'owner' as const, published_at: new Date().toISOString(), created_by: identity.userId };
    if (mutation.resourceId) await must(client.from('resource_library').update(values).eq('id', mutation.resourceId).eq('agency_id', identity.agencyId));
    else await must(client.from('resource_library').insert(values));
    return;
  }
  if (mutation.type === 'resource.save') {
    const values = { agency_id: identity.agencyId, title: mutation.title.trim(), category: mutation.category.trim() || 'general', description: mutation.description.trim(), resource_url: mutation.resourceUrl?.trim() || null, visibility: mutation.visibility, published_at: mutation.publish ? new Date().toISOString() : null, created_by: identity.userId };
    if (mutation.resourceId) await must(client.from('resource_library').update(values).eq('id', mutation.resourceId).eq('agency_id', identity.agencyId));
    else await must(client.from('resource_library').insert(values));
    return;
  }
  if (mutation.type === 'recruit.create') {
    await must(client.from('recruiting_candidates').insert({
      agency_id: identity.agencyId,
      full_name: mutation.name.trim(),
      email: mutation.email?.trim() || null,
      phone: mutation.phone?.trim() || null,
      source: mutation.source.trim(),
      stage: 'new',
      owner_profile_id: identity.profileId || null,
      created_by: identity.userId,
    }));
    return;
  }
  const candidate = asRow(await must(client.from('recruiting_candidates').select('id,stage').eq('id', mutation.candidateId).eq('agency_id', identity.agencyId).maybeSingle()));
  if (!candidate || !canTransitionRecruitStage(candidate.stage, mutation.stage)) throw new CommandAuthError('FORBIDDEN');
  await must(client.from('recruiting_candidates').update({ stage: mutation.stage }).eq('id', mutation.candidateId).eq('agency_id', identity.agencyId));
}

export async function applyCommandMutation(identity: CommandIdentity, mutation: CommandMutation) {
  switch (mutation.type) {
    case 'lead.update': return updateLead(identity, mutation);
    case 'lead.activity': return addActivity(identity, mutation);
    case 'quote.save': return saveQuote(identity, mutation);
    case 'policy.log': return logPolicy(identity, mutation);
    case 'policy.update': return updatePolicy(identity, mutation);
    case 'presence.set': return setPresence(identity, mutation.status);
    case 'message.draft': return saveMessageDraft(identity, mutation);
    case 'message.permission': return saveMessagePermission(identity, mutation);
    case 'announcement.publish':
    case 'announcement.update':
    case 'announcement.pin':
    case 'announcement.archive':
    case 'resource.save':
    case 'rate-reference.save':
    case 'recruit.create':
    case 'recruit.update': return mutateOwnerContent(identity, mutation);
  }
}
