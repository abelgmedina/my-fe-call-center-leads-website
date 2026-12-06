"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Call, Device } from "@twilio/voice-sdk";
import { screenPopQuery, screenPopSearch } from "@/lib/command-crm/dialer/screen-pop";
import { LeadScreenPop, type ScreenPopLead } from "./LeadScreenPop";

export type LiveCallStatus = "connecting" | "ready" | "disabled" | "error";

function callParams(call: Call, direction: "inbound" | "outbound"): Record<string, string> {
  const custom = Object.fromEntries(call.customParameters?.entries?.() || []);
  return direction === "inbound" ? { ...custom, ...(call.parameters || {}) } : { ...(call.parameters || {}), ...custom };
}

/**
 * Live screen pop (Twilio Voice SDK). Mounted only when the server reports
 * live dialing is on; the token endpoint refuses otherwise. When a call is
 * accepted the matching lead's record pops, matched by entry/contact ID
 * (custom parameters) or the caller's number. A live outbound dialer should
 * call `pop(call, "outbound")` on the call's "accept" event the same way.
 * It owns the one browser phone (Device); the live dialer receives it through
 * `onDevice` and places outbound calls with it. This component never places a call itself.
 */
export function LiveCallScreenPop({ onDevice, onStatus }: { onDevice?: (device: Device | null) => void; onStatus?: (status: LiveCallStatus) => void } = {}) {
  const [status, setStatus] = useState<LiveCallStatus>("connecting");
  const [ringing, setRinging] = useState<Call | null>(null);
  const [lead, setLead] = useState<(ScreenPopLead & { contactId?: string }) | null>(null);
  const [unmatched, setUnmatched] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [callbackAt, setCallbackAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const deviceRef = useRef<Device | null>(null);
  const onDeviceRef = useRef(onDevice);
  const onStatusRef = useRef(onStatus);
  onDeviceRef.current = onDevice;
  onStatusRef.current = onStatus;
  useEffect(() => onStatusRef.current?.(status), [status]);

  const pop = useCallback(async (call: Call, direction: "inbound" | "outbound") => {
    const params = callParams(call, direction);
    const query = screenPopQuery(params, direction);
    setUnmatched(null);
    if (!query) {
      setLead(null);
      setUnmatched(direction === "inbound" ? params.From || "Unknown caller" : params.To || "Unknown number");
      return;
    }
    const response = await fetch(screenPopSearch(query), { cache: "no-store" }).catch(() => null);
    const body = response ? ((await response.json().catch(() => null)) as { ok?: boolean; lead?: ScreenPopLead | null } | null) : null;
    if (body?.ok && body.lead) setLead(body.lead);
    else {
      setLead(null);
      setUnmatched("phone" in query ? query.phone : "Unknown lead");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const response = await fetch("/api/twilio/token", { cache: "no-store" }).catch(() => null);
      if (!response || response.status === 403) {
        if (!cancelled) setStatus("disabled");
        return;
      }
      const body = (await response.json().catch(() => null)) as { token?: string } | null;
      if (!response.ok || !body?.token) {
        if (!cancelled) setStatus("error");
        return;
      }
      const { Device } = await import("@twilio/voice-sdk");
      if (cancelled) return;
      const device = new Device(body.token, { closeProtection: true });
      deviceRef.current = device;
      device.on("incoming", (call: Call) => {
        setRinging(call);
        call.on("accept", () => {
          setRinging(null);
          void pop(call, "inbound");
        });
        call.on("cancel", () => setRinging(null));
        call.on("disconnect", () => setRinging(null));
      });
      device.on("tokenWillExpire", async () => {
        const refresh = await fetch("/api/twilio/token", { cache: "no-store" }).catch(() => null);
        const next = refresh?.ok ? ((await refresh.json().catch(() => null)) as { token?: string } | null) : null;
        if (next?.token) device.updateToken(next.token);
      });
      device.on("error", () => setNotice("The browser phone reported an error."));
      await device.register();
      if (!cancelled) {
        setStatus("ready");
        onDeviceRef.current?.(device);
      }
    })().catch(() => {
      if (!cancelled) setStatus("error");
    });
    return () => {
      cancelled = true;
      onDeviceRef.current?.(null);
      deviceRef.current?.destroy();
      deviceRef.current = null;
    };
  }, [pop]);

  const dispose = useCallback(async (value: string) => {
    if (!lead?.contactId) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/command/dialer/live-disposition", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contactId: lead.contactId, disposition: value, note }),
      });
      if (!response.ok) throw new Error();
      setLead(null);
      setNote("");
      setCallbackAt("");
      setNotice("Saved. Ready for the next call.");
    } catch {
      setNotice("The disposition could not be saved.");
    } finally {
      setBusy(false);
    }
  }, [lead, note]);

  if (status === "disabled") return null;
  return (
    <div data-testid="live-screen-pop" className="space-y-2">
      <p className="text-[10px] font-black uppercase tracking-[.14em] text-[var(--text-muted)]">
        Browser phone: {status === "ready" ? "ready" : status === "connecting" ? "connecting…" : "unavailable"}
      </p>
      {ringing ? (
        <div className="flex items-center gap-3 rounded border border-[var(--warning)] bg-[var(--surface-1)] p-3 text-sm">
          <span className="font-semibold text-[var(--text-primary)]">Incoming call {ringing.parameters?.From ? `from ${ringing.parameters.From}` : ""}</span>
          <button type="button" onClick={() => ringing.accept()} className="ml-auto rounded bg-[var(--success)] px-3 py-1.5 font-bold text-white">Answer</button>
          <button type="button" onClick={() => ringing.reject()} className="rounded border border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--text-primary)]">Decline</button>
        </div>
      ) : null}
      {lead ? (
        <LeadScreenPop lead={lead} status="Live call" note={note} onNote={setNote} callbackAt={callbackAt} onCallbackAt={setCallbackAt} onDisposition={(v) => void dispose(v)} busy={busy} />
      ) : unmatched ? (
        <p className="rounded border border-[var(--border)] p-3 text-xs text-[var(--text-secondary)]">Connected to {unmatched}. No matching lead was found in your CRM.</p>
      ) : null}
      {notice ? <p role="status" className="text-xs text-[var(--text-secondary)]">{notice}</p> : null}
    </div>
  );
}
