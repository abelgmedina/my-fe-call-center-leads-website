'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CommandShell } from './CommandShell';
import { FinancialSuccessHub } from '@/components/financial-success/FinancialSuccessHub';
import { DurableVoiceView } from './DurableVoiceView';
import { AgentPortalView } from './AgentPortalView';
import { SimulatedPowerDialer } from './SimulatedPowerDialer';
import { ParallelDialer } from "./ParallelDialer";
import { LiveDialer } from './LiveDialer';
import { SimulatedAiQueue } from './SimulatedAiQueue';
import type { CommandViewProps } from './types';
import { createDemoWorkspace } from '@/lib/command-crm/preview-fixtures';
import { createEmptyCommandWorkspace, type AgentAvailability, type CommandCall, type CommandLead } from '@/lib/command-crm/types';
import type { CommandView } from '@/lib/command-routes';
import type { CommandMutation } from '@/lib/command-crm/repository';
import { callbacksDueToday, policyMetrics, queuedCalls } from '@/lib/command-crm/metrics';
import { callIsTransfer, maskPhone, powerDialerStats, type CommandCallIntelligence } from '@/lib/command-crm/power-dialer';
import { LeadsView, LogSaleView, SmartQuoterView } from './LeadQuoterViews';
import { DemoScreenPop } from './DemoScreenPop';
import type { CommandTwilioStatus } from '@/lib/command-crm/twilio-status';
import {
  AgencyControlView,
  AgentApprovalsView,
  AgentsView,
  AIUplineView,
  AnnouncementsView,
  BookOfBusinessView,
  CallQueueView,
  LeadCatalogView,
  LeaderboardView,
  RecruitingView,
  ResourcesView,
  SettingsView,
  SystemHealthView,
} from './BackOfficeViews';

const STORAGE_KEY = 'upline-command-preview-demo-v1';

type WorkspaceProps = {
  view: CommandView;
  liveMode?: boolean;
  twilioStatus?: CommandTwilioStatus;
  displayName: string;
  role: string;
  demoEnabled: boolean;
  isOwner: boolean;
  blandWebhookConfigured: boolean;
  blandDialingConfigured: boolean;
  buildThePersonEnabled?: boolean;
};

