import type { SupabaseClient } from '@supabase/supabase-js';

const COMMAND_AGENCY_SLUG = 'upline-agent';
const LEGACY_BROWSER_IDENTITY = 'agent_abel';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Browser identity issued by /api/twilio/token for a Command user. */
export function commandClientIdentity(userId: string): string {
  return `command_${userId}`;
}

/**
 * Who inbound PSTN calls should ring first. Prefers the Command owner identity
 * (`command_<user id>`) used by the live dialer; falls back to the legacy
 * `agent_abel` client if the owner cannot be resolved, so a registered old
 * browser session can still pick up. Cell forwarding stays in dial-status.
 */
export async function resolveInboundBrowserIdentities(admin: SupabaseClient | null): Promise<string[]> {
  if (!admin) return [LEGACY_BROWSER_IDENTITY];
  try {
    const { data: agency, error: agencyError } = await admin.from('agencies').select('id').eq('slug', COMMAND_AGENCY_SLUG).maybeSingle();
    if (agencyError || !agency?.id) return [LEGACY_BROWSER_IDENTITY];
    const { data: members, error: memberError } = await admin
      .from('agency_memberships')
      .select('user_id')
      .eq('agency_id', agency.id)
      .eq('role', 'owner')
      .eq('disabled', false);
    if (memberError) return [LEGACY_BROWSER_IDENTITY];
    const identities = [...new Set((members || []).map((row) => String(row.user_id || '')).filter((id) => UUID.test(id)))].sort().map(commandClientIdentity);
    return identities.length ? identities : [LEGACY_BROWSER_IDENTITY];
  } catch {
    return [LEGACY_BROWSER_IDENTITY];
  }
}

export const INBOUND_BROWSER_TIMEOUT_SECONDS = 15;

export function inboundDialAction(baseUrl: string, callSid: string, from: string): string {
  return `${baseUrl}/api/twilio/voice/dial-status?attempt=1&agent=abel&callSid=${encodeURIComponent(callSid)}&from=${encodeURIComponent(from)}`;
}
