"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Call, Device } from "@twilio/voice-sdk";
import { LiveCallScreenPop, type LiveCallStatus } from "./LiveCallScreenPop";
import { LeadScreenPop, type ScreenPopLead } from "./LeadScreenPop";
import { lineBlocksNext, liveScreenPopStatus, type LivePopPhase } from "@/lib/command-crm/dialer/live-pop";

type List = { id: string; name: string; mode: "manual" | "power3" | "ai"; status: string };
type Lead = ScreenPopLead & { entryId: string; contactId: string };
type LiveState = {
  ok: boolean;
  error?: string;
  session: null | { id: string; status: string; listId: string; listName: string; mode: string };
  line?: { state: string; entryId: string | null };
  lead?: Lead | null;
  counts?: { total: number; ready: number; deferred: number; dialing: number; done: number; suppressed: number; skipped: number };
  dial?: { entryId: string } | null;
  decisions?: Array<{ entryId?: string; lead?: string; action: string; reason: string; message?: string }>;
  needsAcknowledgement?: Lead | null;
  emptyQueue?: boolean;
};

const LINE_TEXT: Record<string, string> = {
  dialing: "Dialing…",
  ringing: "Ringing",
  bridged: "Connected",
  no_answer: "No answer. The lead was re-queued.",
  busy: "Busy. The lead was re-queued.",
};

/**
 * Live single-line dialer (Twilio browser calling). Only mounted when the
 * server says live dialing is on. Each lead is claimed and checked on the
 * server first (consent, DNC, 8am to 9pm lead time, attempt limits); the browser
 * then dials with the session and lead IDs only. The server re-checks and
 * chooses the number. The browser never supplies a phone number to dial.
 */
