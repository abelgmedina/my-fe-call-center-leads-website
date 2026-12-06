"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Call, Device } from "@twilio/voice-sdk";
import { LiveCallScreenPop, type LiveCallStatus } from "./LiveCallScreenPop";
import { LeadScreenPop, type ScreenPopLead } from "./LeadScreenPop";
import { parallelPopEntry, refillKey, shouldAutoRefill, type ParallelLineView } from "@/lib/command-crm/dialer/parallel-view";

type List = { id: string; name: string; mode: "manual" | "power3" | "ai"; status: string };
type Lead = ScreenPopLead & { entryId: string; contactId: string };
type PState = {
  ok: boolean;
  error?: string;
  session: null | { id: string; status: string; listId: string; listName: string; requestedLines: number; effectiveLines: number; batch: number };
  lines?: Array<ParallelLineView & { leadName: string | null; active: boolean }>;
  connected?: (Lead & { line: number }) | null;
  abandon?: { answered: number; abandoned: number; rate: number | null; limit: number; windowDays: number };
  counts?: { ready: number; deferred: number; dialing: number; done: number; suppressed: number };
  fill?: { placed: Array<{ line: number; entryId: string; card: Lead | null }>; decisions: Array<{ lead?: string; message?: string; reason: string }>; emptyQueue: boolean; blocked: string | null; reduced: boolean };
};

const LINE_TONE: Record<string, string> = {
  bridged: "border-[var(--success)] bg-[color-mix(in_srgb,var(--success)_12%,transparent)]",
  abandoned: "border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_12%,transparent)]",
  completed: "border-[var(--border-accent)]",
};
const LINE_LABEL: Record<string, string> = {
  idle: "Idle", dialing: "Dialing…", ringing: "Ringing", bridged: "Connected", answered: "Answered", completed: "Call ended",
  no_answer: "No answer", busy: "Busy", voicemail: "Voicemail · hung up", abandoned: "Missed · message played", dropped: "Cancelled",
};

/**
 * Live Power3 parallel dialer. Mounted only when the server reports live dialing
 * AND COMMAND_PARALLEL_DIALING_ENABLED. The browser joins a silent conference;
 * the server dials up to 3 guarded leads and bridges the first human. The pop is
 * pushed (Twilio call message, then SSE fallback) and shown from preloaded cards.
 */
