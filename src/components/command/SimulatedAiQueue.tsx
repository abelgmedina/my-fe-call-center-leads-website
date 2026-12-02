"use client";

import { useEffect, useState } from "react";

type List = { id: string; name: string; mode: string; status?: string };
type Result = {
  ok?: boolean; error?: string; notice?: string; queued?: number; skipped?: number; deferred?: number;
  reasons?: Record<string, number>; clock?: { now: string; practice: boolean };
  counts?: { ready: number; deferred: number; done: number; suppressed: number; skipped: number };
};

const REASON: Record<string, string> = {
  outside_calling_window: "outside 8am–9pm lead time",
  daily_attempt_limit: "daily attempt limit",
  attempt_gap: "retry gap",
  consent_required: "no consent",
  written_consent_required: "no written consent",
  suppressed: "DNC / suppressed",
  terminal_disposition: "closed disposition",
  total_attempt_limit: "total attempt limit",
  timezone_unknown: "time zone unknown",
  invalid_phone: "invalid phone",
};

function toLocalInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function SimulatedAiQueue() {
  const [lists, setLists] = useState<List[]>([]);
  const [listId, setListId] = useState("");
  const [phone, setPhone] = useState("");
  const [practiceOn, setPracticeOn] = useState(false);
  const [practiceAt, setPracticeAt] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetch("/api/command/dial-lists", { cache: "no-store" })
      .then(async (r) => {
        const b = (await r.json().catch(() => null)) as { lists?: List[] } | null;
        if (!r.ok) throw new Error("unavailable");
        const x = (b?.lists || []).filter((l) => l.mode === "ai" && (!l.status || l.status === "active"));
        setLists(x);
        setListId(x[0]?.id || "");
      })
      .catch(() => setNotice("Preview AI lists are unavailable until migrations are applied."));
  }, []);

  async function queue() {
    if (!listId || !phone || busy) return;
    setBusy(true);
    setNotice("");
    try {
      const r = await fetch("/api/command/ai-dialer/simulated", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          listId,
          transferPhone: phone,
          practiceClock: practiceOn && practiceAt ? new Date(practiceAt).toISOString() : undefined,
        }),
      });
      const b = (await r.json().catch(() => null)) as Result | null;
      if (!r.ok || !b?.ok) throw new Error(b?.error || "Queue unavailable.");
      setResult(b);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Queue unavailable.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section data-testid="ai-queue" className="rounded-lg border border-[var(--border-accent)] bg-[var(--surface-1)] p-4">
      <p className="text-xs font-bold text-[var(--primary)]">SIMULATED AI queue — no Bland traffic</p>
      <p className="mt-1 text-xs text-[var(--text-secondary)]">
        Only leads with written consent are queued. Leads outside 8am–9pm local time wait for their window instead of being dropped.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select
          aria-label="AI dial list"
          value={listId}
          onChange={(e) => setListId(e.target.value)}
          className="rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]"
        >
          <option value="">Select AI list</option>
          {lists.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <input
          aria-label="Transfer phone"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="Transfer to my phone (US)"
          className="rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]"
        />
        <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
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
          Practice clock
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
        <button
          disabled={!listId || !phone || busy}
          onClick={() => void queue()}
          className="rounded bg-[var(--primary)] px-3 py-2 text-xs font-bold text-white disabled:opacity-40"
        >
          {busy ? "Queueing…" : "Queue simulated"}
        </button>
      </div>
      {result ? (
        <div role="status" className="mt-3 space-y-1 text-xs text-[var(--text-secondary)]">
          <p className="font-semibold text-[var(--text-primary)]">
            {result.notice} Queued {result.queued || 0} · deferred {result.deferred || 0} · skipped {result.skipped || 0}
            {result.clock?.practice ? " (practice clock)" : ""}.
          </p>
          {result.reasons && Object.keys(result.reasons).length ? (
            <p>
              {Object.entries(result.reasons)
                .map(([k, v]) => `${v} ${REASON[k] || k.replace(/_/g, " ")}`)
                .join(" · ")}
            </p>
          ) : null}
          {result.counts ? (
            <p>
              List: {result.counts.ready} ready · {result.counts.deferred} waiting · {result.counts.skipped} skipped · {result.counts.suppressed} suppressed
            </p>
          ) : null}
        </div>
      ) : null}
      {notice ? (
        <p role="status" className="mt-2 text-xs font-medium text-[var(--warning)]">
          {notice}
        </p>
      ) : null}
    </section>
  );
}
