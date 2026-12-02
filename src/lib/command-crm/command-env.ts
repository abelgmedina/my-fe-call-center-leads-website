/**
 * Pure environment gates for the Command Supabase integration. No imports, so
 * the decision is unit-testable with plain objects.
 *
 * Supabase auth/data is enabled only by explicit opt-in:
 *  - Vercel Preview: UPLINE_COMMAND_SUPABASE_ENABLED=true (unchanged behaviour).
 *  - Vercel Production: UPLINE_COMMAND_SUPABASE_ENABLED=true AND the separate
 *    UPLINE_COMMAND_PRODUCTION_ENABLED=true switch. Generic Supabase variables
 *    alone never move production authentication or data authority.
 * Any other environment (development, unset, custom) stays off.
 *
 * Demo mode, AI, Bland and voice keep their own VERCEL_ENV === 'preview' gates
 * and are never enabled by the production switch.
 */
type Env = Record<string, string | undefined>;

export function commandSupabaseEnvironmentAllowed(env: Env): boolean {
  if (env.UPLINE_COMMAND_SUPABASE_ENABLED !== 'true') return false;
  if (env.VERCEL_ENV === 'preview') return true;
  return env.VERCEL_ENV === 'production' && env.UPLINE_COMMAND_PRODUCTION_ENABLED === 'true';
}

export function commandSupabaseAuthEnabled(env: Env): boolean {
  return commandSupabaseEnvironmentAllowed(env)
    && Boolean(env.NEXT_PUBLIC_SUPABASE_URL?.trim() && env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim());
}

export function commandSupabaseAdminEnabled(env: Env): boolean {
  return commandSupabaseAuthEnabled(env) && Boolean(env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

/** Bland stays a Preview-only integration even when Production Supabase is on. */
export function commandBlandWebhookEnabled(env: Env): boolean {
  return env.VERCEL_ENV === 'preview' && commandSupabaseAdminEnabled(env) && Boolean(env.BLAND_WEBHOOK_SECRET?.trim());
}

export function commandBlandDialingEnabled(env: Env): boolean {
  return commandBlandWebhookEnabled(env) && Boolean(env.BLAND_API_KEY?.trim());
}

/** Live production CRM: Vercel Production with the explicit Command Supabase opt-in. */
export function commandIsLiveProduction(env: Env): boolean {
  return env.VERCEL_ENV === 'production' && commandSupabaseAuthEnabled(env);
}
