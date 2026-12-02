"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type List = { id: string; name: string; mode: "manual" | "power3" | "ai"; status: string };
type Lead = {
  entryId: string; contactId: string; name: string; phone: string; email: string | null; state: string | null; zip: string | null;
  age: number | null; source: string | null; consent: { source: string; capturedAt: string; written: boolean } | null;
  attempts: number; lastDisposition: string | null;
};
type DialerState = {
  ok: boolean;
  error?: string;
  notice?: string;
  session: null | {
    id: string; status: string; listId: string; listName: string; mode: string; target: "browser" | "phone"; targetPhone: string | null;
    requestedLines: number; effectiveLines: number; batches: number;
  };
  clock?: { now: string; practice: boolean };
  lines?: Array<{ line: number; state: string; entryId: string | null; leadName: string | null; active: boolean }>;
  connected?: Lead | null;
  stats?: { dialed: number; answered: number; connects: number; abandoned: number; abandonRate: number | null; voicemail: number; noAnswer: number; busy: number };
  counts?: { total: number; ready: number; deferred: number; dialing: number; done: number; suppressed: number; skipped: number; deferredByReason: Record<string, number>; skippedByReason: Record<string, number> };
  batch?: { placed: number; bridged: string | null; abandoned: number; emptyQueue?: boolean; decisions?: Array<{ lead?: string; action: string; reason: string; until?: string }> };
  needsAcknowledgement?: Lead | null;
  pacing?: { reduced?: boolean; restored?: boolean; from: number; to: number } | null;
};

const DISPOSITIONS: Array<{ value: string; label: string; hint: string }> = [
  { value: "sold", label: "Sold", hint: "Done" },
  { value: "callback", label: "Callback", hint: "Requeue at a set time" },
  { value: "connected", label: "Talked — follow up", hint: "Requeue after gap" },
  { value: "not_interested", label: "Not interested", hint: "Done" },
  { value: "voicemail", label: "Voicemail", hint: "Requeue after gap" },
  { value: "no_answer", label: "No answer", hint: "Requeue after gap" },
  { value: "busy", label: "Busy", hint: "Requeue after gap" },
  { value: "wrong_number", label: "Wrong number", hint: "Suppress" },
  { value: "dnc", label: "Do not call", hint: "Suppress permanently" },
];

const REASON: Record<string, string> = {
  outside_calling_window: "Outside 8am–9pm lead time",
  daily_attempt_limit: "Daily attempt limit",
  attempt_gap: "Retry gap",
  retry_gap: "Retry gap",
  consent_required: "No consent on file",
  written_consent_required: "Written consent required",
  suppressed: "DNC / suppressed",
  terminal_disposition: "Closed disposition",
  total_attempt_limit: "Total attempt limit",
  timezone_unknown: "Time zone unknown",
  invalid_phone: "Invalid phone",
  manual_acknowledgement_required: "Needs your acknowledgement",
};
const label = (reason: string) => REASON[reason] || reason.replace(/^disposition:/, "Disposition: ").replace(/_/g, " ");

const LINE_TONE: Record<string, string> = {
  bridged: "border-[var(--success)] bg-[color-mix(in_srgb,var(--success)_12%,transparent)]",
  abandoned: "border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_12%,transparent)]",
  completed: "border-[var(--border-accent)]",
};

function toLocalInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function SimulatedPowerDialer({ manual = false, liveMode = false }: { manual?: boolean; liveMode?: boolean }) {
  const mode = manual ? "manual" : "power3";
  const [lists, setLists] = useState<List[]>([]);
  const [selected, setSelected] = useState("");
  const [target, setTarget] = useState<"browser" | "phone">("browser");
  const [agentPhone, setAgentPhone] = useState("");
  const [practiceOn, setPracticeOn] = useState(false);
  const [practiceAt, setPracticeAt] = useState("");
  const [state, setState] = useState<DialerState | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [callbackAt, setCallbackAt] = useState("");
  const [autoNext, setAutoNext] = useState(true);
  const sessionRef = useRef<string | null>(null);

  const apply = useCallback((next: DialerState) => {
    setState(next);
    sessionRef.current = next.session && ["active", "paused"].includes(next.session.status) ? next.session.id : null;
  }, []);

  useEffect(() => {
    void fetch("/api/command/dial-lists", { cache: "no-store" })
      .then(async (r) => {
        const b = (await r.json().catch(() => null)) as { lists?: List[]; error?: string } | null;
        if (!r.ok) throw new Error(b?.error || "Dial lists are unavailable.");
        const visible = (b?.lists || []).filter((x) => x.mode === mode && x.status === "active");
        setLists(visible);
        setSelected((current) => current || visible[0]?.id || "");
      })
      .catch(() => setNotice("Preview dial lists are unavailable until the Preview database migrations are applied."));
    // Recover an open session after a refresh.
    void fetch(`/api/command/dialer/simulated?mode=${mode}`, { cache: "no-store" })
      .then(async (r) => {
        const b = (await r.json().catch(() => null)) as DialerState | null;
        if (r.ok && b?.session) {
          apply(b);
          setSelected(b.session.listId);
        }
      })
      .catch(() => undefined);
  }, [mode, apply]);

  // Keep line state fresh while a session is open (survives other tabs / refresh).
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!sessionRef.current || busy) return;
      void fetch(`/api/command/dialer/simulated?sessionId=${sessionRef.current}`, { cache: "no-store" })
        .then(async (r) => {
          const b = (await r.json().catch(() => null)) as DialerState | null;
          if (r.ok && b?.session) setState((prev) => ({ ...b, batch: prev?.batch, needsAcknowledgement: prev?.needsAcknowledgement, pacing: prev?.pacing }));
        })
        .catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(id);
  }, [busy]);

  const post = useCallback(
    async (payload: Record<string, unknown>) => {
      setBusy(true);
      setNotice("");
      try {
        const r = await fetch("/api/command/dialer/simulated", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const b = (await r.json().catch(() => null)) as DialerState | null;
        if (!r.ok || !b?.ok) throw new Error(b?.error || "The simulated dialer is unavailable.");
        apply(b);
        return b;
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "The simulated dialer is unavailable.");
        return null;
      } finally {
        setBusy(false);
      }
    },
    [apply],
  );

  async function start() {
    if (!selected) return;
    const practiceClock = practiceOn && practiceAt ? new Date(practiceAt).toISOString() : undefined;
    const started = await post({ action: "start", mode, listId: selected, target, phone: target === "phone" ? agentPhone : undefined, practiceClock });
    if (started?.session) await post({ action: "next", sessionId: started.session.id });
  }

  async function dispose(value: string) {
    const lead = state?.connected;
    if (!lead || !state?.session) return;
    const next = await post({
      action: "disposition", sessionId: state.session.id, entryId: lead.entryId, disposition: value, note,
      callbackAt: value === "callback" && callbackAt ? new Date(callbackAt).toISOString() : undefined,
    });
    if (next) {
      setNote("");
      setCallbackAt("");
      if (autoNext && next.session?.status === "active") await post({ action: "next", sessionId: next.session.id });
    }
  }

  const session = state?.session && ["active", "paused"].includes(state.session.status) ? state.session : null;
  const stats = state?.stats;
  const counts = state?.counts;
  const lead = state?.connected || null;
  const ack = state?.needsAcknowledgement || null;
  const rate = stats?.abandonRate ?? null;
  const overLimit = rate !== null && rate >= 0.03;
  const lineCount = manual ? 1 : 3;
  const clockLabel = state?.clock ? new Date(state.clock.now).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }) : null;

  return (
    <section className="space-y-4" data-testid={manual ? "manual-dialer" : "power-dialer"}>
      <div className="rounded-lg border border-[var(--border-accent)] bg-[var(--surface-1)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-bold text-[var(--primary)]">SIMULATED — no real calls</p>
          {clockLabel ? (
            <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
              {state?.clock?.practice ? "Practice clock" : "Clock"} · {clockLabel}
            </span>
          ) : null}
        </div>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          {manual ? "One line at a time" : "Three lines per batch: the first person who answers is connected to you, other ringing lines hang up"}.
          Every lead is checked for consent, DNC, 8am–9pm local time, and attempt limits first. No Twilio or Bland client is created.
        </p>
      </div>

      {!session ? (
        <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] p-4">
          <div className="flex flex-wrap gap-3">
            <select
              aria-label="Dial list"
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
              className="min-w-56 rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]"
            >
              <option value="">Select active {manual ? "manual" : "Power3"} list</option>
              {lists.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Connect calls to"
              value={target}
              onChange={(e) => setTarget(e.target.value as "browser" | "phone")}
              className="rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]"
            >
              <option value="browser">Connect in browser (softphone)</option>
              <option value="phone">Connect to my phone</option>
            </select>
            {target === "phone" ? (
              <input
                aria-label="My phone"
                value={agentPhone}
                onChange={(e) => setAgentPhone(e.target.value)}
                placeholder="My phone (US)"
                className="rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]"
              />
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={practiceOn}
                onChange={(e) => {
                  setPracticeOn(e.target.checked);
                  if (e.target.checked && !practiceAt) {
                    const d = new Date();
                    d.setHours(12, 0, 0, 0);
                    setPracticeAt(toLocalInput(d));
                  }
                }}
              />
              {liveMode ? 'Practice clock' : 'Practice clock (Preview only)'}
            </label>
            {practiceOn ? (
              <input
                type="datetime-local"
                aria-label="Practice clock time"
                value={practiceAt}
                onChange={(e) => setPracticeAt(e.target.value)}
                className="rounded border border-[var(--border)] bg-[var(--surface-2)] p-1.5 text-xs text-[var(--text-primary)]"
              />
            ) : null}
            <span className="text-[var(--text-muted)]">Rehearse outside calling hours. The calling-window check uses this time; real providers always use the actual time.</span>
          </div>
          <button
            type="button"
            disabled={!selected || busy || (target === "phone" && !agentPhone)}
            onClick={() => void start()}
            className="rounded bg-[var(--primary)] px-3 py-2 text-xs font-bold text-white disabled:opacity-40"
          >
            {busy ? "Starting…" : manual ? "Start simulated session" : "Start simulated Power3"}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] p-3 text-xs">
          <span className="font-semibold text-[var(--text-primary)]">{session.listName}</span>
          <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[var(--text-secondary)]">
            {session.status === "paused" ? "Paused" : "Active"} · {session.effectiveLines}/{session.requestedLines} line{session.requestedLines === 1 ? "" : "s"} · batch {session.batches}
          </span>
          <span className="text-[var(--text-muted)]">→ {session.target === "phone" ? session.targetPhone : "browser softphone"}</span>
          <div className="ml-auto flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || session.status !== "active" || Boolean(lead)}
              onClick={() => void post({ action: "next", sessionId: session.id })}
              className="rounded bg-[var(--primary)] px-3 py-1.5 font-bold text-white disabled:opacity-40"
            >
              {manual ? "Dial next" : "Dial next batch"}
            </button>
            {session.status === "active" ? (
              <button type="button" disabled={busy} onClick={() => void post({ action: "pause", sessionId: session.id })} className="rounded border border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--text-primary)]">
                Pause
              </button>
            ) : (
              <button type="button" disabled={busy} onClick={() => void post({ action: "resume", sessionId: session.id })} className="rounded border border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--text-primary)]">
                Resume
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => void post({ action: "stop", sessionId: session.id })} className="rounded border border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--text-primary)]">
              End session
            </button>
          </div>
        </div>
      )}

      {state?.session ? (
        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6" aria-label="Session stats">
          {[
            ["Dialed", stats?.dialed ?? 0],
            ["Connected", stats?.connects ?? 0],
            ["Answered", stats?.answered ?? 0],
            ["Abandoned", stats?.abandoned ?? 0],
            ["Abandon rate", rate === null ? "—" : (rate * 100).toFixed(1) + "%"],
            ["Ready in list", counts?.ready ?? 0],
          ].map(([k, v]) => (
            <div key={String(k)} className="rounded border border-[var(--border)] bg-[var(--surface-1)] px-3 py-2">
              <span className="block text-[10px] uppercase tracking-wide text-[var(--text-muted)]">{k}</span>
              <strong className={"text-lg " + (k === "Abandon rate" && overLimit ? "text-[var(--warning)]" : "text-[var(--text-primary)]")}>{v}</strong>
            </div>
          ))}
        </div>
      ) : null}

      {!manual && (overLimit || state?.pacing?.reduced) ? (
        <div role="alert" className="rounded-lg border border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] p-3 text-xs text-[var(--text-primary)]">
          <strong className="text-[var(--warning)]">Abandon rate {rate === null ? "" : (rate * 100).toFixed(1) + "% "}is at or above the 3% limit.</strong>{" "}
          The dialer dropped to {state?.session?.effectiveLines ?? 1} line{(state?.session?.effectiveLines ?? 1) === 1 ? "" : "s"} and adds lines back once the rate is under 3%. Every abandoned answer hears the abandonment message.
        </div>
      ) : null}

      <div className={"grid gap-3 " + (manual ? "max-w-sm" : "md:grid-cols-3")}>
        {Array.from({ length: lineCount }, (_, i) => {
          const line = state?.lines?.find((x) => x.line === i + 1);
          const s = line?.state || "idle";
          return (
            <article key={i} data-testid={`dialer-line-${i + 1}`} className={"rounded border bg-[var(--surface-1)] p-4 " + (LINE_TONE[s] || "border-[var(--border)]") + (line && !line.active ? " opacity-50" : "")}>
              <p className="text-[10px] font-black uppercase tracking-wide text-[var(--primary)]">
                Line {i + 1}
                {line && !line.active ? " · paused by pacing" : ""}
              </p>
              <p className="mt-2 text-lg font-semibold capitalize text-[var(--text-primary)]">{s.replace(/_/g, " ")}</p>
              <p className="mt-1 truncate text-xs text-[var(--text-muted)]">{line?.leadName || "No lead on this line"}</p>
            </article>
          );
        })}
      </div>

      {ack && session ? (
        <div className="rounded-lg border border-[var(--warning)] bg-[var(--surface-1)] p-4 text-xs">
          <p className="font-semibold text-[var(--text-primary)]">{ack.name} has no consent record on file.</p>
          <p className="mt-1 text-[var(--text-secondary)]">
            Manual calls without consent need your acknowledgement, which is saved with the call. Confirm you have a lawful basis to call {ack.phone}.
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={busy} onClick={() => void post({ action: "next", sessionId: session.id, acknowledgeEntryId: ack.entryId })} className="rounded bg-[var(--primary)] px-3 py-1.5 font-bold text-white">
              I acknowledge — call
            </button>
            <button type="button" disabled={busy} onClick={() => void post({ action: "defer", sessionId: session.id, entryId: ack.entryId })} className="rounded border border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--text-primary)]">
              Skip for now
            </button>
          </div>
        </div>
      ) : null}

      {lead ? (
        <div data-testid="connected-lead" className="grid gap-4 rounded-lg border border-[var(--success)] bg-[var(--surface-1)] p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[.16em] text-[var(--success)]">Connected · simulated</p>
            <h3 className="mt-1 text-xl font-semibold text-[var(--text-primary)]">{lead.name}</h3>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
              {[
                ["Phone", lead.phone],
                ["Email", lead.email || "—"],
                ["State / ZIP", [lead.state, lead.zip].filter(Boolean).join(" ") || "—"],
                ["Age", lead.age ?? "—"],
                ["Source", lead.source || "—"],
                ["Attempts", lead.attempts],
                ["Consent", lead.consent ? `${lead.consent.source}${lead.consent.written ? " (written)" : ""}` : "None on file"],
              ].map(([k, v]) => (
                <div key={String(k)} className="contents">
                  <dt className="text-[var(--text-muted)]">{k}</dt>
                  <dd className="truncate text-[var(--text-primary)]">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="space-y-2 text-xs">
            <textarea
              aria-label="Call notes"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="Call notes (saved to the lead's activity)"
              className="w-full rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-[var(--text-primary)]"
            />
            <label className="flex items-center gap-2 text-[var(--text-secondary)]">
              Callback at
              <input type="datetime-local" value={callbackAt} onChange={(e) => setCallbackAt(e.target.value)} className="rounded border border-[var(--border)] bg-[var(--surface-2)] p-1 text-[var(--text-primary)]" />
            </label>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Dispositions">
              {DISPOSITIONS.map((d) => (
                <button
                  key={d.value}
                  type="button"
                  title={d.hint}
                  disabled={busy || (d.value === "callback" && !callbackAt)}
                  onClick={() => void dispose(d.value)}
                  className={"rounded border px-2.5 py-1.5 font-semibold disabled:opacity-40 " + (d.value === "sold" ? "border-[var(--success)] text-[var(--success)]" : "border-[var(--border)] text-[var(--text-primary)]")}
                >
                  {d.label}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-[var(--text-muted)]">
              <input type="checkbox" checked={autoNext} onChange={(e) => setAutoNext(e.target.checked)} />
              Dial the next {manual ? "lead" : "batch"} after I disposition
            </label>
          </div>
        </div>
      ) : null}

      {state?.batch ? (
        <div className="rounded border border-[var(--border)] bg-[var(--surface-1)] p-3 text-xs text-[var(--text-secondary)]">
          {state.batch.emptyQueue && !state.batch.placed ? (
            <p>No leads are ready right now{counts?.deferred ? ` · ${counts.deferred} waiting on the calling window or retry gap` : ""}.</p>
          ) : (
            <p>
              Last batch: {state.batch.placed} line{state.batch.placed === 1 ? "" : "s"} placed
              {state.batch.bridged ? ` · connected ${state.batch.bridged}` : " · nobody answered"}
              {state.batch.abandoned ? ` · ${state.batch.abandoned} abandoned` : ""}.
            </p>
          )}
          {state.batch.decisions?.length ? (
            <ul className="mt-1 list-disc pl-4">
              {state.batch.decisions.map((d, i) => (
                <li key={i}>
                  {d.lead || "Lead"}: {d.action === "defer" ? "deferred" : d.action === "skip" ? "skipped" : "needs acknowledgement"} ({label(d.reason)}
                  {d.until ? ` until ${new Date(d.until).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}` : ""})
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {counts ? (
        <div className="flex flex-wrap gap-2 text-[11px] text-[var(--text-secondary)]" aria-label="List status">
          <span className="rounded-full border border-[var(--border)] px-2 py-0.5">Ready {counts.ready}</span>
          <span className="rounded-full border border-[var(--border)] px-2 py-0.5">On a call {counts.dialing}</span>
          {Object.entries(counts.deferredByReason).map(([k, v]) => (
            <span key={k} className="rounded-full border border-[var(--border)] px-2 py-0.5">Deferred · {label(k)} {v}</span>
          ))}
          {Object.entries(counts.skippedByReason).map(([k, v]) => (
            <span key={k} className="rounded-full border border-[var(--border)] px-2 py-0.5">Skipped · {label(k)} {v}</span>
          ))}
          <span className="rounded-full border border-[var(--border)] px-2 py-0.5">Done {counts.done}</span>
          <span className="rounded-full border border-[var(--border)] px-2 py-0.5">Suppressed {counts.suppressed}</span>
        </div>
      ) : null}

      {notice ? (
        <p role="status" className="text-xs font-medium text-[var(--warning)]">
          {notice}
        </p>
      ) : null}
    </section>
  );
}
