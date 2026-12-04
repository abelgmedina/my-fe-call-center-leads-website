"use client";

import { useEffect } from "react";

export type ScreenPopLead = {
  entryId?: string;
  contactId?: string;
  name: string;
  firstName?: string | null;
  phone: string;
  email?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
  age?: number | null;
  dob?: string | null;
  beneficiary?: string | null;
  beneficiaryRelationship?: string | null;
  coverage?: string | null;
  coverageNotes?: string | null;
  leadDate?: string | null;
  source?: string | null;
  sourceTab?: string | null;
  formAnswers?: Array<{ question: string; answer: string }>;
  consent?: { source: string; capturedAt: string; written: boolean } | null;
  attempts?: number;
  lastDisposition?: string | null;
  history?: Array<{ at: string; kind: string; body: string; by: string | null }>;
};

export type ScreenPopDisposition = { value: string; label: string; hint: string };

export const SCREEN_POP_DISPOSITIONS: ScreenPopDisposition[] = [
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

function formatDate(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return value;
  return date.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function formatDob(value: string | null | undefined) {
  if (!value) return null;
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return iso ? `${Number(iso[2])}/${Number(iso[3])}/${iso[1]}` : value;
}

function Field({ label, value, wide = false, testId }: { label: string; value: React.ReactNode; wide?: boolean; testId?: string }) {
  return (
    <div className={wide ? "sm:col-span-2" : ""} data-testid={testId}>
      <dt className="text-[10px] font-bold uppercase tracking-[.12em] text-[var(--text-muted)]">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold text-[var(--text-primary)]">{value || <span className="font-normal text-[var(--text-muted)]">—</span>}</dd>
    </div>
  );
}

/**
 * Screen pop for an answered call: the full lead record, notes, and one-tap
 * dispositions (keys 1–9 when you are not typing).
 */
export function LeadScreenPop({
  lead,
  status = "Connected",
  note,
  onNote,
  callbackAt,
  onCallbackAt,
  onDisposition,
  busy = false,
  autoNext,
  onAutoNext,
  nextLabel = "lead",
  dispositions = SCREEN_POP_DISPOSITIONS,
}: {
  lead: ScreenPopLead;
  status?: string;
  note: string;
  onNote: (value: string) => void;
  callbackAt: string;
  onCallbackAt: (value: string) => void;
  onDisposition: (value: string) => void;
  busy?: boolean;
  autoNext?: boolean;
  onAutoNext?: (value: boolean) => void;
  nextLabel?: string;
  dispositions?: ScreenPopDisposition[];
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (busy || event.metaKey || event.ctrlKey || event.altKey) return;
      if (target && (target.closest("input, textarea, select, [contenteditable=true]"))) return;
      const index = Number(event.key) - 1;
      const choice = Number.isInteger(index) ? dispositions[index] : undefined;
      if (!choice || (choice.value === "callback" && !callbackAt)) return;
      event.preventDefault();
      onDisposition(choice.value);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, callbackAt, dispositions, onDisposition]);

  const first = lead.firstName || lead.name.split(" ")[0] || "there";
  const place = [lead.city, [lead.state, lead.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const ageLine = [lead.age ? `${lead.age} yrs` : null, formatDob(lead.dob) ? `DOB ${formatDob(lead.dob)}` : null].filter(Boolean).join(" · ");
  const beneficiary = [lead.beneficiary, lead.beneficiaryRelationship ? `(${lead.beneficiaryRelationship})` : null].filter(Boolean).join(" ");

  return (
    <section data-testid="screen-pop" aria-live="polite" className="overflow-hidden rounded-lg border-2 border-[var(--success)] bg-[var(--surface-1)] shadow-lg">
      <header className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--success)_10%,transparent)] px-4 py-3">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--success)] px-2.5 py-1 text-[10px] font-black uppercase tracking-[.14em] text-white">
          <span className="h-1.5 w-1.5 rounded-full bg-white" /> {status}
        </span>
        <div className="min-w-0">
          <h3 data-testid="screen-pop-name" className="truncate text-2xl font-semibold text-[var(--text-primary)]">{lead.name}</h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Say: <b className="text-[var(--text-primary)]">“Hi {first}, …”</b>
            {lead.source || lead.sourceTab ? <> · from {[lead.source, lead.sourceTab ? `tab “${lead.sourceTab}”` : null].filter(Boolean).join(", ")}</> : null}
          </p>
        </div>
        <a href={lead.phone ? `tel:${lead.phone}` : undefined} className="ml-auto font-mono text-lg font-semibold text-[var(--text-primary)]">{lead.phone}</a>
      </header>

      <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            <Field label="Age / DOB" value={ageLine} testId="screen-pop-age" />
            <Field label="City / ZIP" value={place} testId="screen-pop-place" />
            <Field label="Beneficiary" value={beneficiary} testId="screen-pop-beneficiary" />
            <Field label="Coverage wanted" value={lead.coverage} testId="screen-pop-coverage" />
            <Field label="Lead date" value={formatDate(lead.leadDate)} testId="screen-pop-lead-date" />
            <Field label="Source tab" value={lead.sourceTab} testId="screen-pop-source-tab" />
            <Field label="Email" value={lead.email} />
            <Field label="Attempts" value={`${lead.attempts ?? 0}${lead.lastDisposition ? ` · last: ${lead.lastDisposition.replace(/_/g, " ")}` : ""}`} />
            {lead.coverageNotes ? <Field label="Coverage notes" value={lead.coverageNotes} wide /> : null}
            <Field label="Consent" value={lead.consent ? `${lead.consent.source}${lead.consent.written ? " (written)" : ""}` : "None on file"} wide />
          </dl>
          {lead.formAnswers?.length ? (
            <div data-testid="screen-pop-form-answers" className="rounded border border-[var(--border)] bg-[var(--surface-2)] p-3">
              <p className="text-[10px] font-black uppercase tracking-[.14em] text-[var(--text-muted)]">Form answers</p>
              <dl className="mt-2 space-y-1.5 text-xs">
                {lead.formAnswers.map((item, index) => (
                  <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
                    <dt className="text-[var(--text-secondary)]">{item.question}</dt>
                    <dd className="font-semibold text-[var(--text-primary)]">{item.answer}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
          <div className="rounded border border-[var(--border)] p-3">
            <p className="text-[10px] font-black uppercase tracking-[.14em] text-[var(--text-muted)]">Previous notes</p>
            {lead.history?.length ? (
              <ul className="mt-2 space-y-1.5 text-xs">
                {lead.history.map((item, index) => (
                  <li key={index} className="text-[var(--text-secondary)]">
                    {[formatDate(item.at), item.by].filter(Boolean).length ? <span className="text-[var(--text-muted)]">{[formatDate(item.at), item.by].filter(Boolean).join(" · ")}: </span> : null}{item.body}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-[var(--text-muted)]">No previous notes on this lead.</p>
            )}
          </div>
        </div>

        <div className="space-y-2 text-xs">
          <textarea
            aria-label="Call notes"
            value={note}
            onChange={(e) => onNote(e.target.value)}
            rows={4}
            maxLength={2000}
            placeholder="Call notes (saved to the lead's activity)"
            className="w-full rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-[var(--text-primary)]"
          />
          <label className="flex items-center gap-2 text-[var(--text-secondary)]">
            Callback at
            <input type="datetime-local" aria-label="Callback at" value={callbackAt} onChange={(e) => onCallbackAt(e.target.value)} className="rounded border border-[var(--border)] bg-[var(--surface-2)] p-1 text-[var(--text-primary)]" />
          </label>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3" role="group" aria-label="Dispositions">
            {dispositions.map((d, index) => (
              <button
                key={d.value}
                data-testid={`screen-pop-dispo-${d.value}`}
                type="button"
                title={`${d.hint} · key ${index + 1}`}
                disabled={busy || (d.value === "callback" && !callbackAt)}
                onClick={() => onDisposition(d.value)}
                className={"flex items-center justify-between gap-1 rounded border px-2.5 py-2 text-left font-semibold disabled:opacity-40 " + (d.value === "sold" ? "border-[var(--success)] text-[var(--success)]" : d.value === "dnc" ? "border-[var(--danger,#dc2626)] text-[var(--danger,#dc2626)]" : "border-[var(--border)] text-[var(--text-primary)]")}
              >
                <span>{d.label}</span>
                <kbd className="rounded border border-[var(--border)] px-1 text-[9px] font-bold text-[var(--text-muted)]">{index + 1}</kbd>
              </button>
            ))}
          </div>
          {onAutoNext ? (
            <label className="flex items-center gap-2 pt-1 text-[var(--text-muted)]">
              <input type="checkbox" checked={Boolean(autoNext)} onChange={(e) => onAutoNext(e.target.checked)} />
              Dial the next {nextLabel} after I disposition
            </label>
          ) : null}
        </div>
      </div>
    </section>
  );
}
