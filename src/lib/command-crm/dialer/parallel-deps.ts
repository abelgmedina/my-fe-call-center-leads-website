import { publicBaseUrl } from "@/lib/twilio";
import { getCommandAdminClient } from "../supabase";
import { twilioLiveDialingEnabled } from "../twilio-status";
import { parallelDialingFlag } from "./parallel";
import { LiveTwilioDialerProvider, SupabaseParallelStore } from "./parallel-server";
import type { ConferenceDeps, ParallelDeps } from "./parallel-webhooks";

/** Production wiring for the parallel webhooks: Supabase store + live Twilio client. */
export function defaultParallelDeps(): ParallelDeps | null {
  try {
    const admin = getCommandAdminClient();
    if (!admin) return null;
    return { store: new SupabaseParallelStore(admin), tel: new LiveTwilioDialerProvider(), base: publicBaseUrl(), enabled: twilioLiveDialingEnabled() && parallelDialingFlag() };
  } catch {
    return null;
  }
}

export function defaultConferenceDeps(): ConferenceDeps | null {
  const admin = getCommandAdminClient();
  const deps = defaultParallelDeps();
  if (!admin || !deps) return null;
  return {
    ...deps,
    async pauseSession(sessionId: string) {
      await admin.from("dialer_sessions_v2").update({ status: "paused", updated_at: new Date().toISOString() }).eq("id", sessionId).eq("status", "active");
    },
  };
}
