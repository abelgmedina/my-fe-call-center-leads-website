'use client';

import { useEffect, useMemo, useState } from 'react';
import { DemoSmartQuoterView } from './DemoSmartQuoter';
import type { CommandLead, LeadStage } from '@/lib/command-crm/types';
import type { CommandViewProps } from './types';
import { LeadTasks } from './LeadTasks';
import { googleSheetEmbedUrl, normalizeGoogleSheetUrl } from '@/lib/command-crm/agent-sheet';
import { CsvLeadImport } from './CsvLeadImport';

const STAGES: LeadStage[] = ['New', 'Contacted', 'Quoted', 'Appointment', 'Application', 'Closed'];

export function money(value: number) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
}

export function Panel({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-lg border border-[var(--border)] bg-[var(--surface-1)] ${className}`}>{children}</section>;
}

export function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="text-[10px] font-black uppercase tracking-[0.16em] text-blue-300">{children}</p>;
}

function StagePill({ stage }: { stage: LeadStage }) {
  const styles: Record<LeadStage, string> = {
    New: 'border-blue-400/25 bg-blue-400/10 text-blue-200',
    Contacted: 'border-amber-400/25 bg-amber-400/10 text-amber-100',
    Quoted: 'border-violet-400/25 bg-violet-400/10 text-violet-100',
    Appointment: 'border-cyan-400/25 bg-cyan-400/10 text-cyan-100',
    Application: 'border-orange-400/25 bg-orange-400/10 text-orange-100',
    Closed: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-100',
  };
  return <span className={`inline-flex rounded-full border px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.1em] ${styles[stage]}`}>{stage}</span>;
}

function LeadName({ lead }: { lead: CommandLead }) {
  return <div><p className="font-semibold text-[var(--text-primary)]">{lead.name}</p><p className="mt-0.5 text-xs text-[var(--text-muted)]">{lead.phone} · {lead.state} · score {lead.score}</p></div>;
}

type SheetProfile = { id: string; name: string; googleSheetUrl: string | null };

function MySheetTab({ demoEnabled, isOwner }: Pick<CommandViewProps, 'demoEnabled' | 'isOwner'>) {
  const [profile, setProfile] = useState<SheetProfile | null>(null);
  const [profiles, setProfiles] = useState<SheetProfile[]>([]);
  const [targetId, setTargetId] = useState('');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(!demoEnabled);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (demoEnabled) return;
    let current = true;
    void fetch('/api/command/agent-sheet', { cache: 'no-store' })
      .then(async (response) => {
        const payload = await response.json().catch(() => null) as { profile?: SheetProfile; profiles?: SheetProfile[]; error?: string } | null;
        if (!response.ok || !payload?.profile) throw new Error(payload?.error || 'My Sheet could not be loaded.');
        if (!current) return;
        setProfile(payload.profile);
        setProfiles(payload.profiles || []);
        setTargetId(payload.profile.id);
        setInput(payload.profile.googleSheetUrl || '');
      })
      .catch((error: unknown) => { if (current) setNotice(error instanceof Error ? error.message : 'My Sheet could not be loaded.'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [demoEnabled]);

  const active = isOwner ? profiles.find((item) => item.id === targetId) || profile : profile;

  function chooseProfile(id: string) {
    const next = profiles.find((item) => item.id === id);
    setTargetId(id);
    setInput(next?.googleSheetUrl || '');
    setEditing(false);
    setNotice('');
  }

  async function save(value: string | null) {
    if (!active || saving) return;
    const normalized = value === null ? null : normalizeGoogleSheetUrl(value);
    if (value !== null && !normalized) {
      setNotice('Use a valid https://docs.google.com/spreadsheets/ URL.');
      return;
    }
    setSaving(true);
    setNotice('');
    try {
      const response = await fetch('/api/command/agent-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: normalized, ...(isOwner ? { profileId: active.id } : {}) }),
      });
      const payload = await response.json().catch(() => null) as { googleSheetUrl?: string | null; error?: string } | null;
      if (!response.ok || !payload || !Object.prototype.hasOwnProperty.call(payload, 'googleSheetUrl')) throw new Error(payload?.error || 'My Sheet could not be saved.');
      const googleSheetUrl = payload.googleSheetUrl ?? null;
      setProfile((current) => current?.id === active.id ? { ...current, googleSheetUrl } : current);
      setProfiles((current) => current.map((item) => item.id === active.id ? { ...item, googleSheetUrl } : item));
      setInput(googleSheetUrl || '');
      setEditing(false);
      setNotice(googleSheetUrl ? 'Google Sheet saved.' : 'Google Sheet cleared.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'My Sheet could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  if (demoEnabled) return <Panel className="p-6"><Eyebrow>My Sheet · Preview demo</Eyebrow><h2 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">Your Google Sheet is not connected in demo mode.</h2><p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--text-secondary)]">Preview demo — paste a Google Sheet URL in durable Preview to embed it here. This fictional demo does not invent, request, or save a live Google Sheet URL.</p></Panel>;
  if (loading) return <Panel className="p-6 text-sm text-[var(--text-muted)]">Loading your durable Preview sheet settings…</Panel>;
  if (!active) return <Panel className="p-6"><Eyebrow>My Sheet</Eyebrow><p role="status" className="mt-3 text-sm text-amber-100">{notice || 'Your Command profile is missing, so a sheet cannot be configured yet.'}</p></Panel>;

  const sheetUrl = active.googleSheetUrl;
  return <div className="space-y-4">
    <Panel className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><Eyebrow>My Sheet · durable Preview</Eyebrow><h2 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">{isOwner && active.id !== profile?.id ? active.name + '\'s Google Sheet' : 'Your Google Sheet'}</h2><p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--text-secondary)]">You must be signed into Google in this browser and already have access to the spreadsheet. Upline Command does not sign you in or call the Google API.</p></div>
        {sheetUrl ? <a href={sheetUrl} target="_blank" rel="noopener noreferrer" className="rounded-md border border-blue-400/35 bg-blue-500/10 px-3 py-2 text-xs font-bold text-blue-100 hover:bg-blue-500/20">Open in Google Sheets ↗</a> : null}
      </div>
      {isOwner ? <label className="mt-5 block max-w-md text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">Sheet owner<select value={targetId} onChange={(event) => chooseProfile(event.target.value)} className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]">{profiles.map((item) => <option key={item.id} value={item.id}>{item.id === profile?.id ? 'My Sheet · ' : ''}{item.name}</option>)}</select></label> : null}
      {!sheetUrl || editing ? <div className="mt-5 max-w-3xl"><label className="block text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">Google Sheets URL<input value={input} onChange={(event) => setInput(event.target.value)} maxLength={2048} placeholder="https://docs.google.com/spreadsheets/d/..." className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]" /></label><div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={saving || !input.trim()} onClick={() => { void save(input); }} className="rounded-md bg-blue-500 px-3 py-2 text-xs font-bold text-[var(--text-primary)] disabled:opacity-40">{saving ? 'Saving…' : 'Save Google Sheet'}</button>{sheetUrl ? <button type="button" disabled={saving} onClick={() => { setInput(sheetUrl); setEditing(false); }} className="rounded-md border border-[var(--border)] px-3 py-2 text-xs font-bold text-[var(--text-secondary)] disabled:opacity-40">Cancel</button> : null}</div></div> : <div className="mt-5 flex flex-wrap gap-2"><button type="button" onClick={() => setEditing(true)} className="rounded-md border border-blue-400/35 px-3 py-2 text-xs font-bold text-blue-100 hover:bg-blue-500/10">Change sheet</button><button type="button" disabled={saving} onClick={() => { void save(null); }} className="rounded-md border border-[var(--border)] px-3 py-2 text-xs font-bold text-[var(--text-secondary)] disabled:opacity-40">Clear sheet</button></div>}
      {notice ? <p role="status" className="mt-4 text-xs text-amber-100">{notice}</p> : null}
    </Panel>
    {sheetUrl ? <Panel className="overflow-hidden p-1"><iframe src={googleSheetEmbedUrl(sheetUrl)} title="Google Sheet" className="min-h-[640px] w-full rounded-md border-0 bg-[var(--surface-2)]" sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-popups-to-escape-sandbox" />{/* Google Sheets needs scripts, same-origin, forms, and popup navigation for signed-in embedded use. */}</Panel> : null}
    {sheetUrl ? <p className="text-xs leading-5 text-[var(--text-muted)]">Google may block editing private sheets inside an iframe. Use the fallback link above if the embedded view is unavailable.</p> : null}
  </div>;
}

function CallbackEditor({ value, setValue, onSave, disabled }: { value: string; setValue: (value: string) => void; onSave: () => void; disabled: boolean }) {
  return <div className="mt-3 flex gap-2"><input type="datetime-local" value={value} onChange={(event) => setValue(event.target.value)} disabled={disabled} className="min-w-0 flex-1 rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-2 py-1.5 text-xs text-[var(--text-primary)]" /><button type="button" disabled={disabled || !value} onClick={onSave} className="rounded-md border border-blue-400/35 px-2 py-1.5 text-[10px] font-bold text-blue-100 disabled:opacity-40">Set callback</button></div>;
}

export function LeadsView({ workspace, setWorkspace, demoEnabled, mutate, liveData, isOwner }: CommandViewProps) {
  const [query, setQuery] = useState('');
  const [stage, setStage] = useState<LeadStage | 'All'>('All');
  const [mode, setMode] = useState<'list' | 'kanban'>('list');
  const [tab, setTab] = useState<'leads' | 'sheet'>('leads');
  const [selectedId, setSelectedId] = useState<string | null>(workspace.leads[0]?.id || null);
  const [note, setNote] = useState('');
  const [callbackAt, setCallbackAt] = useState('');
  const [disposition, setDisposition] = useState('Follow-up scheduled');
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);

  const leads = useMemo(() => workspace.leads.filter((lead) => {
    const needle = query.trim().toLowerCase();
    const matchesText = !needle || [lead.name, lead.phone, lead.email, lead.source, lead.assignedTo].join(' ').toLowerCase().includes(needle);
    return matchesText && (stage === 'All' || lead.stage === stage);
  }), [workspace.leads, query, stage]);
  const selected = workspace.leads.find((lead) => lead.id === selectedId) || leads[0] || null;
  const selectedTimeline = selected ? workspace.timeline.filter((item) => item.leadId === selected.id) : [];
  const selectedQuotes = selected ? workspace.quotes.filter((quote) => quote.leadId === selected.id) : [];

  async function saveDurable(mutation: Parameters<typeof mutate>[0], success: string) {
    if (saving) return false;
    setSaving(true);
    setStatus('');
    try {
      await mutate(mutation);
      setStatus(success);
      return true;
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'The lead change could not be saved.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function updateLead(id: string, patch: Partial<CommandLead>) {
    if (!demoEnabled) {
      if (patch.stage) await saveDurable({ type: 'lead.update', leadId: id, stage: patch.stage }, 'Pipeline stage saved.');
      return;
    }
    setWorkspace((current) => ({ ...current, leads: current.leads.map((lead) => lead.id === id ? { ...lead, ...patch, lastActivity: 'Just now · preview' } : lead) }));
  }

  async function assignLead(id: string, assignment: string) {
    if (!demoEnabled) {
      await saveDurable({ type: 'lead.update', leadId: id, assignedProfileId: assignment || null }, 'Lead assignment saved.');
      return;
    }
    updateLead(id, { assignedTo: assignment || 'Unassigned', assignedProfileId: undefined });
  }

  async function scheduleCallback(id: string, at: string) {
    if (!at) return;
    if (!demoEnabled) {
      const saved = await saveDurable({ type: 'lead.update', leadId: id, callbackAt: at }, 'Callback saved.');
      if (saved) {
        setCallbackAt('');
      }
      return;
    }
    const label = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(at));
    updateLead(id, { callbackAt: label });
    setCallbackAt('');
    setStatus('Preview callback saved.');
  }

  async function addTimeline(kind: 'note' | 'disposition', title: string, detail: string) {
    if (!selected || !detail.trim()) return;
    if (!demoEnabled) {
      const saved = await saveDurable({ type: 'lead.activity', leadId: selected.id, kind: kind === 'note' ? 'note' : 'system', title, detail: detail.trim() }, kind === 'note' ? 'Note saved.' : 'Disposition saved.');
      if (saved) setNote('');
      return;
    }
    const item = { id: `evt-demo-${selected.id}-${workspace.timeline.length + 1}`, leadId: selected.id, kind, title, detail: detail.trim(), at: 'Just now · preview' } as const;
    setWorkspace((current) => ({ ...current, timeline: [item, ...current.timeline], leads: current.leads.map((lead) => lead.id === selected.id ? { ...lead, lastActivity: 'Just now · preview' } : lead) }));
    setStatus(kind === 'note' ? 'Preview note added to the lead timeline.' : 'Preview disposition recorded.');
    setNote('');
  }

  function simulateInbound() {
    if (!demoEnabled) return;
    const id = `lead-demo-${workspace.leads.filter((lead) => lead.id.startsWith('lead-demo-')).length + 1}`;
    const intakeLead: CommandLead = {
      id,
      name: 'Sam Harper · Demo',
      phone: '(555) 010-0444',
      email: 'sam.harper@example.test',
      state: 'CA',
      age: 65,
      source: 'Facebook Lead Form · Simulated webhook',
      stage: 'New',
      assignedTo: workspace.agents[0]?.name || 'Unassigned',
      score: 86,
      consent: 'Documented',
      callbackAt: 'Today · next available block',
      lastActivity: 'Just now · simulated intake',
      tags: ['inbound', 'simulated'],
    };
    setWorkspace((current) => ({
      ...current,
      leads: [intakeLead, ...current.leads],
      timeline: [{ id: `evt-intake-${workspace.timeline.length + 1}`, leadId: id, kind: 'note', title: 'Simulated inbound intake', detail: 'Fictional Facebook lead event was added locally. No webhook or Sheets adapter was called.', at: 'Just now · preview' }, ...current.timeline],
    }));
    setSelectedId(id);
    setStatus('Simulated inbound lead added locally. The real Sheets/webhook adapter remains unconfigured.');
  }

  return <div className="space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><Eyebrow>Pipeline command</Eyebrow><h1 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">Leads</h1><p className="mt-1 text-sm text-[var(--text-secondary)]">{liveData ? 'One durable record for notes, quote preparation, ownership, and next action.' : 'One fictional lead record for calls, texts, notes, quotes, ownership, and next action.'}</p></div>
      <button type="button" onClick={simulateInbound} disabled={!demoEnabled} className="rounded-md bg-blue-500 px-3 py-2 text-xs font-bold text-[var(--text-primary)] shadow-[0_8px_22px_rgba(59,130,246,0.25)] hover:bg-blue-400 disabled:cursor-not-allowed disabled:opacity-40">+ Simulate FB lead intake</button>
    </div>
    {!demoEnabled ? <CsvLeadImport isOwner={isOwner} agents={workspace.agents.map((agent) => ({ id: agent.id, name: agent.name }))} /> : null}
    <div className="flex w-fit rounded-md border border-[var(--border)] bg-[var(--surface-1)] p-1" role="tablist" aria-label="Leads views"><button type="button" role="tab" aria-selected={tab === 'leads'} onClick={() => setTab('leads')} className={`rounded px-3 py-2 text-xs font-bold ${tab === 'leads' ? 'bg-blue-500 text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}>Lead list</button><button type="button" role="tab" aria-selected={tab === 'sheet'} onClick={() => setTab('sheet')} className={`rounded px-3 py-2 text-xs font-bold ${tab === 'sheet' ? 'bg-blue-500 text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}>My Sheet</button></div>
    {tab === 'leads' ? <>
    <Panel className="p-3"><div className="flex flex-wrap items-center gap-2"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search lead, phone, source, or agent" className="min-w-[220px] flex-1 rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]" /><select value={stage} onChange={(event) => setStage(event.target.value as LeadStage | 'All')} className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)]"><option>All</option>{STAGES.map((value) => <option key={value}>{value}</option>)}</select><div className="ml-auto flex rounded-md border border-[var(--border)] p-0.5"><button type="button" onClick={() => setMode('list')} className={`rounded px-2 py-1.5 text-[10px] font-bold uppercase ${mode === 'list' ? 'bg-blue-500 text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}>List</button><button type="button" onClick={() => setMode('kanban')} className={`rounded px-2 py-1.5 text-[10px] font-bold uppercase ${mode === 'kanban' ? 'bg-blue-500 text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}>Kanban</button></div></div></Panel>
    {status ? <div role="status" className="rounded-md border border-blue-400/20 bg-blue-500/[0.08] px-3 py-2 text-xs text-blue-100">{status}</div> : null}

    {mode === 'kanban' ? <div className="grid gap-3 overflow-x-auto xl:grid-cols-6">{STAGES.map((column) => <Panel key={column} className="min-w-[210px] p-3"><div className="flex items-center justify-between"><StagePill stage={column} /><span className="text-xs text-[var(--text-muted)]">{leads.filter((lead) => lead.stage === column).length}</span></div><div className="mt-3 space-y-2">{leads.filter((lead) => lead.stage === column).map((lead) => <button type="button" key={lead.id} onClick={() => setSelectedId(lead.id)} className={`w-full rounded-md border p-3 text-left transition ${lead.id === selected?.id ? 'border-blue-400/50 bg-blue-500/[0.09]' : 'border-[var(--border)] bg-[var(--surface-2)] hover:border-[var(--border-strong)]'}`}><LeadName lead={lead} /><p className="mt-3 text-[10px] font-semibold text-[var(--text-muted)]">{lead.callbackAt}</p></button>)}{!leads.some((lead) => lead.stage === column) ? <p className="py-4 text-center text-xs text-[var(--text-muted)]">No records</p> : null}</div></Panel>)}</div> : <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_420px]"><Panel className="overflow-hidden"><div className="grid grid-cols-[minmax(160px,1.3fr)_100px_118px_120px_40px] gap-3 border-b border-[var(--border)] px-4 py-3 text-[9px] font-black uppercase tracking-[0.14em] text-[var(--text-muted)]"><span>Lead</span><span>Stage</span><span>Owner</span><span>Next action</span><span /></div>{leads.map((lead) => <button type="button" key={lead.id} onClick={() => setSelectedId(lead.id)} className={`grid w-full grid-cols-[minmax(160px,1.3fr)_100px_118px_120px_40px] gap-3 border-b border-[var(--border)] px-4 py-3 text-left transition last:border-0 ${lead.id === selected?.id ? 'bg-blue-500/[0.08]' : 'hover:bg-[var(--surface-2)]'}`}><LeadName lead={lead} /><span className="self-center"><StagePill stage={lead.stage} /></span><span className="self-center truncate text-xs text-[var(--text-secondary)]">{lead.assignedTo}</span><span className="self-center text-xs text-[var(--text-muted)]">{lead.callbackAt}</span><span className="self-center text-right text-blue-300">›</span></button>)}{!leads.length ? <p className="p-6 text-sm text-[var(--text-muted)]">No fictional leads match this filter.</p> : null}</Panel>
      <LeadDetail lead={selected} timeline={selectedTimeline} quotes={selectedQuotes} agents={workspace.agents.map((agent) => ({ id: agent.id, name: agent.name }))} demoEnabled={demoEnabled} assignmentDisabled={!demoEnabled && !isOwner} callbackAt={callbackAt} setCallbackAt={setCallbackAt} onCallback={() => selected && scheduleCallback(selected.id, callbackAt)} note={note} setNote={setNote} disposition={disposition} setDisposition={setDisposition} onAssign={(assignedTo) => selected && assignLead(selected.id, assignedTo)} onStage={(nextStage) => selected && updateLead(selected.id, { stage: nextStage })} onNote={() => addTimeline('note', liveData ? 'Lead note' : 'Preview note', note)} onDisposition={() => addTimeline('disposition', disposition, `Disposition: ${disposition}`)} disabled={saving} /></div>}
    {mode === 'kanban' && selected ? <LeadDetail lead={selected} timeline={selectedTimeline} quotes={selectedQuotes} agents={workspace.agents.map((agent) => ({ id: agent.id, name: agent.name }))} demoEnabled={demoEnabled} assignmentDisabled={!demoEnabled && !isOwner} callbackAt={callbackAt} setCallbackAt={setCallbackAt} onCallback={() => scheduleCallback(selected.id, callbackAt)} note={note} setNote={setNote} disposition={disposition} setDisposition={setDisposition} onAssign={(assignedTo) => assignLead(selected.id, assignedTo)} onStage={(nextStage) => updateLead(selected.id, { stage: nextStage })} onNote={() => addTimeline('note', liveData ? 'Lead note' : 'Preview note', note)} onDisposition={() => addTimeline('disposition', disposition, `Disposition: ${disposition}`)} disabled={saving} /> : null}
    </> : <MySheetTab demoEnabled={demoEnabled} isOwner={isOwner} />}
  </div>;
}

