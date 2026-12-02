import 'server-only';

/**
 * Command Center never silently falls back to a local store in a hosted
 * environment.  The demo is a deliberately separate, Preview-only path.
 */
export function hasCommandSupabaseAuth() {
  // Preview-only by explicit opt-in. Generic Supabase variables must never
  // silently migrate production authentication or data authority.
  return process.env.VERCEL_ENV === 'preview'
    && process.env.UPLINE_COMMAND_SUPABASE_ENABLED === 'true'
    && Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

export function hasCommandSupabaseAdmin() {
  return hasCommandSupabaseAuth() && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

/** Boolean-only server status; credentials never reach browser code. */
export function hasBlandWebhookPreviewConfig() {
  return hasCommandSupabaseAdmin() && Boolean(process.env.BLAND_WEBHOOK_SECRET?.trim());
}

/** Outbound dialing needs both Preview-only values and remains hard-disabled in UI. */
export function hasBlandDialingPreviewConfig() {
  return hasBlandWebhookPreviewConfig() && Boolean(process.env.BLAND_API_KEY?.trim());
}

/** @deprecated Use the distinct webhook/dialing booleans for accurate status. */
export function hasBlandPreviewConfig() {
  return hasBlandDialingPreviewConfig();
}

/** The webhook secret is server-only and valid only for the explicit Preview cutover. */
export function commandIntakeSecret() {
  if (!hasCommandSupabaseAdmin()) return null;
  return process.env.UPLINE_COMMAND_INTAKE_SECRET?.trim() || null;
}

export function commandSupabaseConfig() {
  // Keep the whole Command integration Preview-bound.  Merely adding generic
  // Supabase variables to another environment must never activate this path.
  if (!hasCommandSupabaseAuth()) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anonKey) return null;
  return { url, anonKey, serviceRoleKey };
}