export function LiveDialer({ manual = false }: { manual?: boolean }) {
  const [lists, setLists] = useState<List[]>([]);
  const [selected, setSelected] = useState("");
  const [state, setState] = useState<LiveState | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [callbackAt, setCallbackAt] = useState("");
  const [autoNext, setAutoNext] = useState(false);
  const [device, setDevice] = useState<Device | null>(null);
  const [phone, setPhone] = useState<LiveCallStatus>("connecting");
  const [muted, setMuted] = useState(false);
  const [phase, setPhase] = useState<LivePopPhase>(null);
  const callRef = useRef<Call | null>(null);
  const sessionRef = useRef<string | null>(null);
  const placedRef = useRef<string | null>(null);

  const apply = useCallback((next: LiveState) => {
    setState(next);
    sessionRef.current = next.session && ["active", "paused"].includes(next.session.status) ? next.session.id : null;
  }, []);

  useEffect(() => {
    void fetch("/api/command/dial-lists", { cache: "no-store" })
      .then(async (r) => {
        const b = (await r.json().catch(() => null)) as { lists?: List[]; error?: string } | null;
        if (!r.ok) throw new Error();
        const visible = (b?.lists || []).filter((x) => x.status === "active" && (manual ? x.mode === "manual" : x.mode === "manual" || x.mode === "power3"));
        setLists(visible);
        setSelected((current) => current || visible[0]?.id || "");
      })
      .catch(() => setNotice("Dial lists are unavailable."));
    void fetch("/api/command/dialer/live", { cache: "no-store" })
      .then(async (r) => {
        const b = (await r.json().catch(() => null)) as LiveState | null;
        if (r.ok && b?.session) {
          apply(b);
          setSelected(b.session.listId);
        }
      })
      .catch(() => undefined);
  }, [manual, apply]);

  // Occasional refresh for automatic no-answer / busy (written by Twilio
  // callbacks). The lead card and Connected status do not wait on this.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!sessionRef.current || busy) return;
      void fetch(`/api/command/dialer/live?sessionId=${sessionRef.current}`, { cache: "no-store" })
        .then(async (r) => {
          const b = (await r.json().catch(() => null)) as LiveState | null;
          if (r.ok && b?.session) setState((prev) => ({ ...b, decisions: prev?.decisions, needsAcknowledgement: prev?.needsAcknowledgement, emptyQueue: prev?.emptyQueue, dial: undefined }));
        })
        .catch(() => undefined);
    }, 4000);
    return () => window.clearInterval(id);
  }, [busy]);

  const post = useCallback(async (payload: Record<string, unknown>) => {
    setBusy(true);
    setNotice("");
    try {
      const r = await fetch("/api/command/dialer/live", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const b = (await r.json().catch(() => null)) as LiveState | null;
      if (!r.ok || !b?.ok) throw new Error(b?.error || "The live dialer is unavailable.");
      apply(b);
      return b;
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "The live dialer is unavailable.");
      return null;
    } finally {
      setBusy(false);
    }
  }, [apply]);

  const place = useCallback(async (sessionId: string, entryId: string, ack: boolean) => {
    if (!device) {
      setNotice("The browser phone is not ready. Reload and allow microphone access.");
      await post({ action: "skip", sessionId, entryId });
      return;
    }
    placedRef.current = entryId;
    setPhase("dialing");
    try {
      const call = await device.connect({ params: { sessionId, entryId, ...(ack ? { ack: "1" } : {}) } });
      callRef.current = call;
      setMuted(false);
      call.on("ringing", () => setPhase((current) => (current === "connected" ? current : "ringing")));
      call.on("accept", () => setPhase("connected"));
      call.on("disconnect", () => { callRef.current = null; });
      call.on("error", () => setNotice("The call reported an error."));
    } catch {
      setNotice("The call could not start. Check microphone access.");
      placedRef.current = null;
      setPhase(null);
      await post({ action: "skip", sessionId, entryId });
    }
  }, [device, post]);

  async function dialNext(ackEntryId?: string) {
    if (!state?.session) return;
    const next = await post({ action: "next", sessionId: state.session.id, acknowledgeEntryId: ackEntryId });
    if (next?.dial) {
      setPhase("dialing");
      await place(state.session.id, next.dial.entryId, Boolean(ackEntryId));
    }
  }

  async function start() {
    if (!selected) return;
    const started = await post({ action: "start", listId: selected });
    if (!started?.session) return;
    const next = await post({ action: "next", sessionId: started.session.id });
    if (next?.dial) {
      setPhase("dialing");
      await place(started.session.id, next.dial.entryId, false);
    }
  }

  async function dispose(value: string) {
    const lead = state?.lead;
    if (!lead || !state?.session) return;
    const sessionId = state.session.id;
    const next = await post({
      action: "disposition", sessionId, entryId: lead.entryId, disposition: value, note,
      callbackAt: value === "callback" && callbackAt ? new Date(callbackAt).toISOString() : undefined,
    });
    if (!next) return;
    callRef.current?.disconnect();
    placedRef.current = null;
    setPhase(null);
    setNote("");
    setCallbackAt("");
    if (autoNext && next.session?.status === "active") {
      const following = await post({ action: "next", sessionId });
      if (following?.dial) {
        setPhase("dialing");
        await place(sessionId, following.dial.entryId, false);
      } else {
        setPhase(null);
      }
    }
  }

  async function skipCurrent() {
    if (!state?.session || !state.line?.entryId) return;
    callRef.current?.disconnect();
    placedRef.current = null;
    setPhase(null);
    await post({ action: "skip", sessionId: state.session.id, entryId: state.line.entryId });
  }

  async function control(action: "pause" | "resume" | "stop") {
    if (!state?.session) return;
    if (action !== "resume") {
      callRef.current?.disconnect();
      setPhase(null);
    }
    await post({ action, sessionId: state.session.id });
  }

  // Power dialing: when a call ends with no answer or busy, the server has already re-queued that lead, so move on by itself.
  const advancedFor = useRef<string | null>(null);
  useEffect(() => {
    const entry = state?.line?.entryId;
    if (!autoNext || busy || !entry || state?.session?.status !== "active" || phone !== "ready") return;
    if (!["no_answer", "busy"].includes(String(state?.line?.state))) return;
    if (advancedFor.current === entry) return;
    advancedFor.current = entry;
    void dialNext();
  });

  const session = state?.session && ["active", "paused"].includes(state.session.status) ? state.session : null;
  const lineState = state?.line?.state || "idle";
  const onLine = lineBlocksNext(state?.line ? { entry_id: state.line.entryId, state: lineState } : null);
  const endedUnanswered = lineState === "no_answer" || lineState === "busy";
  const popStatus = state?.lead ? liveScreenPopStatus(phase, lineState) : null;
  const connected = popStatus === "Connected";
  const ack = state?.needsAcknowledgement || null;
  const counts = state?.counts;

  return (
    <section className="space-y-4" data-testid="live-dialer">
      <div className="rounded-lg border border-[var(--border-accent)] bg-[var(--surface-1)] p-4">
        <p className="text-sm font-bold text-[var(--primary)]">LIVE: calls are real</p>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          One line at a time through your browser phone. Every lead is checked for consent, DNC, 8am to 9pm local time, and attempt limits before it is dialed.
          Calls are not recorded.
        </p>
      </div>

      <LiveCallScreenPop onDevice={setDevice} onStatus={setPhone} />
      {phone === "error" ? <p role="alert" className="text-xs font-semibold text-[var(--danger)]">The browser phone is unavailable. Reload the page and allow microphone access.</p> : null}

      {!session ? (
        <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] p-4">
          <div className="flex flex-wrap gap-3">
            <select aria-label="Dial list" value={selected} onChange={(e) => setSelected(e.target.value)} className="min-w-56 rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]">
              <option value="">Select active {manual ? "manual" : "dial"} list</option>
              {lists.map((x) => <option key={x.id} value={x.id}>{x.name}{!manual ? (x.mode === "power3" ? " (consented leads only)" : " (I confirm permission per lead)") : ""}</option>)}
            </select>
            <button type="button" disabled={!selected || busy || phone !== "ready"} onClick={() => void start()} className="rounded bg-[var(--primary)] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
              Start live session
            </button>
          </div>
          {phone !== "ready" ? <p className="text-xs text-[var(--text-muted)]">Waiting for the browser phone to connect…</p> : null}
        </div>
      ) : (
        <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] p-4">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-bold text-[var(--text-primary)]">{session.listName}</span>
            <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[var(--text-secondary)]">{session.status}</span>
            {counts ? <span className="text-[var(--text-secondary)]">{counts.ready} ready · {counts.deferred} deferred · {counts.done} done · {counts.suppressed} suppressed</span> : null}
            <span className="ml-auto flex gap-2">
              {session.status === "active" ? <button type="button" disabled={busy} onClick={() => void control("pause")} className="rounded border border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--text-primary)]">Pause</button> : <button type="button" disabled={busy} onClick={() => void control("resume")} className="rounded border border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--text-primary)]">Resume</button>}
              <button type="button" disabled={busy} onClick={() => void control("stop")} className="rounded border border-[var(--danger)] px-3 py-1.5 font-semibold text-[var(--danger)]">Stop</button>
            </span>
          </div>

          {onLine ? (
            <div data-testid="live-line" className="flex flex-wrap items-center gap-3 rounded border border-[var(--border-accent)] p-3 text-sm">
              <span className="font-semibold text-[var(--text-primary)]">{state?.lead?.name ? `${state.lead.name} · ` : ""}{popStatus || LINE_TEXT[lineState] || lineState}</span>
              <span className="ml-auto flex gap-2">
                {callRef.current ? (
                  <>
                    <button type="button" onClick={() => { const next = !muted; callRef.current?.mute(next); setMuted(next); }} className="rounded border border-[var(--border)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)]">{muted ? "Unmute" : "Mute"}</button>
                    <button type="button" onClick={() => callRef.current?.disconnect()} className="rounded bg-[var(--danger)] px-3 py-1.5 text-xs font-bold text-white">Hang up</button>
                  </>
                ) : null}
                {!connected ? <button type="button" disabled={busy} onClick={() => void skipCurrent()} className="rounded border border-[var(--border)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)]">Cancel lead</button> : null}
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" disabled={busy || session.status !== "active" || phone !== "ready"} onClick={() => void dialNext()} className="rounded bg-[var(--primary)] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                Dial next lead
              </button>
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <input type="checkbox" checked={autoNext} onChange={(e) => setAutoNext(e.target.checked)} /> Dial the next lead right after I save a disposition
              </label>
              {endedUnanswered ? <span role="status" className="text-xs text-[var(--text-secondary)]">{LINE_TEXT[lineState]}</span> : null}
            </div>
          )}

          {state?.emptyQueue ? <p role="status" className="text-xs text-[var(--text-secondary)]">No leads are ready to dial right now.</p> : null}
          {state?.decisions?.length ? (
            <ul className="space-y-1 text-xs text-[var(--text-secondary)]" data-testid="live-skipped">
              {state.decisions.map((d, i) => <li key={`${d.entryId || i}-${d.reason}`}>Skipped {d.lead || "lead"}: {d.message || d.reason}</li>)}
            </ul>
          ) : null}
          {ack ? (
            <div data-testid="live-ack" className="space-y-2 rounded border border-[var(--warning)] p-3 text-xs">
              <p className="text-[var(--text-primary)]"><b>{ack.name}</b> has no recorded consent. Dial only if you have confirmed permission to call this person.</p>
              <button type="button" disabled={busy} onClick={() => void dialNext(ack.entryId)} className="rounded bg-[var(--warning)] px-3 py-1.5 font-bold text-white">I acknowledge, dial {ack.name}</button>
            </div>
          ) : null}
        </div>
      )}

      {popStatus && state?.lead ? (
        <LeadScreenPop lead={state.lead} status={popStatus} note={note} onNote={setNote} callbackAt={callbackAt} onCallbackAt={setCallbackAt} onDisposition={(v) => void dispose(v)} busy={busy} />
      ) : null}
      {notice ? <p role="status" className="text-xs text-[var(--text-secondary)]">{notice}</p> : null}
    </section>
  );
}