function LeadDetail({ lead, timeline, quotes, agents, demoEnabled, assignmentDisabled, callbackAt, setCallbackAt, onCallback, note, setNote, disposition, setDisposition, onAssign, onStage, onNote, onDisposition, disabled }: { lead: CommandLead | null; timeline: Array<{ id: string; kind: string; title: string; detail: string; at: string }>; quotes: Array<{ id: string; carrier: string; faceAmount: number; monthlyPremium: number; tier: string }>; agents: Array<{ id: string; name: string }>; demoEnabled: boolean; assignmentDisabled: boolean; callbackAt: string; setCallbackAt: (value: string) => void; onCallback: () => void; note: string; setNote: (value: string) => void; disposition: string; setDisposition: (value: string) => void; onAssign: (value: string) => void; onStage: (value: LeadStage) => void; onNote: () => void; onDisposition: () => void; disabled: boolean }) {
  if (!lead) return <Panel className="p-5 text-sm text-[var(--text-muted)]">Select a lead to open its preview record.</Panel>;
  const selectedAssignment = demoEnabled ? lead.assignedTo : lead.assignedProfileId || '';
  return <Panel className="p-4"><div className="flex items-start justify-between gap-3"><div><Eyebrow>Lead record</Eyebrow><h2 className="mt-2 text-lg font-semibold text-[var(--text-primary)]">{lead.name}</h2><p className="mt-1 text-xs text-[var(--text-muted)]">{lead.phone} · {lead.email}</p></div><StagePill stage={lead.stage} /></div><div className="mt-4 grid grid-cols-2 gap-2"><label className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">Assigned agent<select value={selectedAssignment} onChange={(event) => onAssign(event.target.value)} disabled={disabled || assignmentDisabled} className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]"><option value="">Unassigned</option>{agents.map((agent) => <option key={agent.id} value={demoEnabled ? agent.name : agent.id}>{agent.name}</option>)}</select></label><label className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">Pipeline stage<select value={lead.stage} onChange={(event) => onStage(event.target.value as LeadStage)} disabled={disabled} className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]">{STAGES.map((item) => <option key={item}>{item}</option>)}</select></label></div><div className="mt-4 rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-3"><p className="text-[9px] font-black uppercase tracking-[0.13em] text-[var(--text-muted)]">Permission & next action</p><p className="mt-2 text-xs text-[var(--text-secondary)]">Consent: <span className={lead.consent === 'Documented' ? 'text-emerald-300' : 'text-amber-200'}>{lead.consent}</span> · {lead.callbackAt}</p><CallbackEditor value={callbackAt} setValue={setCallbackAt} onSave={onCallback} disabled={disabled} /></div><div className="mt-4"><p className="text-[9px] font-black uppercase tracking-[0.13em] text-blue-300">Timeline</p><div className="mt-2 max-h-56 space-y-2 overflow-y-auto pr-1">{timeline.map((event) => <div key={event.id} className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2.5"><div className="flex items-center justify-between gap-2"><span className="text-[10px] font-bold uppercase tracking-wide text-blue-200">{event.kind}</span><span className="text-[10px] text-[var(--text-muted)]">{event.at}</span></div><p className="mt-1 text-xs font-semibold text-[var(--text-primary)]">{event.title}</p><p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">{event.detail}</p></div>)}{!timeline.length ? <p className="py-4 text-center text-xs text-[var(--text-muted)]">No timeline activity yet.</p> : null}</div></div><div className="mt-4"><p className="text-[9px] font-black uppercase tracking-[0.13em] text-blue-300">Saved quotes</p><div className="mt-2 space-y-2">{quotes.map((quote) => <div key={quote.id} className="flex justify-between rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs"><span className="text-[var(--text-secondary)]">{quote.carrier} · {quote.tier}</span><span className="text-blue-100">{quote.monthlyPremium > 0 ? `${money(quote.faceAmount)} / ${money(quote.monthlyPremium)} mo` : `${money(quote.faceAmount)} · manual premium entry required`}</span></div>)}{!quotes.length ? <p className="text-xs text-[var(--text-muted)]">No quote preparation saved.</p> : null}</div></div><div className="mt-4 border-t border-[var(--border)] pt-4"><textarea value={note} onChange={(event) => setNote(event.target.value)} disabled={disabled} placeholder="Add a private note…" className="min-h-20 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]" /><div className="mt-2 flex gap-2"><button type="button" disabled={disabled || !note.trim()} onClick={onNote} className="rounded-md border border-blue-400/35 px-2.5 py-2 text-xs font-semibold text-blue-100 hover:bg-blue-500/10 disabled:opacity-40">Add note</button><select value={disposition} onChange={(event) => setDisposition(event.target.value)} disabled={disabled} className="min-w-0 flex-1 rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-2 text-xs text-[var(--text-secondary)]"><option>Follow-up scheduled</option><option>No answer</option><option>Appointment set</option><option>Not interested</option></select><button type="button" onClick={onDisposition} disabled={disabled} className="rounded-md bg-white/[0.08] px-2.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-1)] disabled:opacity-40">Log</button></div></div>{!demoEnabled ? <LeadTasks key={lead.id} leadId={lead.id} /> : null}</Panel>;
}

