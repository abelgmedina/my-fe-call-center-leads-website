import 'server-only';

import { CommandAuthError } from './auth';
import type { NormalizedCommandLead } from './intake-normalize';
import { getCommandAdminClient } from './supabase';

export {
  CommandIntakeValidationError,
  normalizeCommandLead,
  recordFromSheetRow,
} from './intake-normalize';
export type { CommandIntakeSource, NormalizedCommandLead } from './intake-normalize';

/** Persists a pre-validated intake projection through the server-only RPC. */
export async function persistCommandLead(workspaceId: string, lead: NormalizedCommandLead) {
  const admin = getCommandAdminClient();
  if (!admin) throw new CommandAuthError('CONFIGURATION');
  const { data, error } = await admin.rpc('command_ingest_lead', {
    p_workspace_id: workspaceId,
    p_source: lead.source,
    p_external_event_id: lead.externalEventId,
    p_phone_e164: lead.phoneE164,
    p_first_name: lead.firstName,
    p_last_name: lead.lastName,
    p_email: lead.email,
    p_source_ad_set: lead.sourceAdSet,
    p_source_campaign: lead.sourceCampaign,
    p_source_created_at: lead.sourceCreatedAt,
    p_lead_profile: lead.leadProfile,
  });
  if (error) throw new Error('Command intake could not be saved.');
  return data as { status?: string; event_id?: string; contact_id?: string; assignment_id?: string; opportunity_id?: string } | null;
}

/** Resolves only the explicitly configured Upline agency Command workspace. */
export async function commandWorkspaceForUplineAgency() {
  const admin = getCommandAdminClient();
  if (!admin) throw new CommandAuthError('CONFIGURATION');
  const { data: agency, error: agencyError } = await admin
    .from('agencies')
    .select('id')
    .eq('slug', 'upline-agent')
    .maybeSingle();
  if (agencyError || !agency?.id) throw new CommandAuthError('SETUP_REQUIRED');
  const { data: workspaces, error: workspaceError } = await admin
    .from('agency_workspaces')
    .select('workspace_id')
    .eq('agency_id', agency.id);
  if (workspaceError || !workspaces || workspaces.length !== 1 || !workspaces[0]?.workspace_id) {
    throw new CommandAuthError('SETUP_REQUIRED');
  }
  return workspaces[0].workspace_id as string;
}
