import 'server-only';
import type { CommandIdentity } from '../auth';
import type { AdminClient } from './session';

/**
 * True when this identity may see the lead: owners see their workspace;
 * agents only leads assigned to them or in a dial list assigned to them.
 */
export async function canAccessLead(admin: AdminClient, identity: CommandIdentity, contactId: string): Promise<boolean> {
  if (!identity.workspaceId) return false;
  const { data: contact } = await admin.from('contacts').select('id').eq('workspace_id', identity.workspaceId).eq('id', contactId).maybeSingle();
  if (!contact) return false;
  if (identity.role === 'owner') return true;
  if (!identity.profileId) return false;
  const [{ data: assigned }, { data: lists }] = await Promise.all([
    admin.from('command_lead_assignments').select('contact_id').eq('workspace_id', identity.workspaceId).eq('contact_id', contactId).eq('agent_profile_id', identity.profileId).limit(1),
    admin.from('dial_list_agents').select('dial_list_id').eq('agent_profile_id', identity.profileId),
  ]);
  if ((assigned || []).length) return true;
  const listIds = ((lists || []) as Array<{ dial_list_id: string }>).map((x) => x.dial_list_id);
  if (!listIds.length) return false;
  const { data: inList } = await admin.from('dial_list_entries').select('id').eq('workspace_id', identity.workspaceId).eq('contact_id', contactId).in('dial_list_id', listIds).limit(1);
  return Boolean((inList || []).length);
}
