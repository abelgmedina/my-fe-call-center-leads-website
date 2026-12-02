'use client';

import { useEffect, useMemo, useState } from 'react';
import type { CommandPolicy, CommandRecruit } from '@/lib/command-crm/types';
import { queuedCalls } from '@/lib/command-crm/metrics';
import type { CommandViewProps } from './types';
import { CommandAI } from './CommandAI';

const money = (value: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
const monthlyMoney = (value: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);

function Panel({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <section className={'rounded-lg border border-[var(--border)] bg-[var(--surface-1)] ' + className}>{children}</section>;
}

function Head({ kicker, title, children }: { kicker: string; title: string; children?: React.ReactNode }) {
  return <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-blue-300">{kicker}</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">{title}</h1></div>{children}</div>;
}

function Badge({ children, tone = 'slate' }: { children: React.ReactNode; tone?: 'slate' | 'blue' | 'green' | 'amber' }) {
  const colors = { slate: 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-secondary)]', blue: 'border-blue-400/25 bg-blue-500/10 text-[var(--primary)]', green: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200', amber: 'border-amber-400/25 bg-amber-500/10 text-amber-100' };
  return <span className={'inline-flex rounded-full border px-2 py-1 text-[10px] font-bold uppercase tracking-[0.11em] ' + colors[tone]}>{children}</span>;
}

function Empty({ title }: { title: string }) {
  return <Panel className="p-8 text-center"><p className="text-sm font-semibold text-[var(--text-primary)]">{title}</p><p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-[var(--text-muted)]">This workspace is intentionally seeded only in the isolated preview. It never reads from Sheets, Twilio, provider APIs, or a production store.</p></Panel>;
}

function Metric({ label, value, tone = 'slate' }: { label: string; value: string; tone?: 'slate' | 'blue' | 'green' | 'amber' }) {
  const accents = { slate: 'border-l-[var(--border-strong)]', blue: 'border-l-blue-400', green: 'border-l-emerald-400', amber: 'border-l-amber-400' };
  return <Panel className={'border-l-2 p-4 ' + accents[tone]}><p className="text-[10px] font-black uppercase tracking-[0.16em] text-[var(--text-muted)]">{label}</p><p className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">{value}</p></Panel>;
}

const policyStatuses: CommandPolicy['status'][] = ['Active', 'Pending', 'Lapse risk', 'Draft'];
const recruitStages: CommandRecruit['stage'][] = ['New', 'Interview', 'Contracting', 'Activated', 'Rejected', 'Archived'];
const activeRecruitStages: CommandRecruit['stage'][] = ['New', 'Interview', 'Contracting', 'Activated'];

export function BookOfBusinessView({ workspace, setWorkspace, demoEnabled, liveData, mutate }: CommandViewProps) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'All' | CommandPolicy['status']>('All');
  const [notice, setNotice] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [carrier, setCarrier] = useState('');
  const [product, setProduct] = useState('');
  const [faceAmount, setFaceAmount] = useState('');
  const [monthlyPremium, setMonthlyPremium] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [writingNumber, setWritingNumber] = useState('');
  const policies = useMemo(() => workspace.policies.filter((policy) => {
    const contains = (policy.client + ' ' + policy.carrier + ' ' + policy.product).toLowerCase().includes(query.toLowerCase());
    return contains && (status === 'All' || policy.status === status);
  }), [workspace.policies, query, status]);
  const activeAP = workspace.policies.filter((policy) => policy.status === 'Active').reduce((sum, policy) => sum + policy.annualPremium, 0);
  const pendingAP = workspace.policies.filter((policy) => policy.status === 'Pending').reduce((sum, policy) => sum + policy.annualPremium, 0);
  const lapseRisk = workspace.policies.filter((policy) => policy.lapseRisk).length;
  function addDraft() {
    if (!demoEnabled || !workspace.leads[0]) return;
    const lead = workspace.leads[0];
    setWorkspace((current) => ({ ...current, policies: [{ id: 'pol-demo-' + Date.now(), leadId: lead.id, client: lead.name, carrier: 'Illustrative carrier · demo', product: 'Final Expense', faceAmount: 10000, premium: 0, annualPremium: 0, effectiveDate: '2026-12-01', status: 'Draft', draftDate: '2026-11-24', writingNumber: 'DEMO-DRAFT', lapseRisk: false }, ...current.policies] }));
  }
  async function updateStatus(policy: CommandPolicy, nextStatus: CommandPolicy['status']) {
    if (demoEnabled) return;
    setNotice('');
    setSavingId(policy.id);
    try {
      await mutate({ type: 'policy.update', policyId: policy.id, status: nextStatus, lapseRisk: nextStatus === 'Lapse risk' });
      setNotice(`Updated ${policy.client}'s policy to ${nextStatus}. KPIs and leaderboard now reflect the durable record.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'The policy status could not be updated.');
    } finally {
      setSavingId(null);
    }
  }
  function beginCorrection(policy: CommandPolicy) {
    setEditingId(policy.id); setCarrier(policy.carrier); setProduct(policy.product); setFaceAmount(String(policy.faceAmount)); setMonthlyPremium(policy.premium ? String(policy.premium) : ''); setEffectiveDate(policy.effectiveDate || ''); setWritingNumber(policy.writingNumber || ''); setNotice('');
  }
  async function saveCorrection() {
    const policy = workspace.policies.find((item) => item.id === editingId);
    if (!policy || demoEnabled || savingId) return;
    const face = Number(faceAmount); const monthly = monthlyPremium.trim() ? Number(monthlyPremium) : null;
    if (!carrier.trim() || !product.trim() || !Number.isFinite(face) || face < 0 || (monthly !== null && (!Number.isFinite(monthly) || monthly < 0))) { setNotice('Enter a carrier, product, and non-negative manual amounts before saving.'); return; }
    setSavingId(policy.id); setNotice('');
    try {
      await mutate({ type: 'policy.update', policyId: policy.id, status: policy.status, lapseRisk: policy.status === 'Lapse risk', carrier: carrier.trim(), product: product.trim(), faceAmount: face, monthlyPremium: monthly, annualPremium: monthly === null ? null : monthly * 12, effectiveDate: effectiveDate || null, writingNumber: writingNumber || null });
      setEditingId(null); setNotice(`Corrected ${policy.client}'s durable policy record. KPIs and leaderboard have refreshed from the saved values.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'The policy correction could not be saved.');
    } finally {
      setSavingId(null);
    }
  }
  return <div className="space-y-5">
    <Head kicker="Back office · policy operations" title="Book of Business"><button type="button" disabled={!demoEnabled} onClick={addDraft} className="rounded-md bg-blue-500 px-3 py-2 text-xs font-bold text-[var(--text-primary)] hover:bg-blue-400 disabled:cursor-not-allowed disabled:opacity-40">{demoEnabled ? '+ Add draft policy' : 'Use Log a Sale'}</button></Head>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Active AP" value={money(activeAP)} tone="green" /><Metric label="Pending AP" value={money(pendingAP)} tone="amber" /><Metric label="Active policies" value={String(workspace.policies.filter((policy) => policy.status === 'Active').length)} /><Metric label="Lapse risk" value={String(lapseRisk)} tone={lapseRisk ? 'amber' : 'green'} /></div>
    {liveData && editingId ? <Panel className="p-4"><div className="flex items-center justify-between gap-3"><div><p className="text-sm font-semibold text-[var(--text-primary)]">Correct policy record</p><p className="mt-1 text-xs text-[var(--text-muted)]">Manual ledger correction only. This never submits an application or changes a carrier record.</p></div><button type="button" disabled={Boolean(savingId)} onClick={() => setEditingId(null)} className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]">Cancel</button></div><fieldset disabled={Boolean(savingId)} className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><label className="text-xs text-[var(--text-muted)]">Carrier<input value={carrier} onChange={(event) => setCarrier(event.target.value)} className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-sm text-[var(--text-primary)]" /></label><label className="text-xs text-[var(--text-muted)]">Product<input value={product} onChange={(event) => setProduct(event.target.value)} className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-sm text-[var(--text-primary)]" /></label><label className="text-xs text-[var(--text-muted)]">Face amount<input value={faceAmount} onChange={(event) => setFaceAmount(event.target.value)} inputMode="decimal" className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-sm text-[var(--text-primary)]" /></label><label className="text-xs text-[var(--text-muted)]">Monthly premium <span className="text-[var(--text-muted)]">(manual)</span><input value={monthlyPremium} onChange={(event) => setMonthlyPremium(event.target.value)} inputMode="decimal" className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-sm text-[var(--text-primary)]" /></label><label className="text-xs text-[var(--text-muted)]">Effective date<input value={effectiveDate} onChange={(event) => setEffectiveDate(event.target.value)} type="date" className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-sm text-[var(--text-primary)]" /></label><label className="text-xs text-[var(--text-muted)]">Writing number<input value={writingNumber} onChange={(event) => setWritingNumber(event.target.value)} className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-sm text-[var(--text-primary)]" /></label><div className="flex items-end"><button type="button" onClick={() => { void saveCorrection(); }} className="w-full rounded bg-blue-500 px-3 py-2 text-xs font-bold text-[var(--text-primary)] disabled:opacity-40">{savingId ? 'Saving correction…' : 'Save correction'}</button></div></fieldset></Panel> : null}
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] p-4"><input aria-label="Search policies" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search client, product, or carrier" className="min-w-[220px] flex-1 rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]" /><select value={status} onChange={(event) => setStatus(event.target.value as 'All' | CommandPolicy['status'])} className="rounded-md border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-2 text-sm text-[var(--text-primary)]"><option>All</option>{policyStatuses.map((item) => <option key={item}>{item}</option>)}</select></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left text-sm"><thead className="bg-[var(--surface-2)] text-[10px] font-black uppercase tracking-[0.14em] text-[var(--text-muted)]"><tr><th className="px-4 py-3">Client</th><th className="px-4 py-3">Carrier / Product</th><th className="px-4 py-3">Face</th><th className="px-4 py-3">Premium</th><th className="px-4 py-3">AP</th><th className="px-4 py-3">Effective</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Writing #</th><th className="px-4 py-3" /></tr></thead><tbody>{policies.map((policy) => <tr key={policy.id} className="border-t border-[var(--border)] text-[var(--text-secondary)]"><td className="px-4 py-3 font-semibold text-[var(--text-primary)]">{policy.client}</td><td className="px-4 py-3"><p>{policy.carrier}</p><p className="mt-0.5 text-xs text-[var(--text-muted)]">{policy.product}</p></td><td className="px-4 py-3">{money(policy.faceAmount)}</td><td className="px-4 py-3">{monthlyMoney(policy.premium)}/mo</td><td className="px-4 py-3 font-semibold">{money(policy.annualPremium)}</td><td className="px-4 py-3 text-[var(--text-secondary)]">{policy.effectiveDate}</td><td className="px-4 py-3">{liveData ? <select disabled={Boolean(savingId)} aria-label={`Policy status for ${policy.client}`} value={policy.status} onChange={(event) => { void updateStatus(policy, event.target.value as CommandPolicy['status']); }} className="rounded border border-[var(--border)] bg-[var(--surface-2)] px-2 py-1 text-xs text-[var(--text-primary)]"><option>Active</option><option>Pending</option><option>Lapse risk</option><option>Draft</option></select> : <Badge tone={policy.lapseRisk ? 'amber' : policy.status === 'Active' ? 'green' : policy.status === 'Pending' ? 'amber' : 'slate'}>{policy.status}</Badge>}</td><td className="px-4 py-3 font-mono text-xs text-[var(--text-muted)]">{policy.writingNumber}</td><td className="px-4 py-3">{liveData ? <button type="button" disabled={Boolean(savingId)} onClick={() => beginCorrection(policy)} className="text-xs font-semibold text-blue-200 hover:text-[var(--text-primary)] disabled:opacity-40">Correct</button> : null}</td></tr>)}</tbody></table></div>
    </Panel>
    {notice ? <p role="status" className="text-xs text-amber-100">{notice}</p> : null}
    <p className="text-xs text-[var(--text-muted)]">{liveData ? 'Policies are durable records. Updating a status recalculates CRM metrics; it does not submit an application or infer a premium.' : 'All policy fields are fictional preview records. A draft stays in this browser only and never creates an application or policy.'}</p>
  </div>;
}

