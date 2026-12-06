import { CommandAuthError, requireCommandIdentity } from "@/lib/command-crm/auth";
import { getCommandAdminClient } from "@/lib/command-crm/supabase";
import { twilioLiveDialingEnabled } from "@/lib/command-crm/twilio-status";
import { asUuid } from "@/lib/command-crm/dialer/live";
import { parallelDialingFlag } from "@/lib/command-crm/dialer/parallel";

/**
 * Server-sent events for the Power3 parallel dialer. Line changes (dialing →
 * ringing → bridged …) are pushed as soon as a webhook writes them; the browser
 * pops the preloaded lead card on `bridged`. Twilio UserDefinedMessages on the
 * agent's call is the primary instant channel; this stream is the fallback and
 * also carries no-answer / voicemail / abandoned updates. Ids and states only.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const TICK_MS = 250;
const STREAM_MS = 55_000;

export async function GET(request: Request) {
  if (!twilioLiveDialingEnabled() || !parallelDialingFlag()) return Response.json({ ok: false, error: "PARALLEL_DIALING_DISABLED" }, { status: 403 });
  let identity;
  try {
    identity = await requireCommandIdentity();
  } catch (error) {
    const status = error instanceof CommandAuthError && error.code === "UNAUTHENTICATED" ? 401 : 403;
    return Response.json({ ok: false }, { status });
  }
  const admin = getCommandAdminClient();
  const sessionId = asUuid(new URL(request.url).searchParams.get("sessionId"));
  if (!admin || !sessionId || !identity.profileId || !identity.workspaceId) return Response.json({ ok: false }, { status: 400 });
  const { data: session } = await admin.from("dialer_sessions_v2").select("id,agent_profile_id").eq("id", sessionId).eq("workspace_id", identity.workspaceId).maybeSingle();
  if (!session || session.agent_profile_id !== identity.profileId) return Response.json({ ok: false }, { status: 403 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let last = "";
      const startedAt = Date.now();
      const closed = () => request.signal.aborted;
      controller.enqueue(encoder.encode("retry: 500\n\n"));
      while (!closed() && Date.now() - startedAt < STREAM_MS) {
        const [{ data: s }, { data: lines }] = await Promise.all([
          admin.from("dialer_sessions_v2").select("status,effective_lines,batch_count").eq("id", sessionId).maybeSingle(),
          admin.from("dialer_session_lines_v2").select("line_number,state,entry_id").eq("session_id", sessionId).order("line_number"),
        ]);
        const payload = JSON.stringify({
          status: s?.status || "stopped", effectiveLines: s?.effective_lines || 1, batch: s?.batch_count || 0,
          lines: ((lines || []) as Array<{ line_number: number; state: string; entry_id: string | null }>).map((l) => ({ line: l.line_number, state: l.state, entryId: l.entry_id })),
        });
        if (payload !== last) {
          last = payload;
          controller.enqueue(encoder.encode(`data: ${payload}\n\n`));
        } else if ((Date.now() - startedAt) % 15_000 < TICK_MS) {
          controller.enqueue(encoder.encode(": keep-alive\n\n"));
        }
        if (s?.status === "stopped" || s?.status === "completed") break;
        await new Promise((r) => setTimeout(r, TICK_MS));
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" } });
}