export type QuoteProduct = 'Final Expense' | 'Term';

export function SmartQuoterView(props: CommandViewProps) {
  return props.demoEnabled ? <DemoSmartQuoterView {...props} /> : <ManualQuotePrep workspace={props.workspace} mutate={props.mutate} isOwner={props.isOwner} />;
}

/** Durable mode has no premium calculation. Owners may register approved source references only. */
function ManualQuotePrep({ workspace, mutate, isOwner }: Pick<CommandViewProps, 'workspace' | 'mutate' | 'isOwner'>) {
  const [leadId, setLeadId] = useState(workspace.leads[0]?.id || '');
  const [product, setProduct] = useState<QuoteProduct>('Final Expense');
  const [age, setAge] = useState('');
  const [state, setState] = useState('');
  const [faceAmount, setFaceAmount] = useState('');
  const [budget, setBudget] = useState('');
  const [notes, setNotes] = useState('');
  const [referenceProduct, setReferenceProduct] = useState('');
  const [referenceCarrier, setReferenceCarrier] = useState('');
  const [referenceSource, setReferenceSource] = useState('');
  const [referenceDate, setReferenceDate] = useState('');
  const [referenceUrl, setReferenceUrl] = useState('');
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const lead = workspace.leads.find((item) => item.id === leadId);
  async function save() {
    if (!lead || saving) return;
    setSaving(true); setStatus('');
    try {
      await mutate({ type: 'quote.save', leadId, intake: { product, age, state, faceAmount, budget }, notes, status: 'needs_review' });
      setStatus('Quote preparation saved. This CRM did not calculate or store a premium.');
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Quote preparation could not be saved.'); }
    finally { setSaving(false); }
  }
  async function saveReference() {
    if (!isOwner || saving) return;
    setSaving(true); setStatus('');
    try {
      await mutate({ type: 'rate-reference.save', product: referenceProduct, carrier: referenceCarrier, source: referenceSource, effectiveDate: referenceDate, sourceUrl: referenceUrl || null });
      setReferenceProduct(''); setReferenceCarrier(''); setReferenceSource(''); setReferenceDate(''); setReferenceUrl('');
      setStatus('Approved rate source reference saved. It contains no premium calculation.');
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Rate source reference could not be saved.'); }
    finally { setSaving(false); }
  }
  return <div className="space-y-5"><div><Eyebrow>Licensed workflow · durable prep</Eyebrow><h1 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">Smart Quoter</h1><p className="mt-1 text-sm text-[var(--text-secondary)]">Preparation and approved source references only. This CRM never estimates eligibility or premiums.</p></div><div className="grid gap-5 xl:grid-cols-[420px_minmax(0,1fr)]"><Panel className="p-4"><p className="text-sm font-semibold text-[var(--text-primary)]">Quote preparation</p><div className="mt-4 grid grid-cols-2 gap-3"><label className="col-span-2 text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">Lead<select value={leadId} onChange={(event) => setLeadId(event.target.value)} className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]">{workspace.leads.map((item) => <option value={item.id} key={item.id}>{item.name} · {item.state}</option>)}</select></label><label className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">Product<select value={product} onChange={(event) => setProduct(event.target.value as QuoteProduct)} className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]"><option>Final Expense</option><option>Term</option></select></label><label className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">Age<input value={age} onChange={(event) => setAge(event.target.value)} inputMode="numeric" className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]" /></label><label className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">State<input value={state} onChange={(event) => setState(event.target.value.toUpperCase())} maxLength={2} className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]" /></label><label className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">Requested face amount<input value={faceAmount} onChange={(event) => setFaceAmount(event.target.value)} inputMode="numeric" className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]" /></label><label className="col-span-2 text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">Budget goal (optional)<input value={budget} onChange={(event) => setBudget(event.target.value)} inputMode="decimal" className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]" /></label></div><label className="mt-3 block text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">Licensed-agent notes<textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={4000} placeholder="Use approved material; do not add health, banking, or SSN data." className="mt-1 min-h-28 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]" /></label><button type="button" onClick={() => { void save(); }} disabled={!lead || saving} className="mt-4 w-full rounded-md bg-blue-500 px-3 py-2.5 text-sm font-bold text-[var(--text-primary)] disabled:opacity-40">{saving ? 'Saving…' : 'Save quote preparation'}</button></Panel><div className="space-y-4"><Panel className="p-5"><Eyebrow>Approved rate sources</Eyebrow><h2 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">{workspace.rateReferences.length ? 'Reference library' : 'No approved rate source registered'}</h2><p className="mt-3 text-sm leading-6 text-[var(--text-secondary)]">These references identify owner-approved source material only. They never produce a premium, recommendation, eligibility result, or application decision.</p><div className="mt-4 space-y-2">{workspace.rateReferences.map((reference) => <div key={reference.id} className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-3"><p className="text-sm font-semibold text-[var(--text-primary)]">{reference.product}{reference.carrier ? ' · ' + reference.carrier : ''}</p><p className="mt-1 text-xs text-[var(--text-secondary)]">Source: {reference.source} · effective {reference.effectiveDate}</p>{reference.sourceUrl ? <a href={reference.sourceUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs font-semibold text-blue-200 hover:text-[var(--text-primary)]">Open approved source ↗</a> : null}</div>)}{!workspace.rateReferences.length ? <div className="rounded-md border border-amber-400/20 bg-amber-500/[0.06] p-4 text-sm leading-6 text-amber-100">Use an approved carrier illustration or rater before presenting any premium. Until an owner records an approved source, this workflow remains manual and no premium is shown.</div> : null}</div></Panel>{isOwner ? <Panel className="p-5"><p className="text-sm font-semibold text-[var(--text-primary)]">Register approved rate source</p><p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">Owner-managed reference record; do not enter rates or premiums here.</p><div className="mt-3 grid gap-2 md:grid-cols-2"><input value={referenceProduct} onChange={(event) => setReferenceProduct(event.target.value)} placeholder="Product" className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)]" /><input value={referenceCarrier} onChange={(event) => setReferenceCarrier(event.target.value)} placeholder="Carrier (optional)" className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)]" /><input value={referenceSource} onChange={(event) => setReferenceSource(event.target.value)} placeholder="Approved source name" className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)]" /><input type="date" value={referenceDate} onChange={(event) => setReferenceDate(event.target.value)} className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)]" /><input value={referenceUrl} onChange={(event) => setReferenceUrl(event.target.value)} placeholder="Approved source URL (optional)" className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)] md:col-span-2" /></div><button type="button" disabled={saving || !referenceProduct.trim() || !referenceSource.trim() || !referenceDate} onClick={() => { void saveReference(); }} className="mt-3 rounded-md border border-blue-400/35 bg-blue-500/10 px-3 py-2 text-xs font-bold text-blue-100 disabled:opacity-40">Save source reference</button></Panel> : null}</div></div>{status ? <p role="status" className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 text-sm text-[var(--text-secondary)]">{status}</p> : null}</div>;
}