export function RecruitingView({ workspace, setWorkspace, demoEnabled, mutate, isOwner, liveData }: CommandViewProps) {
  const [notice, setNotice] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [source, setSource] = useState('Manual');
  const [saving, setSaving] = useState(false);
  async function createRecruit() {
    if (demoEnabled || !isOwner || saving) return;
    setSaving(true); setNotice('');
    try {
      await mutate({ type: 'recruit.create', name: name.trim(), ...(email.trim() ? { email: email.trim() } : {}), ...(phone.trim() ? { phone: phone.trim() } : {}), source: source.trim() || 'Manual' });
      setName(''); setEmail(''); setPhone(''); setSource('Manual');
      setNotice('Recruit saved to the durable pipeline. No user account or CRM access was created.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'The recruit could not be saved.');
    } finally { setSaving(false); }
  }
  async function advance(id: string) {
    const recruit = workspace.recruits.find((item) => item.id === id);
    if (!recruit || !isOwner) return;
    if (!demoEnabled) {
      const next = recruit.stage === 'New' ? 'interview' : recruit.stage === 'Interview' ? 'contracting' : 'ready';
      setNotice('');
      try {
        await mutate({ type: 'recruit.update', candidateId: id, stage: next });
        setNotice('Recruiting stage saved. This does not grant CRM access.');
      } catch (error) {
        setNotice(error instanceof Error ? error.message : 'The recruiting stage could not be saved.');
      }
      return;
    }
    setWorkspace((current) => ({ ...current, recruits: current.recruits.map((recruit) => {
      if (recruit.id !== id) return recruit;
      const next = activeRecruitStages[Math.min(activeRecruitStages.indexOf(recruit.stage) + 1, activeRecruitStages.length - 1)];
      return { ...recruit, stage: next, updatedAt: 'Just now · demo' };
    }) }));
  }
  async function closeRecruit(id: string, stage: 'rejected' | 'archived') {
    if (demoEnabled || !isOwner) return;
    setNotice('');
    try {
      await mutate({ type: 'recruit.update', candidateId: id, stage });
      setNotice(stage === 'rejected' ? 'Candidate marked rejected. No user account or CRM access was created.' : 'Candidate archived from the durable recruiting pipeline.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'The recruiting stage could not be saved.');
    }
  }
  return <div className="space-y-5">
    <Head kicker="Front office · recruiting" title="Recruiting pipeline"><Badge tone={demoEnabled ? 'blue' : 'green'}>{workspace.recruits.length} {demoEnabled ? 'demo ' : ''}recruits</Badge></Head>
    {!demoEnabled && isOwner ? <Panel className="p-4"><p className="text-sm font-semibold text-[var(--text-primary)]">Add recruiting candidate</p><p className="mt-1 text-xs text-[var(--text-muted)]">A name and either an email or phone are required. This only creates a recruiting record; it never creates a login or grants access.</p><div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-4"><input value={name} onChange={(event) => setName(event.target.value)} placeholder="Full name" className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)]" /><input value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Email (optional)" type="email" className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)]" /><input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Phone (optional)" type="tel" className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)]" /><input value={source} onChange={(event) => setSource(event.target.value)} placeholder="Source" className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)]" /></div><button type="button" disabled={saving || !name.trim() || (!email.trim() && !phone.trim())} onClick={() => { void createRecruit(); }} className="mt-3 rounded-md bg-blue-500 px-3 py-2 text-xs font-bold text-[var(--text-primary)] hover:bg-blue-400 disabled:cursor-not-allowed disabled:opacity-40">{saving ? 'Saving…' : 'Add candidate'}</button></Panel> : null}
    <div className="grid gap-4 xl:grid-cols-3">{recruitStages.map((stage) => {
      const recruits = workspace.recruits.filter((recruit) => recruit.stage === stage);
      return <Panel key={stage} className="min-h-[280px] p-3"><div className="flex items-center justify-between border-b border-[var(--border)] px-1 pb-3"><p className="text-xs font-black uppercase tracking-[0.14em] text-[var(--text-secondary)]">{stage}</p><Badge tone={stage === 'Rejected' || stage === 'Archived' ? 'slate' : stage === 'Activated' ? 'green' : 'blue'}>{recruits.length}</Badge></div><div className="mt-3 space-y-3">{recruits.map((recruit) => <article key={recruit.id} className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-3"><p className="font-semibold text-[var(--text-primary)]">{recruit.name}</p><p className="mt-1 truncate text-xs text-[var(--text-muted)]">{recruit.email || recruit.phone || 'No contact method'}</p><div className="mt-3 flex items-center justify-between gap-2 text-xs"><span className="text-[var(--text-muted)]">{recruit.owner}</span><span className="text-[var(--text-muted)]">{recruit.updatedAt}</span></div>{stage === 'Activated' ? <div className="mt-3 flex gap-2"><Badge tone="green">Activated</Badge>{!demoEnabled && isOwner ? <button type="button" onClick={() => { void closeRecruit(recruit.id, 'archived'); }} className="text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">Archive</button> : null}</div> : stage === 'Rejected' ? <div className="mt-3 flex gap-2"><Badge tone="slate">Closed</Badge>{!demoEnabled && isOwner ? <button type="button" onClick={() => { void closeRecruit(recruit.id, 'archived'); }} className="text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">Archive</button> : null}</div> : stage === 'Archived' ? <div className="mt-3"><Badge tone="slate">Archived</Badge></div> : <div className="mt-3 flex gap-2"><button type="button" onClick={() => { void advance(recruit.id); }} className="min-w-0 flex-1 rounded-md border border-blue-400/25 bg-blue-500/10 px-2 py-1.5 text-[10px] font-bold uppercase tracking-[0.1em] text-blue-100 hover:bg-blue-500/20">{demoEnabled ? 'Advance demo stage' : 'Advance stage'}</button>{!demoEnabled && isOwner ? <button type="button" onClick={() => { void closeRecruit(recruit.id, 'rejected'); }} className="rounded-md border border-[var(--border)] px-2 py-1.5 text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">Reject</button> : null}</div>}</article>)}{recruits.length === 0 ? <p className="p-4 text-center text-xs text-[var(--text-muted)]">{demoEnabled ? 'No demo recruits in this stage.' : 'No durable recruits in this stage.'}</p> : null}</div></Panel>;
    })}</div>
    <Panel className="p-4"><p className="text-sm font-semibold text-[var(--text-primary)]">Recruiting does not grant access.</p><p className="mt-1 text-sm leading-6 text-[var(--text-muted)]">{liveData ? 'A recruiting stage change is durable, but it cannot create a user, elevate a role, or grant lead access.' : 'Advancing a card changes only this browser-local fixture. It does not create users, alter account roles, or grant access.'}</p>{notice ? <p role="status" className="mt-3 text-xs text-amber-100">{notice}</p> : null}</Panel>
  </div>;
}

export function LeaderboardView({ workspace, liveData }: CommandViewProps) {
  const [period, setPeriod] = useState<'weekAP' | 'monthAP' | 'policies' | 'calls'>('monthAP');
  const agents = [...workspace.agents].sort((left, right) => right[period] - left[period]);
  return <div className="space-y-5">
    <Head kicker={'Front office · ' + (liveData ? 'durable source metrics' : 'verified demo metrics')} title="Leaderboard"><div className="flex gap-1 rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-1">{(['weekAP', 'monthAP', 'policies', 'calls'] as const).map((item) => <button type="button" key={item} onClick={() => setPeriod(item)} className={'rounded px-2 py-1.5 text-[10px] font-bold uppercase tracking-[0.09em] ' + (period === item ? 'bg-blue-500 text-[var(--text-primary)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]')}>{item === 'weekAP' ? 'Week' : item === 'monthAP' ? 'Month' : item}</button>)}</div></Head>
    <Panel className="overflow-hidden"><div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead className="bg-[var(--surface-2)] text-[10px] font-black uppercase tracking-[0.14em] text-[var(--text-muted)]"><tr><th className="px-4 py-3">Rank</th><th className="px-4 py-3">Agent</th><th className="px-4 py-3">Contract level</th><th className="px-4 py-3">Availability</th><th className="px-4 py-3">Selected metric</th><th className="px-4 py-3">Policies</th><th className="px-4 py-3">Calls</th></tr></thead><tbody>{agents.map((agent, index) => <tr key={agent.id} className="border-t border-[var(--border)]"><td className="px-4 py-3 font-black text-blue-300">#{index + 1}</td><td className="px-4 py-3 font-semibold text-[var(--text-primary)]">{agent.name}</td><td className="px-4 py-3 text-[var(--text-muted)]">{agent.contractLevel}</td><td className="px-4 py-3"><Badge tone={agent.availability === 'AVAILABLE' ? 'green' : agent.availability === 'BREAK' ? 'amber' : 'slate'}>{agent.availability}</Badge></td><td className="px-4 py-3 font-semibold text-[var(--text-primary)]">{period === 'weekAP' || period === 'monthAP' ? money(agent[period]) : agent[period]}</td><td className="px-4 py-3 text-[var(--text-secondary)]">{agent.policies}</td><td className="px-4 py-3 text-[var(--text-secondary)]">{agent.calls}</td></tr>)}</tbody></table></div></Panel>
    <p className="text-xs text-[var(--text-muted)]">{liveData ? 'Metrics derive from logged policies and durable call records. They do not infer compensation.' : 'Preview metrics are fictional and exclude compensation, provider records, and production activity.'}</p>
  </div>;
}

export function AnnouncementsView({ workspace, setWorkspace, demoEnabled, isOwner, displayName, mutate, liveData, liveMode }: CommandViewProps) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const ordered = [...workspace.announcements].sort((left, right) => Number(right.pinned) - Number(left.pinned));
  function clearForm() { setTitle(''); setBody(''); setEditingId(null); }
  async function publish() {
    if (!isOwner || !title.trim() || !body.trim()) return;
    if (!demoEnabled) {
      setNotice('');
      try {
        if (editingId) {
          await mutate({ type: 'announcement.update', announcementId: editingId, title: title.trim(), body: body.trim() });
          setNotice(liveMode ? 'Announcement updated. No notification was sent.' : 'Announcement updated in the secure Preview workspace. No notification was sent.');
        } else {
          await mutate({ type: 'announcement.publish', title: title.trim(), body: body.trim() });
          setNotice(liveMode ? 'Announcement published. No notification was sent.' : 'Announcement published in the secure Preview workspace. No notification was sent.');
        }
        clearForm();
      } catch (error) {
        setNotice(error instanceof Error ? error.message : 'The announcement could not be published.');
      }
      return;
    }
    setWorkspace((current) => ({ ...current, announcements: editingId ? current.announcements.map((item) => item.id === editingId ? { ...item, title: title.trim(), body: body.trim() } : item) : [{ id: 'ann-demo-' + Date.now(), title: title.trim(), body: body.trim(), author: displayName, createdAt: 'Just now · preview', pinned: false }, ...current.announcements] }));
    clearForm();
  }
  async function togglePin(id: string) {
    if (!isOwner) return;
    if (!demoEnabled) {
      const current = workspace.announcements.find((item) => item.id === id);
      if (current) {
        setNotice('');
        try {
          await mutate({ type: 'announcement.pin', announcementId: id, pinned: !current.pinned });
        } catch (error) {
          setNotice(error instanceof Error ? error.message : 'The announcement pin could not be updated.');
        }
      }
      return;
    }
    setWorkspace((current) => ({ ...current, announcements: current.announcements.map((item) => item.id === id ? { ...item, pinned: !item.pinned } : item) }));
  }
  function editAnnouncement(announcement: typeof workspace.announcements[number]) {
    setEditingId(announcement.id); setTitle(announcement.title); setBody(announcement.body); setNotice('');
  }
  async function archiveAnnouncement(id: string) {
    if (!isOwner || !window.confirm('Archive this announcement? It will be removed from the agency feed.')) return;
    if (!demoEnabled) {
      setNotice('');
      try { await mutate({ type: 'announcement.archive', announcementId: id }); setNotice('Announcement archived from the agency feed.'); if (editingId === id) clearForm(); }
      catch (error) { setNotice(error instanceof Error ? error.message : 'The announcement could not be archived.'); }
      return;
    }
    setWorkspace((current) => ({ ...current, announcements: current.announcements.filter((item) => item.id !== id) }));
    if (editingId === id) clearForm();
  }
  return <div className="space-y-5">
    <Head kicker="Front office · team direction" title="Announcements"><Badge tone={isOwner ? 'blue' : 'slate'}>{isOwner ? 'Owner controls enabled' : 'Read-only access'}</Badge></Head>
    {isOwner ? <Panel className="p-4"><div className="mb-3 flex items-center justify-between gap-3"><p className="text-sm font-semibold text-[var(--text-primary)]">{editingId ? 'Edit announcement' : 'Publish announcement'}</p>{editingId ? <button type="button" onClick={clearForm} className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]">Cancel edit</button> : null}</div><div className="grid gap-3 md:grid-cols-[0.35fr_0.65fr_auto]"><input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Announcement title" className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]" /><input value={body} onChange={(event) => setBody(event.target.value)} placeholder="Brief operating note" className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]" /><button type="button" onClick={() => { void publish(); }} className="rounded-md bg-blue-500 px-4 py-2 text-xs font-bold text-[var(--text-primary)] hover:bg-blue-400">{editingId ? 'Save changes' : demoEnabled ? 'Publish demo' : 'Publish'}</button></div><p className="mt-2 text-xs text-[var(--text-muted)]">{liveData ? 'Creates or updates a durable in-app announcement; it does not send a notification.' : 'Creates or updates a browser-local preview post; it does not notify a team.'}</p>{notice ? <p role="status" className="mt-3 text-xs text-amber-100">{notice}</p> : null}</Panel> : null}
    <div className="grid gap-3 xl:grid-cols-2">{ordered.map((announcement) => <Panel key={announcement.id} className={'p-4 ' + (announcement.pinned ? 'border-blue-400/25' : '')}><div className="flex items-start justify-between gap-3"><div><div className="flex items-center gap-2">{announcement.pinned ? <Badge tone="blue">Pinned</Badge> : null}<span className="text-xs text-[var(--text-muted)]">{announcement.createdAt}</span></div><h2 className="mt-3 font-semibold text-[var(--text-primary)]">{announcement.title}</h2><p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">{announcement.body}</p><p className="mt-4 text-xs text-[var(--text-muted)]">Posted by {announcement.author}</p></div>{isOwner ? <div className="flex shrink-0 flex-col gap-2"><button type="button" onClick={() => togglePin(announcement.id)} className="rounded border border-[var(--border)] px-2 py-1 text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--text-secondary)] hover:border-blue-400/40 hover:text-[var(--text-primary)]">{announcement.pinned ? 'Unpin' : 'Pin'}</button><button type="button" onClick={() => editAnnouncement(announcement)} className="rounded border border-[var(--border)] px-2 py-1 text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--text-secondary)] hover:border-blue-400/40 hover:text-[var(--text-primary)]">Edit</button><button type="button" onClick={() => { void archiveAnnouncement(announcement.id); }} className="rounded border border-blue-400/25 px-2 py-1 text-[10px] font-bold uppercase tracking-[0.1em] text-blue-200 hover:bg-blue-500/10">Archive</button></div> : null}</div></Panel>)}</div>
  </div>;
}

export function ResourcesView({ workspace, demoEnabled, isOwner, mutate, liveData }: CommandViewProps) {
  const [filter, setFilter] = useState('All');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('General');
  const [description, setDescription] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [visibility, setVisibility] = useState<'agency' | 'assigned' | 'owner'>('agency');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const categories = ['All', ...Array.from(new Set(workspace.resources.map((resource) => resource.category)))];
  const resources = workspace.resources.filter((resource) => filter === 'All' || resource.category === filter);
  async function saveResource() {
    if (!isOwner || !title.trim()) return;
    if (!demoEnabled) {
      setNotice('');
      try {
        await mutate({ type: 'resource.save', ...(editingId ? { resourceId: editingId } : {}), title: title.trim(), category: category.trim() || 'General', description: description.trim(), ...(sourceUrl.trim() ? { resourceUrl: sourceUrl.trim() } : {}), visibility, publish: true });
        clearForm();
        setNotice(editingId ? 'Resource updated in the approved Preview library.' : 'Resource published in the approved Preview library.');
      } catch (error) {
        setNotice(error instanceof Error ? error.message : 'The resource could not be published.');
      }
    }
  }
  function clearForm() {
    setTitle(''); setCategory('General'); setDescription(''); setSourceUrl(''); setVisibility('agency'); setEditingId(null);
  }
  function editResource(resource: typeof workspace.resources[number]) {
    setEditingId(resource.id); setTitle(resource.title); setCategory(resource.category); setDescription(resource.summary); setSourceUrl(resource.sourceUrl || ''); setVisibility(resource.visibility || (resource.access === 'Owner' ? 'owner' : resource.access === 'Assigned' ? 'assigned' : 'agency')); setNotice('');
  }
  return <div className="space-y-5">
    <Head kicker="Front office · knowledge library" title="Resources"><Badge tone={liveData ? 'green' : 'amber'}>{liveData ? 'Approved library' : 'Illustrative only'}</Badge></Head>
    <Panel className="border-amber-400/20 bg-amber-500/[0.045] p-4"><p className="text-sm font-semibold text-amber-100">{liveData ? 'Only owner-published material belongs in this library.' : 'The real Everything Informational Trello export is not loaded on this preview.'}</p><p className="mt-1 text-sm leading-6 text-amber-100/70">{liveData ? 'Carrier rates, underwriting rules, and e-app instructions must come from approved source material. Nothing is inferred here.' : 'These cards are fictional interface fixtures, not carrier guidance, phone numbers, e-app links, underwriting rules, or a substitute for approved material.'}</p></Panel>
    {isOwner ? <Panel className="p-4"><div className="flex items-center justify-between gap-3"><p className="text-sm font-semibold text-[var(--text-primary)]">{editingId ? 'Edit approved resource' : 'Publish a resource'}</p>{editingId ? <button type="button" onClick={clearForm} className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]">Cancel edit</button> : null}</div><div className="mt-3 grid gap-2 md:grid-cols-2"><input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Title" className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)]" /><input value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Category" className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)]" /><input value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} placeholder="Approved source URL (optional)" inputMode="url" className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)]" /><select value={visibility} onChange={(event) => setVisibility(event.target.value as typeof visibility)} className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)]"><option value="agency">Agency</option><option value="assigned">Assigned agents</option><option value="owner">Owner only</option></select><textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Approved source summary or excerpt" className="min-h-24 rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)] md:col-span-2" /></div><button type="button" disabled={demoEnabled || !title.trim()} onClick={() => { void saveResource(); }} className="mt-2 rounded-md bg-blue-500 px-3 py-2 text-xs font-bold text-[var(--text-primary)] disabled:opacity-40">{editingId ? 'Save changes' : 'Publish'}</button>{notice ? <p role="status" className="mt-3 text-xs text-amber-100">{notice}</p> : null}</Panel> : null}
    <div className="flex flex-wrap gap-2">{categories.map((category) => <button key={category} type="button" onClick={() => setFilter(category)} className={'rounded-full border px-3 py-1.5 text-xs font-semibold ' + (filter === category ? 'border-blue-400/35 bg-blue-500/15 text-blue-100' : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-primary)]')}>{category}</button>)}</div>
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{resources.map((resource) => <Panel key={resource.id} className="p-4"><div className="flex items-start justify-between gap-3"><Badge>{resource.category}</Badge><span className="text-[10px] text-[var(--text-muted)]">{resource.access}</span></div><h2 className="mt-4 font-semibold text-[var(--text-primary)]">{resource.title}</h2><p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">{resource.summary}</p><div className="mt-4 flex items-center justify-between gap-3 border-t border-[var(--border)] pt-3 text-xs text-[var(--text-muted)]"><span>Source: {liveData ? 'approved library' : 'demo knowledge card'} · {resource.asOf}</span><span className="flex items-center gap-3">{isOwner && !demoEnabled ? <button type="button" onClick={() => editResource(resource)} className="font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]">Edit</button> : null}{resource.sourceUrl ? <a href={resource.sourceUrl} target="_blank" rel="noreferrer" className="font-semibold text-blue-200 hover:text-[var(--text-primary)]">Open source ↗</a> : null}</span></div></Panel>)}</div>
  </div>;
}

type ChatLine = { id: number; role: 'agent' | 'upline'; body: string; citation?: string };

export function AIUplineView({ workspace, demoEnabled, isOwner, mutate }: CommandViewProps) {
  const [question, setQuestion] = useState('');
  const [chat, setChat] = useState<ChatLine[]>([{ id: 1, role: 'upline', body: 'I am the preview-only AI Upline demo. I can point to the tiny illustrative library, but I do not have the real Trello knowledge base, carrier rules, e-app links, or phone numbers.' }]);
  function ask() {
    const clean = question.trim();
    if (!clean) return;
    const normalized = clean.toLowerCase();
    const discovery = workspace.resources.find((resource) => resource.category === 'Script');
    const compliance = workspace.resources.find((resource) => resource.category === 'Compliance');
    const carrier = workspace.resources.find((resource) => resource.category === 'Carrier info');
    let reply: ChatLine;
    if ((normalized.includes('consent') || normalized.includes('dnc') || normalized.includes('call')) && compliance) reply = { id: Date.now() + 1, role: 'upline', body: 'For this preview, use the illustrative consent and DNC checklist before any outreach. It is not legal advice and cannot authorize a call or message.', citation: compliance.title + ' · ' + compliance.asOf };
    else if ((normalized.includes('discovery') || normalized.includes('final expense') || normalized.includes('budget')) && discovery) reply = { id: Date.now() + 1, role: 'upline', body: 'The preview discovery framework starts with consent, customer goal, budget, beneficiary, and a documented next action. It does not provide underwriting or a premium.', citation: discovery.title + ' · ' + discovery.asOf };
    else if ((normalized.includes('carrier') || normalized.includes('phone') || normalized.includes('e-app') || normalized.includes('underwriting')) && carrier) reply = { id: Date.now() + 1, role: 'upline', body: 'Not in the preview knowledge library. No real carrier phones, portals, e-app links, or underwriting guides are loaded. Use approved carrier material or ask your upline; do not guess.', citation: carrier.title + ' · ' + carrier.asOf };
    else reply = { id: Date.now() + 1, role: 'upline', body: 'Not in the preview knowledge library. The real Trello export and extracted texts are not attached here, so I cannot provide or invent an answer. Ask your upline or import approved source material first.' };
    setChat((current) => [...current, { id: Date.now(), role: 'agent', body: clean }, reply]);
    setQuestion('');
  }
  if (!demoEnabled) return <div className="space-y-5"><AIKnowledgeManager resources={workspace.resources} isOwner={isOwner} mutate={mutate} /><CommandAI /></div>;
  return <div className="space-y-5">
    <Head kicker="Front office · grounded preview assistant" title="AI Upline"><Badge tone="amber">No real knowledge base loaded</Badge></Head>
    <Panel className="overflow-hidden"><div className="min-h-[420px] space-y-4 p-4 sm:p-6">{chat.map((line) => <div key={line.id} className={'max-w-3xl rounded-lg border p-3 text-sm leading-6 ' + (line.role === 'agent' ? 'ml-auto border-blue-400/20 bg-blue-500/10 text-blue-50' : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-secondary)]')}><p className="mb-1 text-[9px] font-black uppercase tracking-[0.16em] text-[var(--text-muted)]">{line.role === 'agent' ? 'You' : 'AI Upline · Preview'}</p>{line.body}{line.citation ? <p className="mt-3 border-t border-[var(--border)] pt-2 text-xs text-blue-200">Citation: {line.citation}</p> : null}</div>)}</div><form onSubmit={(event) => { event.preventDefault(); ask(); }} className="flex gap-2 border-t border-[var(--border)] p-3"><input value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask about the illustrative preview library…" className="min-w-0 flex-1 rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]" /><button type="submit" className="rounded-md bg-blue-500 px-4 py-2 text-xs font-bold text-[var(--text-primary)] hover:bg-blue-400">Ask</button></form></Panel>
    <p className="text-xs text-[var(--text-muted)]">No prompt leaves this browser. This deterministic preview response layer is not an AI provider integration.</p>
  </div>;
}

function AIKnowledgeManager({ resources, isOwner, mutate }: Pick<CommandViewProps, 'isOwner' | 'mutate'> & { resources: CommandViewProps['workspace']['resources'] }) {
  const [title, setTitle] = useState(''); const [summary, setSummary] = useState(''); const [sourceUrl, setSourceUrl] = useState(''); const [saving, setSaving] = useState(false); const [notice, setNotice] = useState('');
  const knowledge = resources.filter((resource) => resource.category === 'AI knowledge source');
  async function save() { if (!isOwner || !title.trim() || !summary.trim() || saving) return; setSaving(true); setNotice(''); try { await mutate({ type: 'resource.save', title: title.trim(), category: 'AI knowledge source', description: summary.trim(), ...(sourceUrl.trim() ? { resourceUrl: sourceUrl.trim() } : {}), visibility: 'agency', publish: true }); setTitle(''); setSummary(''); setSourceUrl(''); setNotice('Approved source published. AI remains fail-closed until dedicated Preview AI configuration exists.'); } catch (error) { setNotice(error instanceof Error ? error.message : 'Knowledge source could not be saved.'); } finally { setSaving(false); } }
  return <Panel className="p-5"><div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[0.16em] text-blue-300">AI Upline · approved sources</p><h2 className="mt-1 text-xl font-semibold text-[var(--text-primary)]">Knowledge source management</h2><p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">Owner-approved source text is stored in the durable resource library for scoped, extractive AI use. Never enter customer data, premiums, eligibility determinations, or unverified carrier guidance.</p></div><Badge tone={knowledge.length ? 'green' : 'amber'}>{knowledge.length} approved</Badge></div>{isOwner ? <div className="mt-4 grid gap-2"><input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Document or source title" className="rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]" /><textarea value={summary} onChange={(event) => setSummary(event.target.value)} placeholder="Reviewed excerpt or source summary for AI retrieval" className="min-h-[100px] rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]" /><input value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} placeholder="Optional HTTPS source URL" className="rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]" /><button type="button" disabled={saving || !title.trim() || !summary.trim()} onClick={() => { void save(); }} className="w-fit rounded bg-blue-500 px-3 py-2 text-xs font-bold text-[var(--text-primary)] disabled:opacity-40">{saving ? 'Saving…' : 'Approve and publish source'}</button></div> : <p className="mt-4 text-xs text-amber-100">Only the owner can add or approve knowledge sources.</p>}<div className="mt-4 space-y-2">{knowledge.map((resource) => <div key={resource.id} className="rounded border border-[var(--border)] p-3 text-xs"><p className="font-semibold text-[var(--text-primary)]">{resource.title}</p><p className="mt-1 text-[var(--text-secondary)]">{resource.summary}</p></div>)}{!knowledge.length ? <p className="text-xs text-amber-100">No owner-approved sources are published. AI should return missing knowledge, never guess.</p> : null}</div>{notice ? <p role="status" className="mt-3 text-xs text-amber-100">{notice}</p> : null}</Panel>;
}

export function AgencyControlView({ workspace, setWorkspace, demoEnabled, liveMode }: CommandViewProps) {
  const [notice, setNotice] = useState('');
  function addIntake() { if (!demoEnabled) return; const index = workspace.leads.length + 1; const lead = { id: 'lead-intake-' + Date.now(), name: 'Preview Intake ' + index, phone: '(555) 010-' + String(400 + index).padStart(4, '0'), email: 'intake.' + index + '@example.test', state: 'CA', age: 65, source: 'Facebook Lead Form · Simulated', stage: 'New' as const, assignedTo: workspace.agents[0]?.name || 'Unassigned', score: 70, consent: 'Needs review' as const, callbackAt: 'Needs scheduling', lastActivity: 'Just now · simulated', tags: ['inbound', 'simulated'] }; setWorkspace((current) => ({ ...current, leads: [lead, ...current.leads] })); setNotice(lead.name + ' added to the local preview queue.'); }
  if (!demoEnabled) return <div className="space-y-5"><Head kicker="Back office · agency control" title="Agency Control"><Badge tone="green">{liveMode ? 'Live records' : 'Durable Preview records'}</Badge></Head><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Leads in workspace" value={String(workspace.leads.length)} /><Metric label="Available agents" value={String(workspace.agents.filter((agent) => agent.availability === 'AVAILABLE').length)} tone="green" /><Metric label="Open recruits" value={String(workspace.recruits.filter((recruit) => !['Activated', 'Rejected', 'Archived'].includes(recruit.stage)).length)} /><Metric label="Inbound queue" value={String(queuedCalls(workspace.calls, 'Inbound').length)} tone="amber" /></div><Panel className="p-5"><p className="text-sm font-semibold text-[var(--text-primary)]">Durable operational summary</p><p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">Counts are calculated from the secure Preview workspace. Intake is intentionally not configurable here: this page cannot contact Meta, Zapier, Sheets, a webhook, or any production lead source.</p><div className="mt-4 rounded-md border border-amber-400/20 bg-amber-500/[0.06] p-4 text-sm leading-6 text-amber-100">Voice, messaging, marketplace billing, and external intake remain off. Configure those only through separately approved, durable integrations.</div></Panel></div>;
  return <div className="space-y-5"><Head kicker="Back office · agency control" title="Agency Control"><Badge tone="blue">Preview operations</Badge></Head><Panel className="p-5"><p className="text-sm font-semibold text-[var(--text-primary)]">Inbound intake adapter</p><p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">Unconfigured by design in Preview. This screen never contacts Sheets, Zapier, a webhook, or a production lead source.</p><button type="button" onClick={addIntake} className="mt-5 rounded-md bg-blue-500 px-3 py-2 text-xs font-bold text-[var(--text-primary)] hover:bg-blue-400">Simulate demo intake</button>{notice ? <p className="mt-3 text-xs text-emerald-200">{notice}</p> : null}</Panel></div>;
}

export function AgentApprovalsView({ workspace, setWorkspace, demoEnabled, isOwner, mutate }: CommandViewProps) {
  const candidates = workspace.recruits.filter((recruit) => recruit.stage === 'Contracting' || recruit.stage === 'Interview');
  const [notice, setNotice] = useState('');
  async function approve(id: string, nextStage: 'contracting' | 'ready') {
    if (!isOwner) return;
    if (!demoEnabled) {
      setNotice('');
      try {
        await mutate({ type: 'recruit.update', candidateId: id, stage: nextStage });
        setNotice(nextStage === 'ready' ? 'Candidate marked ready in the durable recruiting pipeline. No account or CRM access was created.' : 'Candidate advanced to contracting in the durable recruiting pipeline. No account or CRM access was created.');
      } catch (error) {
        setNotice(error instanceof Error ? error.message : 'The candidate could not be marked ready.');
      }
      return;
    }
    setWorkspace((current) => ({ ...current, recruits: current.recruits.map((recruit) => recruit.id === id ? { ...recruit, stage: nextStage === 'ready' ? 'Activated' : 'Contracting', updatedAt: 'Just now · preview approval' } : recruit) }));
  }
  return <div className="space-y-5">
    <Head kicker="Back office · candidate readiness" title="Agent Approvals"><Badge tone={isOwner ? (demoEnabled ? 'blue' : 'green') : 'slate'}>{isOwner ? (demoEnabled ? 'Preview owner action' : 'Owner review enabled') : 'Owner-only'}</Badge></Head>
    {!demoEnabled ? <Panel className="border-amber-400/20 bg-amber-500/[0.045] p-4"><p className="text-sm font-semibold text-amber-100">This advances a recruiting candidate, not an account.</p><p className="mt-1 text-xs leading-5 text-amber-100/70">Marking a candidate ready records their recruiting stage only. It cannot create a login, assign a role, grant lead access, or activate any provider workflow.</p></Panel> : null}
    <Panel className="overflow-hidden"><div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm"><thead className="bg-[var(--surface-2)] text-[10px] font-black uppercase tracking-[0.14em] text-[var(--text-muted)]"><tr><th className="px-4 py-3">Candidate</th><th className="px-4 py-3">Stage</th><th className="px-4 py-3">Owner</th><th className="px-4 py-3">Updated</th><th className="px-4 py-3">Action</th></tr></thead><tbody>{candidates.map((candidate) => { const nextStage = candidate.stage === 'Contracting' ? 'ready' as const : 'contracting' as const; return <tr key={candidate.id} className="border-t border-[var(--border)]"><td className="px-4 py-3"><p className="font-semibold text-[var(--text-primary)]">{candidate.name}</p><p className="text-xs text-[var(--text-muted)]">{candidate.email}</p></td><td className="px-4 py-3"><Badge tone={candidate.stage === 'Contracting' ? 'amber' : 'slate'}>{candidate.stage}</Badge></td><td className="px-4 py-3 text-[var(--text-secondary)]">{candidate.owner}</td><td className="px-4 py-3 text-[var(--text-muted)]">{candidate.updatedAt}</td><td className="px-4 py-3"><button type="button" disabled={!isOwner} onClick={() => { void approve(candidate.id, nextStage); }} className="rounded-md border border-blue-400/25 bg-blue-500/10 px-2.5 py-1.5 text-xs font-bold text-blue-100 hover:bg-blue-500/20 disabled:cursor-not-allowed disabled:opacity-40">{demoEnabled ? (nextStage === 'ready' ? 'Approve demo' : 'Advance demo') : (nextStage === 'ready' ? 'Mark ready' : 'Start contracting')}</button></td></tr>; })}{candidates.length === 0 ? <tr><td colSpan={5} className="px-4 py-9 text-center text-[var(--text-muted)]">{demoEnabled ? 'No demo candidates awaiting approval.' : 'No durable candidates awaiting review.'}</td></tr> : null}</tbody></table></div></Panel>
    {notice ? <p role="status" className="text-xs text-amber-100">{notice}</p> : null}
    <p className="text-xs text-[var(--text-muted)]">{demoEnabled ? 'This action changes only a demo recruiting card. It cannot create an account or grant production privileges.' : 'Candidate readiness remains a recruiting record only; account provisioning is a separate controlled workflow.'}</p>
  </div>;
}

export function AgentsView({ workspace, setWorkspace, demoEnabled, liveData, liveMode }: CommandViewProps) {
  function changeAvailability(id: string, availability: 'AVAILABLE' | 'BREAK' | 'OFF') {
    if (!demoEnabled) return;
    setWorkspace((current) => ({ ...current, agents: current.agents.map((agent) => agent.id === id ? { ...agent, availability } : agent) }));
  }
  if (!demoEnabled) return <div className="space-y-5">
    <Head kicker="Back office · durable roster" title="Agents"><Badge tone="green">{workspace.agents.length} durable profiles</Badge></Head>
    <Panel className="border-amber-400/20 bg-amber-500/[0.045] p-4"><p className="text-sm font-semibold text-amber-100">{liveMode ? 'Roster and activity are read from the secure CRM data store.' : 'Roster and activity are read from the secure Preview data store.'}</p><p className="mt-1 text-xs leading-5 text-amber-100/70">Availability is each agent’s last durable presence record. This page never changes another agent’s presence or access; agents update their own availability from Home or Inbound Calls.</p></Panel>
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">{workspace.agents.map((agent) => <Panel key={agent.id} className="p-4"><div className="flex items-start justify-between gap-2"><div><p className="font-semibold text-[var(--text-primary)]">{agent.name}</p><p className="mt-1 text-xs text-[var(--text-muted)]">{agent.contractLevel}</p></div><Badge tone={agent.availability === 'AVAILABLE' ? 'green' : agent.availability === 'BREAK' ? 'amber' : 'slate'}>{agent.availability}</Badge></div><div className="mt-4 grid grid-cols-3 gap-2 border-y border-[var(--border)] py-3 text-center"><div><p className="text-sm font-semibold text-[var(--text-primary)]">{money(agent.monthAP)}</p><p className="text-[9px] uppercase tracking-wide text-[var(--text-muted)]">Month AP</p></div><div><p className="text-sm font-semibold text-[var(--text-primary)]">{agent.policies}</p><p className="text-[9px] uppercase tracking-wide text-[var(--text-muted)]">Policies</p></div><div><p className="text-sm font-semibold text-[var(--text-primary)]">{agent.calls}</p><p className="text-[9px] uppercase tracking-wide text-[var(--text-muted)]">Calls</p></div></div><p className="mt-3 text-[10px] leading-4 text-[var(--text-muted)]">Operational metrics only. No compensation is inferred.</p></Panel>)}{workspace.agents.length === 0 ? <Panel className="p-8 text-center md:col-span-2 xl:col-span-4"><p className="text-sm font-semibold text-[var(--text-primary)]">No durable agent profiles are available.</p><p className="mt-2 text-sm text-[var(--text-muted)]">Provision agent profiles in the secure Preview workspace before using this roster.</p></Panel> : null}</div>
    <p className="text-xs text-[var(--text-muted)]">{liveData ? 'Agent counts, presence, logged policies, and durable call records refresh from the Preview adapter.' : ''}</p>
  </div>;
  return <div className="space-y-5">
    <Head kicker="Back office · people" title="Agents"><Badge>{workspace.agents.length} demo agents</Badge></Head>
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">{workspace.agents.map((agent) => <Panel key={agent.id} className="p-4"><div className="flex items-start justify-between gap-2"><div><p className="font-semibold text-[var(--text-primary)]">{agent.name}</p><p className="mt-1 text-xs text-[var(--text-muted)]">{agent.contractLevel}</p></div><Badge tone={agent.availability === 'AVAILABLE' ? 'green' : agent.availability === 'BREAK' ? 'amber' : 'slate'}>{agent.availability}</Badge></div><div className="mt-4 grid grid-cols-3 gap-2 border-y border-[var(--border)] py-3 text-center"><div><p className="text-sm font-semibold text-[var(--text-primary)]">{money(agent.monthAP)}</p><p className="text-[9px] uppercase tracking-wide text-[var(--text-muted)]">AP</p></div><div><p className="text-sm font-semibold text-[var(--text-primary)]">{agent.policies}</p><p className="text-[9px] uppercase tracking-wide text-[var(--text-muted)]">Policies</p></div><div><p className="text-sm font-semibold text-[var(--text-primary)]">{agent.calls}</p><p className="text-[9px] uppercase tracking-wide text-[var(--text-muted)]">Calls</p></div></div><select value={agent.availability} onChange={(event) => changeAvailability(agent.id, event.target.value as 'AVAILABLE' | 'BREAK' | 'OFF')} className="mt-3 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-2 py-2 text-xs text-[var(--text-secondary)]"><option value="AVAILABLE">Available</option><option value="BREAK">Break</option><option value="OFF">Off</option></select></Panel>)}</div>
  </div>;
}

export function LeadCatalogView({ demoEnabled }: CommandViewProps) {
  const offerings = [['Final Expense Inbound · Demo', 'Facebook / web intake'], ['Term Review Queue · Demo', 'Appointment-ready'], ['Recruiting Prospect List · Demo', 'Opt-in simulation']];
  if (!demoEnabled) return <div className="space-y-5"><Head kicker="Back office · catalog" title="Lead Catalog"><Badge tone="amber">Marketplace locked</Badge></Head><Panel className="border-amber-400/20 bg-amber-500/[0.045] p-5"><p className="text-sm font-semibold text-amber-100">No durable marketplace catalog is configured for this Preview workspace.</p><p className="mt-2 text-sm leading-6 text-amber-100/75">Pricing, purchase flows, payment methods, lead fulfillment, and billing are unavailable by design. This page will not show demo inventory as a live offer.</p></Panel></div>;
  return <div className="space-y-5"><Head kicker="Back office · catalog" title="Lead Catalog"><Badge tone="amber">Billing disabled</Badge></Head><Panel className="border-amber-400/20 bg-amber-500/[0.045] p-4 text-sm leading-6 text-amber-100/80">Pricing, purchase flows, payment methods, fulfillment, and any marketplace action remain disabled. These cards are visual demo inventory only.</Panel><div className="grid gap-3 md:grid-cols-3">{offerings.map(([title, source]) => <Panel key={title} className="p-5"><Badge>Illustrative only</Badge><h2 className="mt-4 text-lg font-semibold text-[var(--text-primary)]">{title}</h2><p className="mt-2 text-sm text-[var(--text-muted)]">Source lane: {source}</p><button type="button" disabled className="mt-6 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs font-bold text-[var(--text-muted)]">Checkout disabled</button></Panel>)}</div></div>;
}

export function CallQueueView({ workspace, setWorkspace, demoEnabled }: CommandViewProps) {
  const [claimed, setClaimed] = useState<string | null>(null);
  const queued = queuedCalls(workspace.calls);
  function claim(id: string) {
    if (!demoEnabled) return;
    const selected = workspace.calls.find((call) => call.id === id);
    if (!selected) return;
    setWorkspace((current) => ({ ...current, calls: current.calls.map((call) => call.id === id ? { ...call, disposition: 'In preview review' } : call), timeline: [{ id: 'evt-claim-' + Date.now(), leadId: selected.leadId, kind: 'disposition', title: 'Queue item claimed', detail: 'Claimed in preview only. No phone call was placed.', at: 'Just now' }, ...current.timeline] }));
    setClaimed(id);
  }
  if (!demoEnabled) return <div className="space-y-5">
    <Head kicker="Back office · calling operations" title="Call Queue"><Badge tone="amber">Durable review only</Badge></Head>
    <Panel className="overflow-hidden"><div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead className="bg-[var(--surface-2)] text-[10px] font-black uppercase tracking-[0.14em] text-[var(--text-muted)]"><tr><th className="px-4 py-3">Lead</th><th className="px-4 py-3">Direction</th><th className="px-4 py-3">Queue status</th><th className="px-4 py-3">When</th><th className="px-4 py-3">Note</th></tr></thead><tbody>{queued.map((call) => <tr key={call.id} className="border-t border-[var(--border)]"><td className="px-4 py-3 font-semibold text-[var(--text-primary)]">{call.leadName}</td><td className="px-4 py-3 text-[var(--text-secondary)]">{call.direction}</td><td className="px-4 py-3"><Badge tone="amber">{call.disposition}</Badge></td><td className="px-4 py-3 text-[var(--text-muted)]">{call.at}</td><td className="max-w-xs px-4 py-3 text-xs text-[var(--text-muted)]">{call.note}</td></tr>)}{queued.length === 0 ? <tr><td colSpan={5} className="px-4 py-8 text-center text-[var(--text-muted)]">No durable queue records are awaiting review.</td></tr> : null}</tbody></table></div></Panel>
    <p className="text-xs leading-5 text-amber-100/80">Review records here only. A reservation and compliance recheck must happen in the durable dialer before any future provider test; live dialing remains off.</p>
  </div>;
  return <div className="space-y-5">
    <Head kicker="Back office · calling operations" title="Call Queue"><Badge tone="amber">Provider not connected</Badge></Head>
    <Panel className="overflow-hidden"><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-[var(--surface-2)] text-[10px] font-black uppercase tracking-[0.14em] text-[var(--text-muted)]"><tr><th className="px-4 py-3">Lead</th><th className="px-4 py-3">Direction</th><th className="px-4 py-3">Disposition</th><th className="px-4 py-3">When</th><th className="px-4 py-3">Note</th><th className="px-4 py-3">Action</th></tr></thead><tbody>{queued.map((call) => <tr key={call.id} className="border-t border-[var(--border)]"><td className="px-4 py-3 font-semibold text-[var(--text-primary)]">{call.leadName}</td><td className="px-4 py-3 text-[var(--text-secondary)]">{call.direction}</td><td className="px-4 py-3"><Badge tone={call.disposition === 'Queued' ? 'blue' : 'amber'}>{call.disposition}</Badge></td><td className="px-4 py-3 text-[var(--text-muted)]">{call.at}</td><td className="max-w-xs px-4 py-3 text-xs text-[var(--text-muted)]">{call.note}</td><td className="px-4 py-3"><button type="button" onClick={() => claim(call.id)} className="rounded-md border border-blue-400/25 bg-blue-500/10 px-2.5 py-1.5 text-xs font-bold text-blue-100 hover:bg-blue-500/20">{claimed === call.id ? 'Claimed' : 'Claim demo'}</button></td></tr>)}{queued.length === 0 ? <tr><td colSpan={6} className="px-4 py-8 text-center text-[var(--text-muted)]">No demo queue items remaining.</td></tr> : null}</tbody></table></div></Panel>
    <p className="text-xs text-[var(--text-muted)]">Claiming a queue item is a simulated disposition only. No phone number, dialer, or queue reservation is touched.</p>
  </div>;
}

export function SystemHealthView({ demoEnabled }: CommandViewProps) {
  const [state, setState] = useState<'loading' | 'healthy' | 'unavailable'>('loading');
  useEffect(() => {
    if (demoEnabled) return;
    // One check per mount. Read the body so the request completes, and abort it on unmount
    // (an unread body left the fetch open, so the page never went network-idle).
    const controller = new AbortController();
    void fetch('/api/health', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        const body = await response.json().catch(() => null) as { ok?: boolean } | null;
        if (!controller.signal.aborted) setState(response.ok && body?.ok ? 'healthy' : 'unavailable');
      })
      .catch(() => { if (!controller.signal.aborted) setState('unavailable'); });
    return () => controller.abort();
  }, [demoEnabled]);
  if (!demoEnabled) return <div className="space-y-5"><Head kicker="Back office · diagnostics" title="System Health"><Badge tone={state === 'healthy' ? 'green' : 'amber'}>{state === 'loading' ? 'Checking app' : state === 'healthy' ? 'App healthy' : 'App unavailable'}</Badge></Head><Panel className="p-5"><p className="text-sm font-semibold text-[var(--text-primary)]">Safe app liveness only</p><p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">This authenticated workspace checks the public app liveness endpoint without exposing environment values or probing providers. Database, Twilio, messaging, Sheets, and AI provider states are not claimed healthy here.</p><div className="mt-4 rounded-md border border-amber-400/20 bg-amber-500/[0.06] p-4 text-sm leading-6 text-amber-100">Provider diagnostics remain intentionally locked until a dedicated, authenticated Preview dependency surface is approved.</div></Panel></div>;
  return <div className="space-y-5"><Head kicker="Back office · diagnostics" title="System Health"><Badge tone="green">Preview app healthy</Badge></Head><Panel className="p-5 text-sm text-[var(--text-secondary)]">Demo diagnostics are browser-local. No provider is configured.</Panel></div>;
}

export function SettingsView({ workspace, setWorkspace, demoEnabled, displayName, mutate, blandWebhookConfigured, blandDialingConfigured }: CommandViewProps) {
  const [saved, setSaved] = useState(false); const [saving, setSaving] = useState(false); const [notice, setNotice] = useState('');
  async function setStatus(status: 'AVAILABLE' | 'BREAK' | 'OFF') { if (demoEnabled) { setWorkspace((current) => ({ ...current, availability: status })); setSaved(true); return; } setSaving(true); setNotice(''); try { await mutate({ type: 'presence.set', status }); setNotice('Your durable Preview presence was saved.'); } catch (error) { setNotice(error instanceof Error ? error.message : 'Presence could not be saved.'); } finally { setSaving(false); } }
  return <div className="space-y-5"><Head kicker="Back office · preferences" title="Settings"><Badge tone={demoEnabled ? 'slate' : 'green'}>{demoEnabled ? 'Preview-local' : 'Durable Preview'}</Badge></Head><div className="grid gap-4 xl:grid-cols-2"><Panel className="p-5"><p className="text-[10px] font-black uppercase tracking-[0.16em] text-blue-300">Workspace profile</p><p className="mt-3 text-lg font-semibold text-[var(--text-primary)]">{displayName}</p><p className="mt-1 text-sm text-[var(--text-muted)]">Role, credentials, carrier appointments, and provider configuration are not editable here.</p></Panel><Panel className="p-5"><p className="text-[10px] font-black uppercase tracking-[0.16em] text-blue-300">Agent availability</p><div className="mt-4 flex flex-wrap gap-2">{(['AVAILABLE', 'BREAK', 'OFF'] as const).map((status) => <button type="button" key={status} disabled={saving} onClick={() => { void setStatus(status); }} className={'rounded-md border px-3 py-2 text-xs font-bold disabled:opacity-40 ' + (workspace.availability === status ? 'border-blue-400/35 bg-blue-500/15 text-blue-100' : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-primary)]')}>{status === 'OFF' ? 'Off' : status === 'BREAK' ? 'Break' : 'Available'}</button>)}</div>{notice ? <p role="status" className="mt-4 text-xs text-amber-100">{notice}</p> : saved ? <p className="mt-4 text-xs text-emerald-200">Availability saved to this browser-local demo.</p> : <p className="mt-4 text-xs text-[var(--text-muted)]">{demoEnabled ? 'This setting does not update any real agent presence.' : 'Updates only your durable presence record.'}</p>}</Panel><Panel className="p-5 xl:col-span-2"><p className="text-[10px] font-black uppercase tracking-[0.16em] text-blue-300">Communications</p><div className="mt-3 flex flex-wrap items-center gap-2"><p className="text-lg font-semibold text-[var(--text-primary)]">Bland.ai voice agent</p><Badge tone={blandWebhookConfigured ? 'green' : 'slate'}>{blandWebhookConfigured ? 'Webhook ready' : 'Webhook not configured'}</Badge><Badge tone={blandDialingConfigured ? 'green' : 'slate'}>{blandDialingConfigured ? 'Dialing configured' : 'Dialing not configured'}</Badge></div><p className="mt-3 max-w-3xl text-sm leading-6 text-[var(--text-muted)]">The Bland API key and webhook secret are Preview-only server environment variables. They are never entered in this browser, stored in the database, or displayed here. Live dialing remains disabled.</p><p className="mt-3 text-xs text-[var(--text-secondary)]">Webhook path: <code>/api/voice/bland/webhook</code> · callbacks must include an HMAC-SHA256 signature.</p></Panel></div></div>;
}