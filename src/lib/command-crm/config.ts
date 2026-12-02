import 'server-only';
import { commandBlandDialingEnabled, commandBlandWebhookEnabled, commandSupabaseAdminEnabled, commandSupabaseAuthEnabled } from './command-env';

/**
 * Command Center never silently falls back to a local store in a hosted
 * environment.  The demo is a deliberately separate, Preview-only path.
 */
export function hasCommandSupabaseAuth() {
  // Explicit opt-in only: Preview with UPLINE_COMMAND_SUPABASE_ENABLED, or
  // Production with that flag AND UPLINE_COMMAND_PRODUCTION_ENABLED. Generic
  // Supabase variables must never silently migrate authentication or data.
  return commandSupabaseAuthEnabled(process.env);
}

export function hasCommandSupabaseAdmin() {
  return commandSupabaseAdminEnabled(process.env);
}

/** Boolean-only server status; credentials never reach browser code. */
export function hasBlandWebhookPreviewConfig() {
  // Bland remains Preview-only even when Production Supabase is enabled.
  return commandBlandWebhookEnabled(process.env);
}

/** Outbound dialing needs both Preview-only values and remains hard-disabled in UI. */
export function hasBlandDialingPreviewConfig() {
  return commandBlandDialingEnabled(process.env);
}

/** @deprecated Use the distinct webhook/dialing booleans for accurate status. */
export function hasBlandPreviewConfig() {
  return hasBlandDialingPreviewConfig();
}

/** The webhook secret is server-only and valid only once Command Supabase admin is explicitly enabled. */
export function commandIntakeSecret() {
  if (!hasCommandSupabaseAdmin()) return null;
  return process.env.UPLINE_COMMAND_INTAKE_SECRET?.trim() || null;
}

export function commandSupabaseConfig() {
  // Gated by hasCommandSupabaseAuth(): merely adding generic Supabase
  // variables to any environment must never activate this path.
  if (!hasCommandSupabaseAuth()) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anonKey) return null;
  return { url, anonKey, serviceRoleKey };
}