export function LogSaleView({ workspace, setWorkspace, demoEnabled, mutate, liveData }: CommandViewProps) {
  const [leadId, setLeadId] = useState(workspace.leads[0]?.id || '');
  const [carrier, setCarrier] = useState(demoEnabled ? 'Harbor Mutual · illustrative' : '');
  const [product, setProduct] = useState('Final Expense');
  const [faceAmount, setFaceAmount] = useState('10000');
  const [premium, setPremium] = useState(demoEnabled ? '58' : '');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [status, setStatus] = useState<'Active' | 'Pending' | 'Lapse risk' | 'Draft'>('Pending');
  const [draftDate, setDraftDate] = useState('');
  const [writingNumber, setWritingNumber] = useState(demoEnabled ? 'DEMO-ACCT-104' : '');
  const [saved, setSaved] = useState('');
  const [saving, setSaving] = useState(false);
  const lead = workspace.leads.find((item) => item.id === leadId);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!lead || saving) return;
    const monthlyPremium = Math.max(0, Number(premium) || 0);
    const face = Math.max(0, Number(faceAmount) || 0);
    if (!demoEnabled) {
      setSaving(true);
      setSaved('');
      try {
        await mutate({ type: 'policy.log', leadId: lead.id, carrier, product, faceAmount: face, monthlyPremium: premium.trim() ? monthlyPremium : null, annualPremium: premium.trim() ? monthlyPremium * 12 : null, effectiveDate: effectiveDate || null, status, writingNumber, lapseRisk: status === 'Lapse risk' });
        setSaved('Policy record saved to the durable Book of Business.');
      } catch (error) {
        setSaved(error instanceof Error ? error.message : 'Policy record could not be saved.');
      } finally {
        setSaving(false);
      }
      return;
    }
    const id = `pol-demo-${workspace.policies.length + 1}`;
    setWorkspace((current) => ({
      ...current,
      policies: [{ id, leadId: lead.id, client: lead.name, carrier, product, faceAmount: face, premium: monthlyPremium, annualPremium: Math.round(monthlyPremium * 12 * 100) / 100, effectiveDate, status, draftDate, writingNumber, lapseRisk: status === 'Lapse risk' }, ...current.policies],
      timeline: [{ id: `evt-sale-${workspace.timeline.length + 1}`, leadId: lead.id, kind: 'note', title: 'Preview sale logged', detail: `${product} · ${money(face)} face · ${money(monthlyPremium)} monthly. Fictional policy record only.`, at: 'Just now · preview' }, ...current.timeline],
      leads: current.leads.map((item) => item.id === lead.id ? { ...item, stage: status === 'Draft' ? item.stage : 'Closed', lastActivity: 'Just now · preview' } : item),
    }));
    setSaved(`Saved fictional policy ${id.slice(-6)}. Home and Book of Business totals now include it in this browser.`);
  }

  return <div className="space-y-5"><div><Eyebrow>{liveData ? 'Policy record · durable ledger' : 'Policy record · preview simulation'}</Eyebrow><h1 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">Log a Sale</h1><p className="mt-1 text-sm text-[var(--text-secondary)]">{liveData ? 'Log a manually verified policy record. This does not submit an application or create a carrier policy.' : 'Create a fictional policy record that feeds the preview KPIs and Book of Business.'}</p></div><div className="grid gap-5 xl:grid-cols-[minmax(0,720px)_1fr]"><Panel className="p-5"><form onSubmit={(event) => { void submit(event); }} className="grid gap-4 sm:grid-cols-2" aria-busy={saving}><fieldset disabled={saving} className="contents"><label className="sm:col-span-2 text-[10px] font-bold uppercase tracking-[0.13em] text-[var(--text-muted)]">Client / lead<select value={leadId} onChange={(event) => setLeadId(event.target.value)} className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2.5 text-sm text-[var(--text-primary)]">{workspace.leads.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.state}</option>)}</select></label><label className="text-[10px] font-bold uppercase tracking-[0.13em] text-[var(--text-muted)]">{liveData ? 'Carrier' : 'Illustrative carrier'}<input value={carrier} onChange={(event) => setCarrier(event.target.value)} className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2.5 text-sm text-[var(--text-primary)]" /></label><label className="text-[10px] font-bold uppercase tracking-[0.13em] text-[var(--text-muted)]">Product<input value={product} onChange={(event) => setProduct(event.target.value)} className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2.5 text-sm text-[var(--text-primary)]" /></label><label className="text-[10px] font-bold uppercase tracking-[0.13em] text-[var(--text-muted)]">Face amount<input inputMode="numeric" value={faceAmount} onChange={(event) => setFaceAmount(event.target.value)} className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2.5 text-sm text-[var(--text-primary)]" /></label><label className="text-[10px] font-bold uppercase tracking-[0.13em] text-[var(--text-muted)]">Monthly premium <span className="normal-case text-[var(--text-muted)]">(manual)</span><input inputMode="decimal" value={premium} onChange={(event) => setPremium(event.target.value)} className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2.5 text-sm text-[var(--text-primary)]" /></label><label className="text-[10px] font-bold uppercase tracking-[0.13em] text-[var(--text-muted)]">Effective date<input type="date" value={effectiveDate} onChange={(event) => setEffectiveDate(event.target.value)} className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2.5 text-sm text-[var(--text-primary)]" /></label><label className="text-[10px] font-bold uppercase tracking-[0.13em] text-[var(--text-muted)]">Policy status<select value={status} onChange={(event) => setStatus(event.target.value as typeof status)} className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2.5 text-sm text-[var(--text-primary)]"><option>Active</option><option>Pending</option><option>Lapse risk</option><option>Draft</option></select></label><label className="text-[10px] font-bold uppercase tracking-[0.13em] text-[var(--text-muted)]">Draft date<input type="date" value={draftDate} onChange={(event) => setDraftDate(event.target.value)} className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2.5 text-sm text-[var(--text-primary)]" /></label><label className="text-[10px] font-bold uppercase tracking-[0.13em] text-[var(--text-muted)]">Writing number<input value={writingNumber} onChange={(event) => setWritingNumber(event.target.value)} className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-2.5 text-sm text-[var(--text-primary)]" /></label><div className="flex items-end"><button type="submit" disabled={!lead || (!demoEnabled && (!carrier.trim() || !product.trim()))} className="w-full rounded-md bg-blue-500 px-4 py-2.5 text-sm font-bold text-[var(--text-primary)] hover:bg-blue-400 disabled:cursor-not-allowed disabled:opacity-40">{saving ? 'Saving policy…' : demoEnabled ? 'Save preview policy' : 'Save policy record'}</button></div></fieldset></form></Panel><Panel className="p-5"><Eyebrow>Record check</Eyebrow><h2 className="mt-2 text-lg font-semibold text-[var(--text-primary)]">What this changes</h2><ul className="mt-4 space-y-3 text-sm leading-6 text-[var(--text-secondary)]"><li>• {liveData ? 'Adds a durable record to Book of Business.' : 'Adds a fictional record to Book of Business.'}</li><li>• Recalculates Home AP, policy, client, and lapse-risk KPIs.</li><li>• Adds a lead timeline event.</li><li className="text-blue-100">• Does not create a carrier policy, application, bill, or external submission.</li></ul></Panel></div>{saved ? <div role="status" className="rounded-md border border-emerald-400/20 bg-emerald-400/[0.08] px-4 py-3 text-sm text-emerald-100">{saved}</div> : null}</div>;
}
