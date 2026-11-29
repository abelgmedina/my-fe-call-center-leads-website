import 'server-only';
import { hasCommandSupabaseAdmin } from './config';
import type { CommandIdentity } from './auth';
import { createCommandServerClient, getCommandAdminClient } from './supabase';
import { MISSING_KNOWLEDGE, requestAIExcerpts, selectAISources, type AITopic } from './ai-core';
export function commandAIConfig() {
  const key = process.env.UPLINE_COMMAND_AI_API_KEY?.trim();
  const model = process.env.UPLINE_COMMAND_AI_MODEL?.trim();
  if (!hasCommandSupabaseAdmin() || process.env.UPLINE_COMMAND_AI_ENABLED !== 'true' || !key || !model || !/^[a-zA-Z0-9._-]{1,80}$/.test(model)) return null;
  return { key, model };
}
export class AIQuotaError extends Error {}
export async function answerCommandAI(identity: CommandIdentity, topic: AITopic) {
  const config = commandAIConfig();
  const client = await createCommandServerClient();
  const admin = getCommandAdminClient();
  if (!config || !client || !admin) throw new Error('AI_UNAVAILABLE');
  // Atomic durable reservation BEFORE retrieval/provider; failed attempts consume quota.
  const quota = await admin.rpc('command_reserve_ai_request', { p_agency_id: identity.agencyId, p_user_id: identity.userId });
  if (quota.error) throw new Error('AI_UNAVAILABLE');
  if (quota.data !== true) throw new AIQuotaError();
  const [resources, assignments] = await Promise.all([
    client.from('resource_library').select('id,title,description,visibility,published_at,archived_at').eq('agency_id', identity.agencyId).is('archived_at', null).lte('published_at', new Date().toISOString()).order('published_at', { ascending: false }).limit(100),
    identity.profileId ? client.from('resource_assignments').select('resource_id').eq('agency_id', identity.agencyId).eq('agent_profile_id', identity.profileId).limit(1000) : Promise.resolve({ data: [], error: null }),
  ]);
  if (resources.error || assignments.error) throw new Error('AI_UNAVAILABLE');
  const sources = selectAISources(resources.data || [], identity.role, new Set((assignments.data || []).map((row) => String(row.resource_id))));
  if (!sources.length) return MISSING_KNOWLEDGE;
  return requestAIExcerpts(config, topic, sources);
}