export function ParallelDialer() {
  const [lists, setLists] = useState<List[]>([]);
  const [selected, setSelected] = useState("");
  const [state, setState] = useState<PState | null>(null);
  const [lines, setLines] = useState<ParallelLineView[]>([]);
  const [popped, setPopped] = useState<(Lead & { line?: number }) | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [callbackAt, setCallbackAt] = useState("");
  const [autoContinue, setAutoContinue] = useState(true);
  const [device, setDevice] = useState<Device | null>(null);
  const [phone, setPhone] = useState<LiveCallStatus>("connecting");
  const [agentLive, setAgentLive] = useState(false);
  const [muted, setMuted] = useState(false);
  const agentRef = useRef<Call | null>(null);
  const cardsRef = useRef(new Map<string, Lead>());
  const sessionRef = useRef<string | null>(null);
  const fillingRef = useRef(false);
  const dispositionedRef = useRef(new Set<string>());
  const refillKeyRef = useRef("");

  const apply = useCallback((next: PState) => {
    setState(next);
    if (next.lines) setLines(next.lines.map(({ line, state: s, entryId }) => ({ line, state: s, entryId })));
    for (const p of next.fill?.placed || []) if (p.card) cardsRef.current.set(p.entryId, p.card);
    if (next.connected) {
      cardsRef.current.set(next.connected.entryId, next.connected);
      setPopped(next.connected);
    }
    sessionRef.current = next.session && ["active", "paused"].includes(next.session.status) ? next.session.id : null;
  }, []);

  const post = useCallback(async (payload: Record<string, unknown>) => {
    setBusy(true);
    setNotice("");
    try {
      const r = await fetch("/api/command/dialer/parallel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const b = (await r.json().catch(() => null)) as PState | null;
      if (!r.ok || !b?.ok) throw new Error(b?.error || "The power dialer is unavailable.");
      apply(b);
      return b;
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "The power dialer is unavailable.");
      return null;
    } finally {
      setBusy(false);
    }
  }, [apply]);

  const fill = useCallback(async (sessionId: string) => {
    if (fillingRef.current) return;
    fillingRef.current = true;
    try {
      const b = await post({ action: "fill", sessionId });
      if (b?.fill?.emptyQueue && !b.fill.placed.length) setNotice("No leads are ready to dial right now.");
      if (b?.fill?.blocked === "agent_busy") setNotice("Finish the connected lead first.");
    } finally {
      fillingRef.current = false;
    }
  }, [post]);

  const popEntry = useCallback(async (entryId: string, line?: number) => {
    if (dispositionedRef.current.has(entryId)) return;
    const card = cardsRef.current.get(entryId);
    if (card) {
      setPopped({ ...card, line });
      return;
    }
    // Not preloaded (e.g. after a refresh): read it once.
    const r = await fetch(`/api/command/dialer/parallel?sessionId=${sessionRef.current}`, { cache: "no-store" }).catch(() => null);
    const b = r ? ((await r.json().catch(() => null)) as PState | null) : null;
    if (b?.ok) apply(b);
  }, [apply]);

  // Lists + resume.
  useEffect(() => {
    void fetch("/api/command/dial-lists", { cache: "no-store" })
      .then(async (r) => {
        const b = (await r.json().catch(() => null)) as { lists?: List[] } | null;
        if (!r.ok) throw new Error();
        const visible = (b?.lists || []).filter((x) => x.mode === "power3" && x.status === "active");
        setLists(visible);
        setSelected((c) => c || visible[0]?.id || "");
      })
      .catch(() => setNotice("Dial lists are unavailable."));
    void fetch("/api/command/dialer/parallel", { cache: "no-store" })
      .then(async (r) => {
        const b = (await r.json().catch(() => null)) as PState | null;
        if (r.ok && b?.ok) {
          apply(b);
          if (b.session) setSelected(b.session.listId);
        }
      })
      .catch(() => undefined);
  }, [apply]);

  // SSE: line changes pushed by the server as webhooks land.
  const sessionId = state?.session && ["active", "paused"].includes(state.session.status) ? state.session.id : null;
  useEffect(() => {
    if (!sessionId) return;
    const es = new EventSource(`/api/command/dialer/parallel/events?sessionId=${sessionId}`);
    es.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data) as { lines: ParallelLineView[]; status: string; effectiveLines: number };
        setLines(data.lines);
      } catch {
        // ignore malformed frames
      }
    };
    return () => es.close();
  }, [sessionId]);

  // Pop as soon as any channel reports a bridged line; clear when the machine check hangs it up.
  useEffect(() => {
    const entry = parallelPopEntry(lines, dispositionedRef.current);
    if (entry?.entryId && entry.entryId !== popped?.entryId) void popEntry(entry.entryId, entry.line);
    if (popped && lines.some((l) => l.entryId === popped.entryId && l.state === "voicemail")) {
      dispositionedRef.current.add(popped.entryId);
      setPopped(null);
      setNotice("That answer was a voicemail. It was hung up and marked No answer/VM.");
    }
  }, [lines, popped, popEntry]);

  // Auto-continue: refill once every line has ended and nobody is connected.
  useEffect(() => {
    if (!sessionId || !autoContinue || !agentLive || busy || state?.session?.status !== "active") return;
    // One refill per distinct line snapshot: an empty queue never loops.
    const key = refillKey(lines);
    if (shouldAutoRefill(lines, Boolean(popped)) && key !== refillKeyRef.current) {
      refillKeyRef.current = key;
      void fill(sessionId);
    }
  }, [lines, popped, sessionId, autoContinue, agentLive, busy, state?.session?.status, fill]);

  const joinAgent = useCallback(async (sid: string) => {
    if (!device) {
      setNotice("The browser phone is not ready. Reload and allow microphone access.");
      return;
    }
    try {
      const call = await device.connect({ params: { mode: "parallel", sessionId: sid } });
      agentRef.current = call;
      setMuted(false);
      call.on("accept", () => {
        setAgentLive(true);
        void fill(sid);
      });
      // Instant push from the server when a lead wins the race (ids only).
      call.on("messageReceived", (message: { content?: unknown }) => {
        try {
          const raw = message?.content;
          const content = (typeof raw === "string" ? JSON.parse(raw) : raw) as { type?: string; entryId?: string; line?: number };
          if (content?.type === "bridged" && content.entryId) void popEntry(content.entryId, content.line);
        } catch {
          // ignore
        }
      });
      call.on("disconnect", () => {
        agentRef.current = null;
        setAgentLive(false);
      });
      call.on("error", () => setNotice("The browser phone reported an error."));
    } catch {
      setNotice("The browser phone could not join. Check microphone access.");
    }
  }, [device, fill, popEntry]);

  async function start() {
    if (!selected) return;
    cardsRef.current.clear();
    dispositionedRef.current.clear();
    setPopped(null);
    const started = await post({ action: "start", listId: selected });
    if (started?.session) await joinAgent(started.session.id);
  }

  async function dispose(value: string) {
    if (!popped || !state?.session) return;
    const sid = state.session.id;
    dispositionedRef.current.add(popped.entryId);
    const next = await post({
      action: "disposition", sessionId: sid, entryId: popped.entryId, disposition: value, note,
      callbackAt: value === "callback" && callbackAt ? new Date(callbackAt).toISOString() : undefined,
    });
    if (!next) {
      dispositionedRef.current.delete(popped.entryId);
      return;
    }
    setPopped(null);
    setNote("");
    setCallbackAt("");
    if (autoContinue && next.session?.status === "active" && agentLive) await fill(sid);
  }

  async function control(action: "pause" | "resume" | "stop") {
    if (!state?.session) return;
    const sid = state.session.id;
    const next = await post({ action, sessionId: sid });
    if (action === "stop") {
      agentRef.current?.disconnect();
      setPopped(null);
    }
    if (action === "resume" && next?.session?.status === "active") {
      if (!agentRef.current) await joinAgent(sid);
      else await fill(sid);
    }
  }

  const session = state?.session && ["active", "paused"].includes(state.session.status) ? state.session : null;
  const abandon = state?.abandon;
  const rate = abandon?.rate ?? null;
  const overLimit = rate !== null && rate > (abandon?.limit ?? 0.03);
  const nameFor = (entryId: string | null) => (entryId ? cardsRef.current.get(entryId)?.name || state?.lines?.find((l) => l.entryId === entryId)?.leadName || null : null);
  const effective = session?.effectiveLines ?? 3;

  return (
    <section className="space-y-4" data-testid="parallel-dialer">
      <div className="rounded-lg border border-[var(--border-accent)] bg-[var(--surface-1)] p-4">
        <p className="text-sm font-bold text-[var(--primary)]">LIVE POWER3 — up to 3 real calls at once</p>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          The first person who answers is connected to you instantly; the other lines hang up. Voicemail is detected and hung up.
          If two people answer at once, the second hears a short message with our callback number and can press 9 to opt out.
          Every lead is checked for consent, DNC, 8am–9pm local time, and attempt limits first. Calls are not recorded.
        </p>
      </div>

      <LiveCallScreenPop onDevice={setDevice} onStatus={setPhone} />
      {phone === "error" ? <p role="alert" className="text-xs font-semibold text-[var(--danger)]">The browser phone is unavailable. Reload the page and allow microphone access.</p> : null}

      {!session ? (
        <div className="flex flex-wrap gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] p-4">
          <select aria-label="Dial list" value={selected} onChange={(e) => setSelected(e.target.value)} className="min-w-56 rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]">
            <option value="">Select active Power3 list</option>
            {lists.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
          <button type="button" disabled={!selected || busy || phone !== "ready"} onClick={() => void start()} className="rounded bg-[var(--primary)] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
            Start Power3
          </button>
          {phone !== "ready" ? <p className="w-full text-xs text-[var(--text-muted)]">Waiting for the browser phone to connect…</p> : null}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] p-3 text-xs">
          <span className="font-semibold text-[var(--text-primary)]">{session.listName}</span>
          <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[var(--text-secondary)]">
            {session.status === "paused" ? "Paused" : agentLive ? "Active" : "Joining…"} · {effective}/{session.requestedLines} lines
          </span>
          <label className="flex items-center gap-2 text-[var(--text-secondary)]">
            <input type="checkbox" checked={autoContinue} onChange={(e) => setAutoContinue(e.target.checked)} /> Auto-continue (refill lines after each call)
          </label>
          <span className="ml-auto flex flex-wrap gap-2">
            <button type="button" disabled={busy || session.status !== "active" || !agentLive || Boolean(popped)} onClick={() => void fill(session.id)} className="rounded bg-[var(--primary)] px-3 py-1.5 font-bold text-white disabled:opacity-40">Dial lines</button>
            {agentRef.current ? <button type="button" onClick={() => { const m = !muted; agentRef.current?.mute(m); setMuted(m); }} className="rounded border border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--text-primary)]">{muted ? "Unmute" : "Mute"}</button> : null}
            {session.status === "active"
              ? <button type="button" disabled={busy} onClick={() => void control("pause")} className="rounded border border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--text-primary)]">Pause</button>
              : <button type="button" disabled={busy} onClick={() => void control("resume")} className="rounded border border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--text-primary)]">Resume</button>}
            <button type="button" disabled={busy} onClick={() => void control("stop")} className="rounded border border-[var(--danger)] px-3 py-1.5 font-semibold text-[var(--danger)]">Stop</button>
          </span>
        </div>
      )}

      <div className="grid gap-2 sm:grid-cols-3" aria-label="Abandonment">
        {[
          ["Live answers (30 days)", abandon?.answered ?? 0],
          ["Abandoned (30 days)", abandon?.abandoned ?? 0],
          ["Abandon rate (30 days)", rate === null ? "—" : (rate * 100).toFixed(1) + "%"],
        ].map(([k, v]) => (
          <div key={String(k)} className="rounded border border-[var(--border)] bg-[var(--surface-1)] px-3 py-2">
            <span className="block text-[10px] uppercase tracking-wide text-[var(--text-muted)]">{k}</span>
            <strong data-testid={k === "Abandon rate (30 days)" ? "abandon-rate" : undefined} className={"text-lg " + (String(k).startsWith("Abandon rate") && overLimit ? "text-[var(--warning)]" : "text-[var(--text-primary)]")}>{v}</strong>
          </div>
        ))}
      </div>

      {overLimit ? (
        <div role="alert" className="rounded-lg border border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] p-3 text-xs text-[var(--text-primary)]">
          <strong className="text-[var(--warning)]">Abandon rate {(rate! * 100).toFixed(1)}% is above the 3% limit.</strong> The dialer dropped to 1 line and adds lines back once the 30-day rate is at or under 3%.
        </div>
      ) : null}

      <div className="grid gap-3 md:grid-cols-3">
        {[1, 2, 3].map((n) => {
          const line = lines.find((x) => x.line === n);
          const s = line?.state || "idle";
          const active = n <= effective;
          return (
            <article key={n} data-testid={`dialer-line-${n}`} className={"rounded border bg-[var(--surface-1)] p-4 " + (LINE_TONE[s] || "border-[var(--border)]") + (active ? "" : " opacity-50")}>
              <p className="text-[10px] font-black uppercase tracking-wide text-[var(--primary)]">Line {n}{active ? "" : " · paused by pacing"}</p>
              <p className="mt-2 text-lg font-semibold text-[var(--text-primary)]">{LINE_LABEL[s] || s.replace(/_/g, " ")}</p>
              <p className="mt-1 truncate text-xs text-[var(--text-muted)]">{nameFor(line?.entryId || null) || "No lead on this line"}</p>
            </article>
          );
        })}
      </div>

      {popped ? (
        <div data-testid="connected-lead" className="space-y-2">
          <div className="flex justify-end">
            <button type="button" disabled={busy} onClick={() => session && void post({ action: "hangup", sessionId: session.id })} className="rounded bg-[var(--danger)] px-3 py-1.5 text-xs font-bold text-white">Hang up lead</button>
          </div>
          <LeadScreenPop lead={popped} status="Connected" note={note} onNote={setNote} callbackAt={callbackAt} onCallbackAt={setCallbackAt} onDisposition={(v) => void dispose(v)} busy={busy} />
        </div>
      ) : null}

      {state?.fill?.decisions?.length ? (
        <ul className="space-y-1 text-xs text-[var(--text-secondary)]">
          {state.fill.decisions.map((d, i) => <li key={i}>Skipped {d.lead || "lead"}: {d.message || d.reason}</li>)}
        </ul>
      ) : null}
      {state?.counts ? <p className="text-[11px] text-[var(--text-secondary)]">Ready {state.counts.ready} · Deferred {state.counts.deferred} · Done {state.counts.done} · Suppressed {state.counts.suppressed}</p> : null}
      {notice ? <p role="status" className="text-xs text-[var(--text-secondary)]">{notice}</p> : null}
    </section>
  );
}
