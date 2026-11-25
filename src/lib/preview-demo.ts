import 'server-only';
import { hasCommandSupabaseAuth } from '@/lib/command-crm/config';

/**
 * Preview data must never be enabled by a production deployment or by a
 * developer machine.  The branch-scoped Vercel variable is deliberately a
 * second lock in addition to Vercel's environment marker.
 */
export function isPreviewDemoMode() {
  // A real Preview Auth binding always wins over the P1 fixture gate.
  return process.env.VERCEL_ENV === 'preview' && process.env.UPLINE_PREVIEW_DEMO === 'true' && !hasCommandSupabaseAuth();
}
