import 'server-only';

import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { commandSupabaseConfig } from './config';

let adminClient: SupabaseClient | null = null;

/** Uses the authenticated visitor's Supabase session, never a provider key. */
export async function createCommandServerClient() {
  const config = commandSupabaseConfig();
  if (!config) return null;

  const cookieStore = await cookies();
  return createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(values) {
        try {
          values.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Server Components cannot write cookies. Route handlers can.
        }
      },
    },
  });
}

/** Server-only client for trusted workflow routes. Never import this in browser code. */
export function getCommandAdminClient() {
  const config = commandSupabaseConfig();
  if (!config?.serviceRoleKey) return null;
  if (!adminClient) {
    adminClient = createClient(config.url, config.serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return adminClient;
}
