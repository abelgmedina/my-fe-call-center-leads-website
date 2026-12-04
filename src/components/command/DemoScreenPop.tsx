"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import type { CommandWorkspace } from "@/lib/command-crm/types";
import { LeadScreenPop, SCREEN_POP_DISPOSITIONS, type ScreenPopLead } from "./LeadScreenPop";

const AGE = (dob?: string) => {
  if (!dob) return null;
  const birth = new Date(dob);
  if (Number.isNaN(birth.valueOf())) return null;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  if (now.getMonth() < birth.getMonth() || (now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate())) age -= 1;
  return age;
};

/** Demo-mode rehearsal of the answer screen pop using fictional leads only. */
export function DemoScreenPop({ workspace, setWorkspace }: { workspace: CommandWorkspace; setWorkspace: Dispatch<SetStateAction<CommandWorkspace>> }) {
  const queue = workspace.leads.filter((lead) => lead.stage !== "Closed");
  const [index, setIndex] = useState(0);
  const [answered, setAnswered] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [callbackAt, setCallbackAt] = useState("");
  const [autoNext, setAutoNext] = useState(true);
  const lead = workspace.leads.find((item) => item.id === answered) || null;

  const card: ScreenPopLead | null = lead
    ? {
        contactId: lead.id,
        name: lead.name,
        firstName: lead.name.split(" ")[0],
        phone: lead.phone,
        email: lead.email,
        city: lead.profile?.city || null,
        state: lead.state,
        zip: lead.profile?.zip || null,
        age: AGE(lead.profile?.dob) ?? lead.age,
        dob: lead.profile?.dob || null,
        beneficiary: lead.profile?.beneficiary || null,
        beneficiaryRelationship: lead.profile?.beneficiaryRelationship || null,
        coverage: lead.profile?.coverage || null,
        leadDate: lead.profile?.leadDate || null,
        source: lead.source,
        sourceTab: lead.profile?.sourceTab || null,
        formAnswers: lead.profile?.formAnswers || [],
        consent: lead.consent === "Documented" ? { source: lead.source, capturedAt: "", written: true } : null,
        attempts: workspace.calls.filter((call) => call.leadId === lead.id).length,
        history: (() => {
          // Seeded demo events are stored newest-first; events added in this session are appended.
          const items = workspace.timeline.filter((item) => item.leadId === lead.id);
          const seeded = items.filter((item) => /^evt-\d{3}$/.test(item.id));
          const added = items.filter((item) => !/^evt-\d{3}$/.test(item.id)).reverse();
          return [...added, ...seeded]
            .slice(0, 4)
            .map((item) => ({ at: item.at, kind: item.kind, body: `${item.title}${item.detail ? ` — ${item.detail}` : ""}`, by: null }));
        })(),
      }
    : null;

  const answerNext = (from = index) => {
    const next = queue[from % Math.max(queue.length, 1)];
    if (!next) return;
    setAnswered(next.id);
    setIndex(from + 1);
  };

  const dispose = (value: string) => {
    if (!lead) return;
    const label = SCREEN_POP_DISPOSITIONS.find((d) => d.value === value)?.label || value;
    setWorkspace((current) => ({
      ...current,
      calls: [{ id: `call-demo-pop-${current.calls.length + 1}`, leadId: lead.id, leadName: lead.name, direction: "Outbound", disposition: label, at: "Just now", duration: "Demo", note: note || "Demo screen-pop disposition." }, ...current.calls],
      timeline: [...current.timeline, { id: `evt-pop-${current.timeline.length + 1}`, leadId: lead.id, kind: "disposition", title: `Dialer disposition · ${label}`, detail: note || "No phone call was placed.", at: "Just now" }],
    }));
    setNote("");
    setCallbackAt("");
    setAnswered(null);
    if (autoNext) answerNext();
  };

  return (
    <div data-testid="demo-screen-pop" className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] p-3 text-xs text-[var(--text-secondary)]">
        <span className="font-semibold text-[var(--text-primary)]">Screen pop rehearsal</span>
        <span>Fictional leads · no call is placed. A real answer pops the same card.</span>
        <button type="button" onClick={() => answerNext()} disabled={!queue.length} className="ml-auto rounded bg-[var(--success)] px-3 py-1.5 font-bold text-white disabled:opacity-40">
          Simulate an answer
        </button>
      </div>
      {card ? (
        <LeadScreenPop
          lead={card}
          status="Answered · demo"
          note={note}
          onNote={setNote}
          callbackAt={callbackAt}
          onCallbackAt={setCallbackAt}
          onDisposition={dispose}
          autoNext={autoNext}
          onAutoNext={setAutoNext}
        />
      ) : null}
    </div>
  );
}