function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-lg border border-[var(--border)] bg-[var(--surface-1)] ${className}`}>{children}</section>;
}

function Kicker({ children, tone = 'blue' }: { children: React.ReactNode; tone?: 'blue' | 'slate' | 'green' | 'amber' }) {
  const colors = { blue: 'text-[var(--primary)]', slate: 'text-[var(--text-muted)]', green: 'text-emerald-600', amber: 'text-amber-700' };
  return <p className={`text-[10px] font-black uppercase tracking-[0.16em] ${colors[tone]}`}>{children}</p>;
}

function Badge({ children, tone = 'slate' }: { children: React.ReactNode; tone?: 'slate' | 'blue' | 'green' | 'amber' }) {
  const colors = {
    slate: 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-secondary)]',
    blue: 'border-blue-400/25 bg-blue-500/10 text-[var(--primary)]',
    green: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200',
    amber: 'border-amber-400/25 bg-amber-500/10 text-amber-100',
  };
  return <span className={`inline-flex items-center rounded-full border px-2 py-1 text-[10px] font-bold ${colors[tone]}`}>{children}</span>;
}

function ActionButton({ children, onClick, disabled = false, tone = 'blue', className = '' }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean; tone?: 'blue' | 'slate' | 'green'; className?: string }) {
  const colors = {
    blue: 'border-blue-400/30 bg-blue-500/15 text-[var(--primary)] hover:bg-blue-500/25',
    slate: 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-primary)] hover:bg-[var(--surface-1)]',
    green: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-100 hover:bg-emerald-500/20',
  };
  return <button type="button" disabled={disabled} onClick={onClick} className={`rounded-md border px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${colors[tone]} ${className}`}>{children}</button>;
}

function money(value: number) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
}

function timestamp() {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date());
}

function useCommandWorkspace(demoEnabled: boolean) {
  const [workspace, setWorkspace] = useState(() => demoEnabled ? createDemoWorkspace() : createEmptyCommandWorkspace());
  const [hydrated, setHydrated] = useState(demoEnabled);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    const response = await fetch('/api/command/snapshot', { cache: 'no-store' });
    const payload = await response.json().catch(() => null) as { workspace?: ReturnType<typeof createEmptyCommandWorkspace>; error?: string } | null;
    if (!response.ok || !payload?.workspace) throw new Error(payload?.error || 'Command data is unavailable.');
    setWorkspace(payload.workspace);
  }, []);

  useEffect(() => {
    if (!demoEnabled) {
      setHydrated(false);
      setError('');
      void refresh().catch((reason: unknown) => {
        setWorkspace(createEmptyCommandWorkspace());
        setError(reason instanceof Error ? reason.message : 'Command data is unavailable.');
      }).finally(() => setHydrated(true));
      return;
    }
    try {
      const saved = window.sessionStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.leads) && Array.isArray(parsed.policies)) setWorkspace(parsed);
      }
    } catch {
      // Preview remains usable with a fresh fixture if browser storage is unavailable.
    } finally {
      setHydrated(true);
    }
  }, [demoEnabled, refresh]);

  useEffect(() => {
    if (!demoEnabled || !hydrated) return;
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
    } catch {
      // This data is intentionally disposable; storage failure needs no provider fallback.
    }
  }, [demoEnabled, hydrated, workspace]);

  const reset = () => {
    try { window.sessionStorage.removeItem(STORAGE_KEY); } catch { /* no-op */ }
    setWorkspace(createDemoWorkspace());
  };

  const mutate = useCallback(async (mutation: CommandMutation) => {
    if (demoEnabled) return;
    const response = await fetch('/api/command/mutate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mutation }),
    });
    const payload = await response.json().catch(() => null) as { workspace?: ReturnType<typeof createEmptyCommandWorkspace>; error?: string } | null;
    if (!response.ok || !payload?.workspace) throw new Error(payload?.error || 'The change could not be saved.');
    setWorkspace(payload.workspace);
  }, [demoEnabled]);

  return { workspace, setWorkspace, reset, mutate, hydrated, error };
}

function HomeView({ workspace, setWorkspace, demoEnabled, displayName, mutate, liveData, liveMode }: CommandViewProps) {
  const [presenceSaving, setPresenceSaving] = useState(false);
  const [presenceNotice, setPresenceNotice] = useState('');
  const metrics = policyMetrics(workspace.policies);
  const { activeAP, activeClients, monthAP: thisMonthAP } = metrics;
  const openRecruits = workspace.recruits.filter((recruit) => recruit.stage !== 'Activated').length;
  const lapseRisk = metrics.lapseRisk;
  const inbound = queuedCalls(workspace.calls, 'Inbound').length;
  const callbacks = callbacksDueToday(workspace.leads);
  const available = workspace.agents.filter((agent) => agent.availability === 'AVAILABLE').length;
  const announcements = [...workspace.announcements].sort((left, right) => Number(right.pinned) - Number(left.pinned)).slice(0, 3);
  const leaderboard = [...workspace.agents].sort((left, right) => right.monthAP - left.monthAP).slice(0, 4);
  const recentPolicies = [...workspace.policies].sort((a, b) => b.draftDate.localeCompare(a.draftDate)).slice(0, 4);
  const kpis = [
    ['Active AP', money(activeAP), 'green'], ['This Month AP', money(thisMonthAP), 'blue'], ['Active Policies', String(metrics.activePolicies), 'blue'], ['Active Clients', String(activeClients), 'slate'], ['Open Recruits', String(openRecruits), 'amber'], ['Lapse Risk', String(lapseRisk), lapseRisk ? 'blue' : 'green'],
  ] as const;
  const availability = workspace.availability;
  const availabilityTone = availability === 'AVAILABLE' ? 'green' : availability === 'BREAK' ? 'amber' : 'slate';

  async function updatePresence(status: AgentAvailability) {
    if (demoEnabled) {
      setWorkspace((current) => ({ ...current, availability: status }));
      return;
    }
    if (presenceSaving || status === availability) return;
    setPresenceSaving(true);
    setPresenceNotice('');
    try {
      await mutate({ type: 'presence.set', status });
      setPresenceNotice('Presence saved as ' + (status === 'OFF' ? 'Off' : status[0] + status.slice(1).toLowerCase()) + '.');
    } catch (error) {
      setPresenceNotice(error instanceof Error ? error.message : 'Agent presence could not be saved.');
    } finally {
      setPresenceSaving(false);
    }
  }

  return <div className="space-y-5">
    <section className="flex flex-col gap-4 border-b border-[var(--border)] pb-5 xl:flex-row xl:items-end xl:justify-between">
      <div><Kicker>Daily command view</Kicker><h1 className="mt-2 text-3xl font-semibold tracking-tight text-[var(--text-primary)]">Good morning, {displayName.split(' ')[0] || 'Agent'}.</h1><p className="mt-2 text-sm text-[var(--text-secondary)]">{liveData ? (liveMode ? 'Upline Command · Live · work the next right record.' : 'Secure Preview workspace · work the next right record.') : 'Independent Agent · Demo contract level · work the next right record.'}</p></div>
      <div className="flex flex-wrap gap-2"><Badge tone={availabilityTone}>Agent {availability === 'OFF' ? 'Off' : availability[0] + availability.slice(1).toLowerCase()}</Badge><Badge tone={liveData ? 'green' : 'blue'}>{liveData ? (liveMode ? 'Live records' : 'Durable Preview records') : 'Illustrative preview'}</Badge></div>
    </section>

    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
      {kpis.map(([label, value, tone]) => <Card key={label} className="p-4"><Kicker tone={tone}>{label}</Kicker><p className="mt-3 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">{value}</p><p className="mt-1 text-[11px] text-[var(--text-muted)]">{liveData ? 'Durable record calculation' : 'Preview calculation'}</p></Card>)}
    </section>

    <section className="grid gap-5 xl:grid-cols-[1.05fr_0.95fr]">
      <Card className="p-5"><div className="flex items-start justify-between gap-3"><div><Kicker>Leaderboard</Kicker><h2 className="mt-2 text-lg font-semibold">Month AP leaders</h2></div><Link href="/leaderboard" className="text-xs font-semibold text-blue-200 hover:text-[var(--text-primary)]">View all →</Link></div><div className="mt-4 space-y-2">{leaderboard.map((agent, index) => <div key={agent.id} className="flex items-center gap-3 rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2"><span className="w-5 text-xs font-black text-blue-300">#{index + 1}</span><span className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--text-primary)]">{agent.name}</span><span className="text-xs font-semibold text-[var(--text-secondary)]">{money(agent.monthAP)}</span></div>)}{!leaderboard.length ? <p className="rounded-md border border-dashed border-[var(--border)] p-3 text-xs text-[var(--text-muted)]">No leaderboard activity is available yet.</p> : null}</div></Card>
      <Card className="p-5"><div className="flex items-start justify-between gap-3"><div><Kicker>Announcements</Kicker><h2 className="mt-2 text-lg font-semibold">Latest team direction</h2></div><Link href="/announcements" className="text-xs font-semibold text-blue-200 hover:text-[var(--text-primary)]">View all →</Link></div><div className="mt-4 space-y-3">{announcements.map((announcement) => <div key={announcement.id} className="border-l-2 border-blue-400/70 pl-3"><div className="flex items-center gap-2">{announcement.pinned ? <Badge tone="blue">Pinned</Badge> : null}<span className="text-[10px] text-[var(--text-muted)]">{announcement.createdAt}</span></div><p className="mt-1 text-xs font-semibold text-[var(--text-primary)]">{announcement.title}</p><p className="mt-1 text-[11px] leading-4 text-[var(--text-muted)]">{announcement.body}</p></div>)}{!announcements.length ? <p className="rounded-md border border-dashed border-[var(--border)] p-3 text-xs text-[var(--text-muted)]">No announcements are visible to you yet.</p> : null}</div></Card>
    </section>

    <section className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
      <Card className="overflow-hidden"><div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4"><div><Kicker>Recent policies</Kicker><h2 className="mt-1 text-lg font-semibold">Book activity</h2></div><Link href="/log-a-sale" className="rounded-md border border-blue-400/30 bg-blue-500/10 px-3 py-2 text-xs font-semibold text-blue-100 hover:bg-blue-500/20">Add one</Link></div><div className="overflow-x-auto"><table className="w-full min-w-[570px] text-left text-xs"><thead className="bg-[var(--surface-2)] text-[9px] uppercase tracking-[0.14em] text-[var(--text-muted)]"><tr><th className="px-5 py-3">Client</th><th className="px-3 py-3">Product</th><th className="px-3 py-3">AP</th><th className="px-3 py-3">Status</th></tr></thead><tbody>{recentPolicies.map((policy) => <tr key={policy.id} className="border-t border-[var(--border)]"><td className="px-5 py-3 font-semibold text-[var(--text-primary)]">{policy.client}<p className="mt-0.5 font-normal text-[10px] text-[var(--text-muted)]">{policy.carrier}</p></td><td className="px-3 py-3 text-[var(--text-secondary)]">{policy.product}</td><td className="px-3 py-3 text-[var(--text-primary)]">{money(policy.annualPremium)}</td><td className="px-3 py-3"><Badge tone={policy.lapseRisk ? 'amber' : policy.status === 'Active' ? 'green' : 'slate'}>{policy.status}</Badge></td></tr>)}</tbody></table></div></Card>
      <Card className="p-5"><Kicker>Phone command</Kicker><h2 className="mt-2 text-lg font-semibold">Inbound and dialer readiness</h2><div className="mt-4 grid grid-cols-2 gap-2"><MetricTile label="Inbound queue" value={String(inbound)} href="/inbound-calls" /><MetricTile label="Callbacks" value={String(callbacks)} href="/dialer" /><MetricTile label="Available agents" value={String(available)} href="/agents" /><MetricTile label="3-line dialer" value={liveData ? 'Gated' : 'Ready'} href="/power-dialer" /></div><div className="mt-4 rounded-md border border-blue-400/20 bg-blue-500/[0.06] p-3 text-[11px] leading-5 text-blue-100/85">{liveData ? 'Call records are durable. Live voice remains disabled until Abel approves a controlled one-lane test with a chosen number.' : 'Demo queue actions are local to this browser. The actual phone provider is not configured and cannot be activated here.'}</div><div className="mt-4 flex gap-2">{(['AVAILABLE', 'BREAK', 'OFF'] as AgentAvailability[]).map((status) => <ActionButton key={status} disabled={presenceSaving || (!demoEnabled && status === availability)} tone={status === 'AVAILABLE' ? 'green' : 'slate'} onClick={() => updatePresence(status)} className="flex-1">{presenceSaving ? 'Saving…' : status === 'OFF' ? 'Off' : status[0] + status.slice(1).toLowerCase()}</ActionButton>)}</div>{presenceNotice ? <p role="status" className="mt-3 text-xs text-amber-100">{presenceNotice}</p> : null}</Card>
    </section>
  </div>;
}

function MetricTile({ label, value, href }: { label: string; value: string; href: string }) {
  return <Link href={href} className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-3 transition hover:border-blue-400/30"><p className="text-[9px] font-black uppercase tracking-[0.12em] text-[var(--text-muted)]">{label}</p><p className="mt-2 text-xl font-semibold text-[var(--text-primary)]">{value}</p></Link>;
}

function ProviderGatedView({ label, title, detail, calls = [], liveMode = false, twilioConfigured = false }: { label: string; title: string; detail: string; calls?: CommandCall[]; liveMode?: boolean; twilioConfigured?: boolean }) {
  return <div className="space-y-5"><section className="flex flex-col gap-3 border-b border-[var(--border)] pb-5"><Kicker>{label}</Kicker><div><h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">{title}</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--text-secondary)]">{detail}</p></div><Badge tone="amber">Provider action locked</Badge></section><Card className="border-amber-400/20 bg-amber-500/[0.045] p-5"><p className="text-sm font-semibold text-amber-100">{liveMode ? (twilioConfigured ? 'The CRM is live and Twilio is connected. Live dialing and texting stay off until they are switched on.' : 'The CRM is live. Calling and texting turn on once Twilio is connected.') : 'The durable Preview CRM is connected, but provider activity is not.'}</p><p className="mt-2 max-w-3xl text-sm leading-6 text-amber-100/75">No message is sent, no number is called, and no provider configuration is changed from this screen. Enabling the next step requires the controlled provider setup and Abel’s explicit approval.</p></Card>{calls.length ? <Card className="overflow-hidden"><div className="border-b border-[var(--border)] px-5 py-4"><Kicker>Durable call history</Kicker><h2 className="mt-1 text-lg font-semibold">Recorded workflow state</h2></div><div className="divide-y divide-[var(--border)]">{calls.slice(0, 12).map((call) => <div key={call.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm"><span className="font-semibold text-[var(--text-primary)]">{call.leadName}</span><span className="text-[var(--text-muted)]">{call.direction} · {call.disposition}</span><span className="ml-auto text-xs text-[var(--text-muted)]">{call.at}</span></div>)}</div></Card> : null}</div>;
}

function MessagingView(props: CommandViewProps) {
  if (!props.demoEnabled) return <DurableMessagingView {...props} />;
  return <MessagingPreviewView {...props} />;
}

function DurableMessagingView({ workspace, mutate }: CommandViewProps) {
  const [selectedId, setSelectedId] = useState(workspace.leads[0]?.id || '');
  const [channel, setChannel] = useState<'sms' | 'email'>('sms');
  const [purpose, setPurpose] = useState<'marketing' | 'transactional'>('marketing');
  const [body, setBody] = useState(''); const [subject, setSubject] = useState(''); const [source, setSource] = useState('Manual CRM entry');
  const [permission, setPermission] = useState<'unknown' | 'granted' | 'denied' | 'do_not_contact'>('unknown');
  const [busy, setBusy] = useState(false); const [notice, setNotice] = useState('');
  const selected = workspace.leads.find((lead) => lead.id === selectedId) || workspace.leads[0];
  const thread = workspace.messages.filter((message) => message.leadId === selected?.id);
  const permissions = workspace.messagePermissions.filter((item) => item.leadId === selected?.id);
  async function saveDraft() {
    if (!selected || !body.trim() || busy) return;
    setBusy(true); setNotice('');
    try { await mutate({ type: 'message.draft', leadId: selected.id, channel, purpose, body: body.trim(), ...(channel === 'email' && subject.trim() ? { subject: subject.trim() } : {}) }); setBody(''); setSubject(''); setNotice('Draft stored in the durable Preview timeline. Nothing was sent.'); }
    catch (error) { setNotice(error instanceof Error ? error.message : 'The draft could not be stored.'); } finally { setBusy(false); }
  }
  async function savePermission() {
    if (!selected || !source.trim() || busy) return;
    setBusy(true); setNotice('');
    try { await mutate({ type: 'message.permission', leadId: selected.id, channel, purpose, status: permission, source: source.trim() }); setNotice(permission === 'do_not_contact' ? 'Opt-out recorded and outreach is paused for this channel.' : 'Permission record saved to the durable Preview timeline.'); }
    catch (error) { setNotice(error instanceof Error ? error.message : 'The permission record could not be saved.'); } finally { setBusy(false); }
  }
  return <div className="space-y-5"><PageIntro label="Messaging" title="Durable history and draft-only outreach." detail="Inbound history, consent records, and drafts are stored per assigned lead. Sending is hard-disabled: no provider, SMS, or email action can happen here." />
    <div className="grid gap-5 xl:grid-cols-[280px_1fr]">
      <Card className="max-h-[720px] overflow-auto"><div className="border-b border-[var(--border)] p-4"><Kicker>Assigned leads</Kicker><p className="mt-1 text-xs text-[var(--text-muted)]">Select a durable record</p></div>{workspace.leads.map((lead) => <button key={lead.id} type="button" onClick={() => setSelectedId(lead.id)} className={'w-full border-b border-[var(--border)] p-4 text-left ' + (lead.id === selected?.id ? 'bg-blue-500/[0.09]' : 'hover:bg-[var(--surface-2)]')}><p className="text-sm font-semibold text-[var(--text-primary)]">{lead.name}</p><p className="mt-1 text-xs text-[var(--text-muted)]">{lead.phone || lead.email || 'No reachable destination'}</p></button>)}{!workspace.leads.length ? <Empty label="No assigned durable leads are available." /> : null}</Card>
      <div className="space-y-5"><Card className="p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><Kicker>Conversation record</Kicker><h2 className="mt-1 text-xl font-semibold">{selected?.name || 'Select a lead'}</h2><p className="mt-1 text-xs text-[var(--text-muted)]">{selected?.phone} · {selected?.email || 'No email'}</p></div><Badge tone="amber">Sending OFF</Badge></div><div className="mt-5 max-h-[300px] space-y-3 overflow-auto">{thread.map((message) => <div key={message.id} className={'max-w-[85%] rounded-lg border p-3 text-xs leading-5 ' + (message.direction === 'inbound' ? 'mr-auto border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-primary)]' : 'ml-auto border-amber-400/20 bg-amber-500/[0.06] text-amber-50')}><p>{message.body}</p><p className="mt-1 text-[10px] text-[var(--text-muted)]">{message.channel || 'SMS'} · {message.status || 'Stored'} · {message.at}</p></div>)}{!thread.length ? <Empty label="No durable message records for this lead." /> : null}</div></Card>
        <div className="grid gap-5 lg:grid-cols-2"><Card className="p-5"><Kicker>Compose draft</Kicker><p className="mt-2 text-sm text-[var(--text-secondary)]">This stores a draft only. There is no send control.</p><div className="mt-4 grid grid-cols-2 gap-2"><select value={channel} onChange={(event) => setChannel(event.target.value as 'sms' | 'email')} className="rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]"><option value="sms">SMS</option><option value="email">Email</option></select><select value={purpose} onChange={(event) => setPurpose(event.target.value as 'marketing' | 'transactional')} className="rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]"><option value="marketing">Marketing</option><option value="transactional">Transactional</option></select></div>{channel === 'email' ? <input value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Subject (optional)" className="mt-2 w-full rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]" /> : null}<textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder="Draft content — not sent" className="mt-2 min-h-[110px] w-full rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]" /><ActionButton disabled={busy || !selected || !body.trim()} onClick={() => { void saveDraft(); }} className="mt-3">{busy ? 'Saving…' : 'Store draft (not send)'}</ActionButton></Card>
          <Card className="p-5"><Kicker tone="amber">Consent / opt-out</Kicker><p className="mt-2 text-sm text-[var(--text-secondary)]">Record the source before a future provider workflow is considered.</p><select value={permission} onChange={(event) => setPermission(event.target.value as 'unknown' | 'granted' | 'denied' | 'do_not_contact')} className="mt-4 w-full rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]"><option value="unknown">Unknown</option><option value="granted">Documented consent</option><option value="denied">Denied</option><option value="do_not_contact">Do not contact / opt-out</option></select><input value={source} onChange={(event) => setSource(event.target.value)} placeholder="Consent source" className="mt-2 w-full rounded border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs text-[var(--text-primary)]" /><ActionButton disabled={busy || !selected || !source.trim()} tone="slate" onClick={() => { void savePermission(); }} className="mt-3">{busy ? 'Saving…' : 'Save permission record'}</ActionButton><div className="mt-4 space-y-2">{permissions.map((item) => <div key={item.channel + item.purpose} className="rounded border border-[var(--border)] p-2 text-[10px] text-[var(--text-secondary)]"><p>{item.channel} · {item.purpose}: <span className="font-semibold text-[var(--text-primary)]">{item.status}</span></p><p className="mt-1">{item.source} · {item.capturedAt}</p></div>)}{!permissions.length ? <p className="text-xs text-amber-100">No consent or opt-out record exists yet.</p> : null}</div></Card></div>
        {notice ? <p role="status" className="text-xs text-amber-100">{notice}</p> : null}</div></div></div>;
}

function MessagingPreviewView({ workspace, setWorkspace }: CommandViewProps) {
  const [selectedId, setSelectedId] = useState(workspace.leads[0]?.id || '');
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const selected = workspace.leads.find((lead) => lead.id === selectedId) || workspace.leads[0];
  const thread = workspace.messages.filter((message) => message.leadId === selected?.id);
  const matchingLeads = workspace.leads.filter((lead) => `${lead.name} ${lead.phone} ${lead.email}`.toLowerCase().includes(search.trim().toLowerCase()));
  const writeInternalNote = () => {
    const body = note.trim();
    if (!body || !selected) return;
    setWorkspace((current) => ({ ...current, messages: [...current.messages, { id: `msg-${Date.now()}`, leadId: selected.id, body: `Internal preview note: ${body}`, at: timestamp(), direction: 'system' }], timeline: [...current.timeline, { id: `evt-${Date.now()}`, leadId: selected.id, kind: 'note', title: 'Internal note added', detail: body, at: timestamp() }] }));
    setNote('');
  };
  return <div className="space-y-5"><PageIntro label="Messaging" title="One lead, one conversation trail." detail="This preview inbox is browser-local. Provider sends are disabled by design." /><Card className="grid min-h-[620px] overflow-hidden lg:grid-cols-[300px_1fr]"><aside className="border-b border-[var(--border)] bg-[var(--surface-2)] lg:border-b-0 lg:border-r"><div className="border-b border-[var(--border)] p-4"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search conversations" className="w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]" /></div><div className="max-h-[550px] overflow-auto">{matchingLeads.map((lead) => { const last = workspace.messages.filter((message) => message.leadId === lead.id).at(-1); const active = lead.id === selected?.id; return <button key={lead.id} type="button" onClick={() => setSelectedId(lead.id)} className={`w-full border-b border-[var(--border)] p-4 text-left transition ${active ? 'bg-blue-500/[0.09]' : 'hover:bg-[var(--surface-2)]'}`}><div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold text-[var(--text-primary)]">{lead.name}</span><span className="text-[10px] text-[var(--text-muted)]">{last?.at || lead.lastActivity}</span></div><p className="mt-1 truncate text-xs text-[var(--text-muted)]">{last?.body || 'No preview messages yet'}</p></button>; })}{!matchingLeads.length ? <Empty label="No preview conversations match that search." /> : null}</div></aside><section className="flex min-w-0 flex-col"><div className="border-b border-[var(--border)] p-5"><Kicker>Lead conversation</Kicker><h2 className="mt-2 text-xl font-semibold">{selected?.name || 'Select a lead'}</h2><p className="mt-1 text-xs text-[var(--text-muted)]">{selected?.phone} · {selected?.consent}</p></div><div className="flex-1 space-y-3 p-5">{thread.length ? thread.map((message) => <div key={message.id} className={`max-w-[78%] rounded-lg p-3 text-xs leading-5 ${message.direction === 'inbound' ? 'mr-auto border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-primary)]' : message.direction === 'outbound' ? 'ml-auto border border-blue-400/20 bg-blue-500/[0.1] text-blue-50' : 'mx-auto border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)]'}`}><p>{message.body}</p><p className="mt-1 text-[9px] text-[var(--text-muted)]">{message.at}</p></div>) : <Empty label="No preview messages for this lead." />}</div><div className="border-t border-[var(--border)] p-4"><div className="flex gap-2"><input value={note} onChange={(event) => setNote(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') writeInternalNote(); }} placeholder="Add an internal note (not sent)" className="min-w-0 flex-1 rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]" /><ActionButton onClick={writeInternalNote}>Save note</ActionButton></div><p className="mt-2 text-[10px] text-[var(--text-muted)]">SMS and email sending stay disabled until an approved provider, consent, sender identity, and delivery test exist.</p></div></section></Card></div>;
}

function DialerView(props: CommandViewProps) {
  if (!props.demoEnabled) return props.twilioStatus?.liveDialing ? <LiveDialer manual /> : <SimulatedPowerDialer manual liveMode={props.liveMode} />;
  return <DialerPreviewView {...props} />;
}

function DialerPreviewView({ workspace, setWorkspace }: CommandViewProps) {
  const queue = workspace.leads.filter((lead) => lead.stage !== 'Closed');
  const [selectedId, setSelectedId] = useState(queue[0]?.id || '');
  const [sessionOn, setSessionOn] = useState(false);
  const [disposition, setDisposition] = useState('Callback');
  const [note, setNote] = useState('');
  const lead = workspace.leads.find((item) => item.id === selectedId) || queue[0];
  const log = () => {
    if (!lead) return;
    const at = timestamp();
    const nextStage = disposition === 'Quoted' ? 'Quoted' : disposition === 'Appointment set' ? 'Appointment' : 'Contacted';
    const call: CommandCall = { id: `call-demo-${workspace.calls.length + 1}`, leadId: lead.id, leadName: lead.name, direction: 'Outbound', disposition, at, duration: 'Demo', note: note || 'Preview dialer disposition logged locally.' };
    setWorkspace((current) => ({ ...current, leads: current.leads.map((item) => item.id === lead.id ? { ...item, stage: nextStage, lastActivity: 'Just now' } : item), calls: [call, ...current.calls], timeline: [...current.timeline, { id: `evt-dialer-${current.timeline.length + 1}`, leadId: lead.id, kind: 'disposition', title: `Dialer disposition · ${disposition}`, detail: note || 'No phone call was placed. This is a preview event.', at }] }));
    setNote('');
  };
  return <div className="space-y-5"><PageIntro label="Dialer" title="Single-line call workflow." detail="Session controls log preview workflow events only. No browser phone or provider API is connected." /><div className="grid gap-5 xl:grid-cols-[320px_1fr]"> <Card className="overflow-hidden"><div className="border-b border-[var(--border)] p-4"><Kicker>Demo queue</Kicker><p className="mt-2 text-sm font-semibold">{queue.length} records waiting</p></div><div className="max-h-[590px] overflow-auto">{queue.map((item) => <button key={item.id} type="button" onClick={() => setSelectedId(item.id)} className={`w-full border-b border-[var(--border)] p-4 text-left ${item.id === lead?.id ? 'bg-blue-500/[0.09]' : 'hover:bg-[var(--surface-2)]'}`}><p className="text-sm font-semibold text-[var(--text-primary)]">{item.name}</p><p className="mt-1 text-xs text-[var(--text-muted)]">{item.phone} · {item.stage}</p><p className="mt-2 text-[10px] text-blue-200">{item.callbackAt}</p></button>)}</div></Card><Card className="p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><Kicker>Single-line session</Kicker><h2 className="mt-2 text-2xl font-semibold">{lead?.name || 'Queue empty'}</h2><p className="mt-1 text-sm text-[var(--text-muted)]">{lead?.phone} · {lead?.state} · {lead?.source}</p></div><Badge tone={sessionOn ? 'green' : 'slate'}>{sessionOn ? 'Demo session active' : 'Session paused'}</Badge></div><div className="mt-5 grid gap-3 sm:grid-cols-3"><Info label="Consent" value={lead?.consent || '—'} /><Info label="Next action" value={lead?.callbackAt || '—'} /><Info label="Assigned" value={lead?.assignedTo || '—'} /></div><div className="mt-6 rounded-lg border border-blue-400/20 bg-blue-500/[0.06] p-4"><p className="text-sm font-semibold text-blue-100">No call is placed from this screen.</p><p className="mt-1 text-xs leading-5 text-blue-100/70">The production gate still requires durable queue reservation, DNC/consent, calling window, device registration, provider callback validation, and abandonment controls.</p></div><div className="mt-5 flex flex-wrap gap-2"><ActionButton tone={sessionOn ? 'slate' : 'green'} onClick={() => setSessionOn((on) => !on)}>{sessionOn ? 'Pause demo session' : 'Start demo session'}</ActionButton><ActionButton tone="slate" onClick={() => setSelectedId(queue[(queue.findIndex((item) => item.id === lead?.id) + 1) % Math.max(queue.length, 1)]?.id || '')}>Preview next lead</ActionButton></div><div className="mt-6 grid gap-3 md:grid-cols-[190px_1fr]"><label className="text-xs text-[var(--text-muted)]">Disposition<select value={disposition} onChange={(event) => setDisposition(event.target.value)} className="mt-2 w-full rounded-md border border-[var(--border)] bg-[var(--surface-1)] px-3 py-2 text-xs text-[var(--text-primary)]"><option>Callback</option><option>Quoted</option><option>Appointment set</option><option>No answer</option><option>Not interested</option></select></label><label className="text-xs text-[var(--text-muted)]">Call note<textarea value={note} onChange={(event) => setNote(event.target.value)} className="mt-2 min-h-[78px] w-full rounded-md border border-[var(--border)] bg-[var(--surface-1)] px-3 py-2 text-xs text-[var(--text-primary)]" placeholder="Saved to the fictional preview timeline only." /></label></div><ActionButton disabled={!sessionOn || !lead} onClick={log} className="mt-4">Log demo disposition</ActionButton></Card></div></div>;
}

function PowerDialerView(props: CommandViewProps) {
  if (!props.demoEnabled) {
    if (props.twilioStatus?.liveDialing && props.twilioStatus.parallelDialing) return <ParallelDialer />;
    return props.twilioStatus?.liveDialing ? <LiveDialer /> : <SimulatedPowerDialer liveMode={props.liveMode} />;
  }
  return <PowerDialerPreviewView {...props} />;
}

function PowerDialerPreviewView({ workspace, setWorkspace }: CommandViewProps) {
  const leads = workspace.leads.filter((lead) => lead.stage !== 'Closed');
  const [running, setRunning] = useState(false);
  const setLineLead = (lineNumber: 1 | 2 | 3, leadId: string) => setWorkspace((current) => ({ ...current, dialerLines: current.dialerLines.map((line) => line.line === lineNumber ? { ...line, leadId: leadId || undefined, state: leadId ? 'Previewing' : 'Ready' } : line) }));
  const cycle = () => setWorkspace((current) => ({ ...current, dialerLines: current.dialerLines.map((line, index) => ({ ...line, leadId: leads[(index + 2) % leads.length]?.id, state: index === 0 ? 'Wrap-up' : 'Previewing' })) }));
  return <div className="space-y-5"><PageIntro label="Power Dialer" title="Three-line operational simulation." detail="This is a queue and wrap-up rehearsal. It is not live dialing and cannot connect a call." /><DemoScreenPop workspace={workspace} setWorkspace={setWorkspace} /><Card className="p-5"><div className="flex flex-wrap items-start justify-between gap-4"><div><Kicker>1–3 line control</Kicker><h2 className="mt-2 text-xl font-semibold">Work the queue without inventing a phone system.</h2></div><div className="flex gap-2"><Badge tone={running ? 'green' : 'slate'}>{running ? 'Demo run active' : 'Preflight'}</Badge><ActionButton tone={running ? 'slate' : 'green'} onClick={() => setRunning((value) => !value)}>{running ? 'Stop demo run' : 'Run demo lanes'}</ActionButton></div></div><div className="mt-6 grid gap-4 lg:grid-cols-3">{workspace.dialerLines.map((line) => { const lead = workspace.leads.find((item) => item.id === line.leadId); return <section key={line.line} className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-4"><div className="flex items-center justify-between"><Kicker tone={line.state === 'Wrap-up' ? 'amber' : line.state === 'Previewing' ? 'blue' : 'slate'}>Line {line.line}</Kicker><Badge tone={line.state === 'Wrap-up' ? 'amber' : line.state === 'Previewing' ? 'blue' : 'slate'}>{line.state}</Badge></div><p className="mt-5 text-lg font-semibold text-[var(--text-primary)]">{lead?.name || 'No lead reserved'}</p><p className="mt-1 text-xs text-[var(--text-muted)]">{lead ? `${lead.phone} · ${lead.stage}` : 'Choose a fictional record to preview.'}</p><select value={line.leadId || ''} onChange={(event) => setLineLead(line.line, event.target.value)} className="mt-5 w-full rounded-md border border-[var(--border)] bg-[var(--surface-1)] px-3 py-2 text-xs text-[var(--text-primary)]"><option value="">No preview lead</option>{leads.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.stage}</option>)}</select><p className="mt-4 text-[10px] leading-4 text-[var(--text-muted)]">No actual dial occurs. Exact-number DNC, consent, local-window, abandonment, and provider checks are still required before real release.</p></section>; })}</div><div className="mt-5 flex flex-wrap gap-2"><ActionButton tone="slate" onClick={cycle}>Advance demo queue</ActionButton><Link href="/call-queue" className="rounded-md border border-[var(--border)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-1)]">Open Call Queue →</Link></div></Card></div>;
}

function demoCallIntelligence(now = new Date()): CommandCallIntelligence[] {
  const at = (minutes: number) => new Date(now.valueOf() - minutes * 60_000).toISOString();
  return [
    { id: 'fictional-call-1', lead_id: 'lead-demo-1', direction: 'inbound', from_number: '+12025550101', to_number: '+12025550199', started_at: at(14), ended_at: at(11), duration_seconds: 180, status: 'completed', disposition: 'Quoted', summary: 'Fictional preview summary: requested final expense information.', transcript: 'Agent: This is fictional Preview data.\nLead: Understood.', recording_url: null, transferred_to: null, transferred_at: null },
    { id: 'fictional-call-2', lead_id: null, direction: 'inbound', from_number: '+12025550102', to_number: '+12025550199', started_at: at(38), ended_at: null, duration_seconds: 0, status: 'abandoned', disposition: 'No answer', summary: 'Fictional Preview no-answer record.', transcript: null, recording_url: null, transferred_to: null, transferred_at: null },
  ];
}

function AIPowerDialerView({ workspace, demoEnabled, blandWebhookConfigured, blandDialingConfigured, isOwner }: CommandViewProps) {
  const [calls, setCalls] = useState<CommandCallIntelligence[]>([]);
  const [callNotice, setCallNotice] = useState('');
  const [transcriptSearch, setTranscriptSearch] = useState('');
  const [leadSearch, setLeadSearch] = useState('');
  const [stage, setStage] = useState('All');
  const [assignedTo, setAssignedTo] = useState('All');

  useEffect(() => {
    if (demoEnabled) return;
    const term = transcriptSearch.trim();
    if (term.length === 1) return;
    let active = true;
    const query = term.length >= 2 ? '?q=' + encodeURIComponent(term) : '';
    void fetch('/api/command/calls' + query, { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json().catch(() => null) as { calls?: CommandCallIntelligence[] } | null;
        if (!response.ok || !Array.isArray(body?.calls)) throw new Error('Call intelligence is unavailable.');
        if (active) { setCalls(body.calls); setCallNotice(''); }
      })
      .catch(() => { if (active) { setCalls([]); setCallNotice('Call intelligence could not be loaded.'); } });
    return () => { active = false; };
  }, [demoEnabled, transcriptSearch]);

  const visibleCalls = demoEnabled ? demoCallIntelligence() : calls;
  const stats = useMemo(() => powerDialerStats(visibleCalls), [visibleCalls]);
  const calledLeadIds = useMemo(() => new Set(visibleCalls.map((call) => call.lead_id).filter((id): id is string => Boolean(id))), [visibleCalls]);
  const agents = useMemo(() => Array.from(new Set(workspace.leads.map((lead) => lead.assignedTo).filter(Boolean))).sort(), [workspace.leads]);
  const queue = useMemo(() => workspace.leads.filter((lead) => {
    const haystack = (lead.name + ' ' + lead.phone).toLowerCase();
    return lead.stage !== 'Closed' && !calledLeadIds.has(lead.id) && (!leadSearch.trim() || haystack.includes(leadSearch.trim().toLowerCase())) && (stage === 'All' || lead.stage === stage) && (!isOwner || assignedTo === 'All' || lead.assignedTo === assignedTo);
  }), [workspace.leads, calledLeadIds, leadSearch, stage, isOwner, assignedTo]);
  const leadName = (leadId: string | null) => workspace.leads.find((lead) => lead.id === leadId)?.name || 'Unmatched caller';
  const rate = stats.abandonRate === null ? 'n/a' : (stats.abandonRate * 100).toFixed(1) + '%';
  const rateWarning = stats.abandonRate !== null && stats.abandonRate > 0.03;
  const cardSubtitle = demoEnabled ? 'Fictional Preview · America/Los_Angeles' : 'Durable call logs · America/Los_Angeles';
  const formatTime = (value: string | null) => value ? new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value)) : 'Time unavailable';

  return <div className="space-y-5"><PageIntro label="Upline Agent AI" title="AI Power Dialer" detail="Voice intelligence workspace. Live dialing is disabled in Preview; this screen never starts a provider call." />
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-400/25 bg-blue-500/[0.06] p-4 shadow-[0_0_32px_rgba(34,211,238,0.08)]"><div><p className="text-sm font-semibold text-[var(--text-primary)]">Bland.ai voice agent <span className="ml-2 rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2 py-1 text-[10px] text-[var(--text-muted)]">{blandWebhookConfigured ? 'Webhook ready (server-side)' : 'Not configured'}</span><span className="ml-2 rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2 py-1 text-[10px] text-[var(--text-muted)]">{blandDialingConfigured ? 'Dialing configured' : 'Dialing not configured'}</span></p><p className="mt-1 text-xs text-[var(--text-muted)]">Server-side status only — no credential is exposed here. Live dialing remains disabled in Preview.</p></div><button type="button" disabled title="Disabled in Preview: no provider is connected" className="rounded-md border border-[var(--border)] px-3 py-2 text-xs font-bold text-[var(--text-muted)] opacity-60">Start AI dialing</button></section>
    {!demoEnabled ? <SimulatedAiQueue /> : null}
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Card className="p-4"><Kicker>Today’s Calls</Kicker><p className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">{stats.todayCalls}</p><p className="mt-1 text-[10px] text-[var(--text-muted)]">{cardSubtitle}</p></Card>
      <Card className="p-4"><Kicker>Hot Transfers</Kicker><p className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">{stats.hotTransfers}</p><p className="mt-1 text-[10px] text-[var(--text-muted)]">Today · America/Los_Angeles</p></Card>
      <Card className="p-4"><Kicker>Leads in Queue</Kicker><p className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">{queue.length}</p><p className="mt-1 text-[10px] text-[var(--text-muted)]">Visible open leads with no call-log record</p></Card>
      <Card className="p-4"><Kicker>Abandon Rate</Kicker><p className={"mt-2 text-2xl font-semibold " + (rateWarning ? 'text-[var(--warning)]' : 'text-[var(--text-primary)]')}>{stats.todayCalls ? rate : 'No calls yet'}</p><p className="mt-1 text-[10px] text-[var(--text-muted)]">{stats.abandonRate === null && stats.todayCalls ? 'n/a until 10 calls today' : rateWarning ? 'Above 3% review threshold' : 'No-answer / abandoned / missed only'}</p></Card>
    </section>
    <Card className="border-blue-400/25 bg-blue-500/[0.045] p-5"><Kicker>Voice compliance</Kicker><p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">Only call from 8am to 9pm in each lead’s local time. Prior express written consent is required, STOP responses must stay suppressed, and abandon rate must remain below 3%. Live dialing is disabled in Preview.</p></Card>
    <section className="grid gap-5 xl:grid-cols-2"><Card className="p-5"><Kicker>Lead Queue</Kicker><h2 className="mt-2 text-lg font-semibold">Visible, read-only leads</h2><div className="mt-4 grid gap-2 sm:grid-cols-2"><input value={leadSearch} onChange={(event) => setLeadSearch(event.target.value)} placeholder="Search name or phone" className="rounded border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)]" /><select value={stage} onChange={(event) => setStage(event.target.value)} className="rounded border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)]"><option>All</option>{['New', 'Contacted', 'Quoted', 'Appointment', 'Application'].map((value) => <option key={value}>{value}</option>)}</select>{isOwner ? <select value={assignedTo} onChange={(event) => setAssignedTo(event.target.value)} className="rounded border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)] sm:col-span-2"><option>All</option>{agents.map((agent) => <option key={agent}>{agent}</option>)}</select> : null}</div><div className="mt-4 max-h-[420px] space-y-2 overflow-auto">{queue.map((lead) => { const last = visibleCalls.find((call) => call.lead_id === lead.id); return <div key={lead.id} className="rounded border border-[var(--border)] bg-[var(--surface-2)] p-3 text-xs"><p className="font-semibold text-[var(--text-primary)]">{lead.name}</p><p className="mt-1 text-[var(--text-muted)]">{maskPhone(lead.phone)} · {lead.stage} · {lead.assignedTo}</p><p className="mt-1 text-[10px] text-[var(--text-muted)]">Last call: {last ? (last.disposition || last.status || 'Recorded') : 'No call-log record'}</p></div>; })}{!queue.length ? <Empty label="No eligible visible leads match these filters." /> : null}</div></Card>
      <Card className="p-5"><Kicker>Call Intelligence</Kicker><h2 className="mt-2 text-lg font-semibold">Webhook call history</h2><input value={transcriptSearch} onChange={(event) => setTranscriptSearch(event.target.value)} placeholder="Search transcript or summary (2+ characters)" className="mt-4 w-full rounded border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)]" /><p className="mt-2 text-[10px] text-[var(--text-muted)]">Search runs server-side against your visible records.</p><div className="mt-4 max-h-[520px] space-y-2 overflow-auto">{visibleCalls.map((call) => { const number = call.direction === 'inbound' ? call.from_number : call.to_number; const safeRecording = typeof call.recording_url === 'string' && call.recording_url.startsWith('https://') ? call.recording_url : null; return <article key={call.id} className="rounded border border-[var(--border)] bg-[var(--surface-2)] p-3 text-xs"><div className="flex flex-wrap items-center gap-2"><p className="font-semibold text-[var(--text-primary)]">{call.direction === 'inbound' ? 'Inbound' : 'Outbound'} · {leadName(call.lead_id)}</p>{callIsTransfer(call) ? <Badge tone="blue">Transfer</Badge> : null}</div><p className="mt-1 text-[var(--text-muted)]">{formatTime(call.started_at)} · {maskPhone(number)} · {call.duration_seconds === null ? '—' : call.duration_seconds + 's'}</p><p className="mt-1 text-[var(--text-secondary)]">{call.disposition || call.status || 'Recorded'}{call.summary ? ' · ' + call.summary : ''}</p>{call.transcript ? <details className="mt-2"><summary className="cursor-pointer text-[var(--primary)]">Show transcript</summary><p className="mt-2 whitespace-pre-wrap text-[var(--text-secondary)]">{call.transcript}</p></details> : null}{safeRecording ? <a href={safeRecording} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-[var(--primary)] hover:underline">Open recording</a> : null}</article>; })}{!visibleCalls.length ? <Empty label={callNotice || 'No calls logged yet. Calls will appear here after the Bland webhook is connected.'} /> : null}</div></Card></section>
    {demoEnabled ? <p className="text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">Fictional Preview data only · 202-555-01xx samples</p> : null}
  </div>;
}

function InboundCallsView(props: CommandViewProps) {
  if (!props.demoEnabled) return <DurableVoiceView workspace={props.workspace} inbound availability={props.workspace.availability} setPresence={(status) => props.mutate({ type: 'presence.set', status })} />;
  return <InboundCallsPreviewView {...props} />;
}

function InboundCallsPreviewView({ workspace, setWorkspace }: CommandViewProps) {
  const inbound = workspace.calls.filter((call) => call.direction === 'Inbound').slice(0, 6);
  const setAvailability = (availability: AgentAvailability) => setWorkspace((current) => ({ ...current, availability }));
  const simulateInbound = () => {
    const id = `lead-demo-${Date.now()}`;
    const now = timestamp();
    const lead: CommandLead = { id, name: 'Sam Preview', phone: '(555) 010-0450', email: 'sam.preview@example.test', state: 'CA', age: 65, source: 'Facebook Lead Form · Demo', stage: 'New', assignedTo: 'Jordan Rowe', score: 79, consent: 'Documented', callbackAt: 'Today · 4:30 PM', lastActivity: 'Just now', tags: ['inbound', 'simulated'] };
    const call: CommandCall = { id: `call-${Date.now()}`, leadId: id, leadName: lead.name, direction: 'Inbound', disposition: 'Queued', at: now, duration: '—', note: 'Simulated preview inbound call. No telecom event was received.' };
    setWorkspace((current) => ({ ...current, leads: [lead, ...current.leads], calls: [call, ...current.calls], timeline: [...current.timeline, { id: `evt-${Date.now()}`, leadId: id, kind: 'call', title: 'Simulated inbound call queued', detail: 'Preview-only local event; no provider traffic.', at: now }] }));
  };
  const accept = (call: CommandCall) => setWorkspace((current) => ({ ...current, calls: current.calls.map((item) => item.id === call.id ? { ...item, disposition: 'Accepted' } : item), leads: current.leads.map((lead) => lead.id === call.leadId ? { ...lead, stage: 'Contacted', lastActivity: 'Just now' } : lead), timeline: [...current.timeline, { id: `evt-${Date.now()}`, leadId: call.leadId, kind: 'disposition', title: 'Demo inbound accepted', detail: 'Accepted locally in preview. No telephone connection was made.', at: timestamp() }] }));
  return <div className="space-y-5"><PageIntro label="Inbound Calls" title="Live-screen workflow, safely simulated." detail="Availability changes and queue accepts are local preview state; the real inbound provider is not connected." /><section className="grid gap-5 xl:grid-cols-[0.72fr_1.28fr]"><Card className="p-5"><Kicker>Agent presence</Kicker><h2 className="mt-2 text-xl font-semibold">{workspace.availability === 'OFF' ? 'Off' : workspace.availability[0] + workspace.availability.slice(1).toLowerCase()}</h2><div className="mt-5 grid grid-cols-3 gap-2">{(['AVAILABLE', 'BREAK', 'OFF'] as AgentAvailability[]).map((status) => <ActionButton key={status} tone={status === 'AVAILABLE' ? 'green' : 'slate'} onClick={() => setAvailability(status)} className={workspace.availability === status ? 'ring-1 ring-blue-400/60' : ''}>{status === 'OFF' ? 'Off' : status[0] + status.slice(1).toLowerCase()}</ActionButton>)}</div><div className="mt-5 rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-3"><p className="text-xs font-semibold text-[var(--text-primary)]">Provider state: disconnected</p><p className="mt-1 text-[11px] leading-5 text-[var(--text-muted)]">When real inbound is authorized, it must use signed callbacks, durable queue state, consent/disclosure controls, and actual agent device readiness.</p></div><ActionButton onClick={simulateInbound} className="mt-5 w-full">Simulate demo inbound</ActionButton></Card><Card className="overflow-hidden"><div className="flex items-center justify-between border-b border-[var(--border)] p-5"><div><Kicker>Live inbound queue</Kicker><h2 className="mt-2 text-xl font-semibold">Incoming lead screen</h2></div><Badge tone="blue">Demo signal</Badge></div><div className="divide-y divide-[var(--border)]">{inbound.map((call) => { const lead = workspace.leads.find((item) => item.id === call.leadId); return <div key={call.id} className="flex flex-wrap items-center gap-4 p-4"><div className="grid h-9 w-9 place-items-center rounded-full bg-blue-500/15 text-sm text-blue-200">↙</div><div className="min-w-[180px] flex-1"><p className="text-sm font-semibold text-[var(--text-primary)]">{call.leadName}</p><p className="mt-1 text-xs text-[var(--text-muted)]">{lead?.phone || 'No number'} · {lead?.state || '—'} · {call.at}</p></div><Badge tone={call.disposition === 'Accepted' ? 'green' : 'amber'}>{call.disposition}</Badge><ActionButton disabled={call.disposition === 'Accepted'} onClick={() => accept(call)}>Accept locally</ActionButton></div>; })}{!inbound.length ? <Empty label="No demo inbound calls in queue." /> : null}</div></Card></section></div>;
}

function PageIntro({ label, title, detail }: { label: string; title: string; detail: string }) {
  return <section className="flex flex-col gap-3 border-b border-[var(--border)] pb-5"><Kicker>{label}</Kicker><div className="flex flex-col justify-between gap-3 md:flex-row md:items-end"><div><h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">{title}</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--text-secondary)]">{detail}</p></div><Badge tone="blue">Preview-only</Badge></div></section>;
}

function Info({ label, value }: { label: string; value: string }) {
  return <div className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-3"><p className="text-[9px] font-black uppercase tracking-[0.13em] text-[var(--text-muted)]">{label}</p><p className="mt-2 truncate text-xs font-semibold text-[var(--text-primary)]">{value}</p></div>;
}

function Empty({ label }: { label: string }) {
  return <div className="p-6 text-center text-xs text-[var(--text-muted)]">{label}</div>;
}

function PreviewUnavailable({ liveMode = false }: { liveMode?: boolean }) {
  return <div className="mx-auto max-w-xl py-16 text-center"><Kicker>{liveMode ? 'Command access required' : 'Secure Preview access required'}</Kicker><h1 className="mt-3 text-2xl font-semibold text-[var(--text-primary)]">No CRM records are loaded here.</h1><p className="mt-3 text-sm leading-6 text-[var(--text-secondary)]">This route will not fall back to browser fixtures, Sheets, SQLite, GitHub, Twilio, or production data. Bind the isolated Preview Supabase project and provision this account before using live Command records.</p></div>;
}

export default function CommandWorkspace({ view, displayName, role, demoEnabled, isOwner, blandWebhookConfigured, blandDialingConfigured, buildThePersonEnabled = false, liveMode = false, twilioStatus }: WorkspaceProps) {
  const { workspace, setWorkspace, reset, mutate, hydrated, error } = useCommandWorkspace(demoEnabled);
  const props: CommandViewProps = { workspace, setWorkspace, demoEnabled, isOwner, displayName, liveData: !demoEnabled, liveMode, twilioStatus, mutate, blandWebhookConfigured, blandDialingConfigured };
  const content = useMemo(() => {
    if (!hydrated) return <div className="py-16 text-center text-sm text-[var(--text-secondary)]">Loading secure Command data…</div>;
    if (!demoEnabled && error) return <PreviewUnavailable liveMode={liveMode} />;
    switch (view) {
      case 'home': return <HomeView {...props} />;
      case 'leads': return <LeadsView {...props} />;
      case 'quoter': return <SmartQuoterView {...props} />;
      case 'log-a-sale': return <LogSaleView {...props} />;
      case 'messaging': return <MessagingView {...props} />;
      case 'dialer': return <DialerView {...props} />;
      case 'power-dialer': return <PowerDialerView {...props} />;
      case 'ai-power-dialer': return <AIPowerDialerView {...props} />;
      case 'inbound-calls': return <InboundCallsView {...props} />;
      case 'recruiting': return <RecruitingView {...props} />;
      case 'leaderboard': return <LeaderboardView {...props} />;
      case 'announcements': return <AnnouncementsView {...props} />;
      case 'resources': return <ResourcesView {...props} />;
      case 'financial-success': return <FinancialSuccessHub isOwner={isOwner} displayName={displayName} demoEnabled={demoEnabled} buildThePersonEnabled={buildThePersonEnabled} />;
      case 'agent-portal': return <AgentPortalView demoEnabled={demoEnabled} isOwner={isOwner} displayName={displayName} />;
      case 'ai-upline': return <AIUplineView {...props} />;
      case 'book-of-business': return <BookOfBusinessView {...props} />;
      case 'agency-control': return <AgencyControlView {...props} />;
      case 'agent-approvals': return <AgentApprovalsView {...props} />;
      case 'agents': return <AgentsView {...props} />;
      case 'lead-catalog': return <LeadCatalogView {...props} />;
      case 'call-queue': return <CallQueueView {...props} />;
      case 'system-health': return <SystemHealthView {...props} />;
      case 'settings': return <SettingsView {...props} />;
      case 'messaging-setup': return <MessagingSetupView {...props} />;
      default: return <PreviewUnavailable liveMode={liveMode} />;
    }
  // `props` intentionally expands a stable render surface for a local preview store.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoEnabled, view, workspace, displayName, isOwner, buildThePersonEnabled, hydrated, error, mutate]);
  return <CommandShell view={view} displayName={displayName} role={role} demoEnabled={demoEnabled} liveMode={liveMode} twilioStatus={twilioStatus} onResetDemo={reset}>{content}</CommandShell>;
}

function MessagingSetupView(props: CommandViewProps) {
  if (!props.demoEnabled) return <ProviderGatedView liveMode={props.liveMode} twilioConfigured={Boolean(props.twilioStatus?.configured)} label="Messaging Setup" title="Provider setup is owner-gated" detail="Sender identities, templates, and delivery controls are not stored in browser state. This Preview does not expose provider credentials or permit delivery." />;
  return <MessagingSetupPreviewView {...props} />;
}

function MessagingSetupPreviewView({ workspace, setWorkspace }: CommandViewProps) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const addTemplate = () => {
    if (!title.trim() || !body.trim()) return;
    setWorkspace((current) => ({ ...current, templates: [...current.templates, { id: `tmpl-${Date.now()}`, title: title.trim(), channel: 'SMS', body: body.trim(), status: 'Draft' }] }));
    setTitle(''); setBody('');
  };
  return <div className="space-y-5"><PageIntro label="Messaging Setup" title="Templates, consent, and a hard provider gate." detail="Preview templates can be organized here. They cannot be delivered to any phone or inbox." /><div className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]"><Card className="overflow-hidden"><div className="border-b border-[var(--border)] p-5"><Kicker>Template library</Kicker><h2 className="mt-2 text-lg font-semibold">Local preview templates</h2></div><div className="divide-y divide-[var(--border)]">{workspace.templates.map((template) => <div key={template.id} className="p-5"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold text-[var(--text-primary)]">{template.title}</p><Badge tone={template.status === 'Approved for preview' ? 'green' : 'slate'}>{template.status}</Badge><Badge tone="slate">{template.channel}</Badge></div><p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">{template.body}</p><p className="mt-2 text-[10px] text-[var(--text-muted)]">Delivery: disabled · consent check: not connected</p></div>)}</div></Card><div className="space-y-5"><Card className="p-5"><Kicker>New template</Kicker><p className="mt-2 text-sm font-semibold">Build for review, not broadcast.</p><input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Template name" className="mt-4 w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]" /><textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder="Preview message body" className="mt-2 min-h-[100px] w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]" /><ActionButton onClick={addTemplate} className="mt-3">Save local draft</ActionButton></Card><Card className="p-5"><Kicker tone="amber">Compliance gate</Kicker><ul className="mt-3 space-y-2 text-xs leading-5 text-[var(--text-secondary)]"><li>• Destination-specific consent and suppression record required.</li><li>• Approved sender identity and opt-out processing required.</li><li>• Provider delivery status must write to the durable timeline.</li></ul><div className="mt-4 rounded-md border border-amber-400/20 bg-amber-500/[0.06] p-3 text-[11px] text-amber-100">Send controls remain disabled until all of those are proven.</div></Card></div></div></div>;
}
