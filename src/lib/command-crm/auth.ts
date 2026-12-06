import 'server-only';

import { getCommandAdminClient, createCommandServerClient } from './supabase';

export type CommandRole = 'owner' | 'admin' | 'agent';

export type CommandIdentity = {
  userId: string;
  email: string | null;
  agencyId: string;
  workspaceId: string | null;
  profileId: string | null;
  role: CommandRole;
  displayName: string;
};

export class CommandAuthError extends Error {
  constructor(public readonly code: 'UNAUTHENTICATED' | 'CONFIGURATION' | 'SETUP_REQUIRED' | 'FORBIDDEN') {
    super(code);
    this.name = 'CommandAuthError';
  }
}

type MembershipRow = { agency_id: string; role: string; disabled: boolean };
type ProfileRow = { id: string; first_name: string | null; last_name: string | null; email: string | null };
const COMMAND_AGENCY_SLUG = 'upline-agent';

function commandRole(value: string): CommandRole {
  if (value === 'owner') return 'owner';
  if (value === 'admin') return 'admin';
  // Existing manager memberships deliberately do not gain admin powers during
  // this migration. Abel can explicitly widen that policy later.
  return 'agent';
}

function nameFor(profile: ProfileRow | null, email: string | null) {
  const fullName = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ').trim();
  return fullName || profile?.email || email || 'Upline member';
}

/**
 * Authenticate with the visitor cookie, then resolve Command scope on the
 * server. All browser data access still has RLS; this helper prevents client
 * claims from deciding agency, role, or lead scope.
 */
export async function getCommandIdentity(): Promise<CommandIdentity | null> {
  const client = await createCommandServerClient();
  const admin = getCommandAdminClient();
  if (!client || !admin) throw new CommandAuthError('CONFIGURATION');

  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData.user) return null;
  const user = userData.user;

  // Never pick a user's oldest membership. Command is deliberately bound to
  // one named agency so a user who belongs to another agency cannot land in
  // the wrong data boundary.
  const { data: agency, error: agencyError } = await admin
    .from('agencies')
    .select('id')
    .eq('slug', COMMAND_AGENCY_SLUG)
    .maybeSingle();
  if (agencyError) throw new CommandAuthError('CONFIGURATION');
  if (!agency?.id) throw new CommandAuthError('SETUP_REQUIRED');

  const { data: membershipData, error: membershipError } = await admin
    .from('agency_memberships')
    .select('agency_id,role,disabled')
    .eq('user_id', user.id)
    .eq('agency_id', agency.id)
    .eq('disabled', false)
    .maybeSingle();
  if (membershipError) throw new CommandAuthError('CONFIGURATION');
  const membership = (membershipData ?? null) as MembershipRow | null;
  if (!membership) throw new CommandAuthError('SETUP_REQUIRED');

  const { data: profileData, error: profileError } = await admin
    .from('agent_profiles')
    .select('id,first_name,last_name,email')
    .eq('agency_id', membership.agency_id)
    .eq('user_id', user.id)
    .maybeSingle();
  if (profileError) throw new CommandAuthError('CONFIGURATION');
  const profile = (profileData ?? null) as ProfileRow | null;

  const { data: workspaces, error: workspaceError } = await admin
    .from('agency_workspaces')
    .select('workspace_id')
    .eq('agency_id', membership.agency_id);
  if (workspaceError) throw new CommandAuthError('CONFIGURATION');
  if (!workspaces || workspaces.length !== 1 || !workspaces[0]?.workspace_id) {
    throw new CommandAuthError('SETUP_REQUIRED');
  }

  return {
    userId: user.id,
    email: user.email ?? null,
    agencyId: membership.agency_id,
    workspaceId: workspaces[0].workspace_id,
    profileId: profile?.id ?? null,
    role: commandRole(membership.role),
    displayName: nameFor(profile, user.email ?? null),
  };
}

export async function requireCommandIdentity() {
  const identity = await getCommandIdentity();
  if (!identity) throw new CommandAuthError('UNAUTHENTICATED');
  if (!identity.workspaceId) throw new CommandAuthError('SETUP_REQUIRED');
  return identity;
}

export function requireCommandOwner(identity: CommandIdentity) {
  if (identity.role !== 'owner') throw new CommandAuthError('FORBIDDEN');
  return identity;
}

/**
 * Imports are available to an active Command member, but an agent must have
 * the durable profile used to scope every lead and dial list they create.
 * Keep this separate from owner-only admin actions: callers still decide
 * whether an owner may assign elsewhere, while agents are always pinned to
 * this profile on the server.
 */
export function requireCommandImportIdentity(identity: CommandIdentity) {
  if (identity.role !== 'owner' && !identity.profileId) throw new CommandAuthError('SETUP_REQUIRED');
  return identity;
}

/**
 * The public sign-up path can create only a lowest-privilege agent row. It
 * never upgrades an existing member and has no owner/admin input fields.
 */
export async function provisionCommandSignupAgent(input: { userId: string; email: string; fullName?: string | null }) {
  const admin = getCommandAdminClient();
  if (!admin) throw new CommandAuthError('CONFIGURATION');
  const { data: agency, error: agencyError } = await admin
    .from('agencies')
    .select('id')
    .eq('slug', COMMAND_AGENCY_SLUG)
    .maybeSingle();
  if (agencyError || !agency?.id) throw new CommandAuthError('SETUP_REQUIRED');

  const { data: membership, error: membershipError } = await admin
    .from('agency_memberships')
    .select('id')
    .eq('agency_id', agency.id)
    .eq('user_id', input.userId)
    .maybeSingle();
  if (membershipError) throw new CommandAuthError('CONFIGURATION');
  if (!membership) {
    const { error } = await admin.from('agency_memberships').insert({ agency_id: agency.id, user_id: input.userId, role: 'agent' });
    if (error) throw new CommandAuthError('CONFIGURATION');
  }

  const { data: profile, error: profileError } = await admin
    .from('agent_profiles')
    .select('id')
    .eq('agency_id', agency.id)
    .eq('user_id', input.userId)
    .maybeSingle();
  if (profileError) throw new CommandAuthError('CONFIGURATION');
  if (!profile) {
    const pieces = (input.fullName || '').trim().split(/\s+/).filter(Boolean);
    const { error } = await admin.from('agent_profiles').insert({
      agency_id: agency.id,
      user_id: input.userId,
      email: input.email.toLowerCase(),
      first_name: pieces[0] || null,
      last_name: pieces.slice(1).join(' ') || null,
      onboarding_status: 'profile_incomplete',
    });
    if (error) throw new CommandAuthError('CONFIGURATION');
  }
}
