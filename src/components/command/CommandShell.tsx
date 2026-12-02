'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRef, useState, useSyncExternalStore } from 'react';
import { ThemeToggle } from '@/components/theme';
import { defaultNav, defaultNavOrder, moveNavItem, type CommandOffice } from '@/lib/command-nav-preferences';
import { type CommandView, VIEW_TITLES } from '@/lib/command-routes';
import { useCommandNavPreferences } from './useCommandNavPreferences';
import { commandShellCopy, commandShellMode } from '@/lib/command-crm/shell-copy';
import type { CommandTwilioStatus } from '@/lib/command-crm/twilio-status';

const subscribeNever = () => () => {};
function localGreeting() { const hour = new Date().getHours(); return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'; }
type Office = CommandOffice;

function BellIcon() { return <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>; }
function BrandLogo({ compact = false }: { compact?: boolean }) { return <Image src="/brand/uai-logo.png" alt="Upline Agent AI" width={compact ? 32 : 36} height={compact ? 32 : 36} className="shrink-0 rounded-[11px] border border-blue-500/25 bg-[var(--surface-solid)] object-cover p-0.5 shadow-[0_0_24px_var(--glow)]" priority />; }
function OfficeToggle({ office, setOffice }: { office: Office; setOffice: (office: Office) => void }) { return <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-1" role="tablist" aria-label="Command office">{(['front', 'back'] as Office[]).map((item) => <button key={item} type="button" role="tab" aria-selected={office === item} onClick={() => setOffice(item)} className={'w-1/2 rounded-md px-2 py-2 text-[10px] font-black uppercase tracking-[0.16em] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ' + (office === item ? 'bg-gradient-to-r from-blue-600 to-blue-500 text-white shadow-[0_8px_30px_rgba(59,130,246,.25)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]')}>{item}</button>)}</div>; }

type NavListProps = { office: Office; view: CommandView; order: CommandView[]; setOrder: (office: Office, order: CommandView[]) => void; status: string; compact?: boolean };
function ReorderableNav({ office, view, order, setOrder, status, compact = false }: NavListProps) {
  const [editing, setEditing] = useState(false);
  const [dragging, setDragging] = useState<CommandView | null>(null);
  const focusRefs = useRef(new Map<CommandView, HTMLButtonElement>());
  const items = order.map((item) => defaultNav(office).find((candidate) => candidate.view === item)).filter((item): item is NonNullable<typeof item> => Boolean(item));
  const move = (item: CommandView, nextIndex: number) => {
    const next = moveNavItem(order, item, nextIndex);
    if (next === order) return;
    setOrder(office, next);
    requestAnimationFrame(() => focusRefs.current.get(item)?.focus());
  };
  const dropBefore = (item: CommandView, target: CommandView) => {
    const from = order.indexOf(item); let targetIndex = order.indexOf(target);
    if (from < 0 || targetIndex < 0 || from === targetIndex) return;
    if (from < targetIndex) targetIndex -= 1;
    move(item, targetIndex);
  };
  const handlePointerUp = (event: React.PointerEvent<HTMLButtonElement>, item: CommandView) => {
    if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-nav-view]')?.dataset.navView as CommandView | undefined;
    if (target) dropBefore(item, target);
    setDragging(null);
  };
  return <nav className={compact ? 'mt-2' : 'mt-5 space-y-1'} aria-label={office + ' office navigation'}>
    <div className="mb-2 flex items-center justify-between gap-2 px-1"><p className="text-[9px] font-black uppercase tracking-[.2em] text-blue-300/90">{office} office</p><div className="flex items-center gap-2"><button type="button" onClick={() => setEditing((current) => !current)} className="rounded border border-[var(--border)] px-2 py-1 text-[9px] font-bold uppercase tracking-[.1em] text-[var(--text-secondary)] hover:border-blue-400/40 hover:text-[var(--text-primary)]">{editing ? 'Done' : 'Reorder'}</button>{editing ? <button type="button" onClick={() => setOrder(office, defaultNavOrder(office))} className="text-[10px] font-semibold text-blue-300 hover:text-[var(--text-primary)]">Reset order</button> : null}</div></div>
    <p aria-live="polite" className="sr-only">{status}</p>
    <div className="space-y-1">{items.map((item, index) => {
      const active = item.view === view;
      const itemClass = 'group flex min-w-0 items-center gap-3 rounded-md px-3 py-2.5 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ' + (active ? 'bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] ring-1 ring-inset ring-[var(--nav-active-ring)] shadow-[inset_3px_0_0_var(--nav-active-bar)]' : 'text-[var(--nav-text)] hover:bg-[var(--nav-hover-bg)] hover:text-[var(--text-primary)]');
      if (!editing) return <Link key={item.view} href={item.href} className={itemClass}><span className={'grid h-5 w-5 place-items-center text-sm ' + (active ? 'text-[var(--accent-cyan)]' : 'text-[var(--text-muted)] group-hover:text-blue-400')}>{item.icon}</span><span className="truncate [font-weight:var(--nav-weight)]">{item.label}</span>{active ? <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[var(--accent-cyan)] shadow-[0_0_10px_var(--accent-cyan)]" /> : null}</Link>;
      return <div key={item.view} data-nav-view={item.view} draggable onDragStart={() => setDragging(item.view)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); if (dragging) dropBefore(dragging, item.view); setDragging(null); }} className={'flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-1 py-1 ' + (dragging === item.view ? 'opacity-50' : '')}>
        <button ref={(node) => { if (node) focusRefs.current.set(item.view, node); else focusRefs.current.delete(item.view); }} type="button" aria-label={'Drag ' + item.label} onPointerDown={(event) => { if (event.pointerType !== 'mouse') event.currentTarget.setPointerCapture(event.pointerId); setDragging(item.view); }} onPointerUp={(event) => handlePointerUp(event, item.view)} className="cursor-grab touch-none rounded px-2 py-2 text-blue-300 active:cursor-grabbing" title="Drag to reorder">⠿</button>
        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--text-primary)]">{item.label}</span>
        <button type="button" aria-label={'Move ' + item.label + ' up'} disabled={index === 0} onClick={() => move(item.view, index - 1)} className="rounded px-1.5 py-1 text-xs text-[var(--text-secondary)] hover:bg-blue-500/10 disabled:opacity-30">↑</button>
        <button type="button" aria-label={'Move ' + item.label + ' down'} disabled={index === items.length - 1} onClick={() => move(item.view, index + 1)} className="rounded px-1.5 py-1 text-xs text-[var(--text-secondary)] hover:bg-blue-500/10 disabled:opacity-30">↓</button>
      </div>;
    })}</div>
  </nav>;
}

export function CommandShell({ children, view, displayName, role, demoEnabled, liveMode = false, twilioStatus, onResetDemo }: { children: React.ReactNode; view: CommandView; displayName: string; role: string; demoEnabled: boolean; liveMode?: boolean; twilioStatus?: CommandTwilioStatus; onResetDemo: () => void; }) {
  const copy = commandShellCopy(commandShellMode(demoEnabled, liveMode), view, twilioStatus);
  const startsInBack = defaultNav('back').some((item) => item.view === view);
  const [office, setOffice] = useState<Office>(startsInBack ? 'back' : 'front');
  const [showNotices, setShowNotices] = useState(false);
  const { orders, setOrder, status } = useCommandNavPreferences(demoEnabled);
  const firstName = displayName.trim().split(/\s+/)[0] || 'Agent';
  const greeting = useSyncExternalStore(subscribeNever, localGreeting, () => 'Welcome');
  const navProps = { office, view, order: orders[office], setOrder, status };

  return (
    <main data-command-shell="" className="min-h-screen bg-[var(--background)] text-[var(--text-primary)] selection:bg-blue-500/30">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(900px_circle_at_20%_20%,rgba(37,99,235,.18),transparent_55%),radial-gradient(700px_circle_at_80%_70%,rgba(59,130,246,.08),transparent_55%)]" />
      <div className="relative flex min-h-screen">
        <aside className="sticky top-0 hidden h-screen w-[254px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--sidebar)] px-3 py-4 backdrop-blur-xl lg:flex">
          <Link href="/dashboard" className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-blue-500/[.06]"><BrandLogo /><span><span className="block text-[10px] font-black uppercase tracking-[.19em] text-blue-300/90">Upline Agent AI</span><span className="mt-0.5 block text-sm font-semibold text-[var(--text-primary)]">Command Center</span></span></Link>
          <div className="mt-7"><OfficeToggle office={office} setOffice={setOffice} /></div>
          <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-4"><ReorderableNav {...navProps} /></div>
          <div className="mt-3 shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] p-3"><div className="flex items-center justify-between"><p className="text-[9px] font-black uppercase tracking-[.16em] text-[var(--text-muted)]">Signed in</p><ThemeToggle className="!px-2 !py-1.5" /></div><p className="mt-2 truncate text-sm font-semibold">{displayName}</p><p className="mt-1 truncate text-xs text-[var(--text-muted)]">{role}</p>{demoEnabled ? <button type="button" onClick={onResetDemo} className="mt-3 w-full rounded-md border border-[var(--border)] px-2 py-1.5 text-[10px] font-bold uppercase text-[var(--text-secondary)]">Reset demo</button> : null}</div>
        </aside>
        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--topbar)] px-4 py-3 backdrop-blur-xl sm:px-6 lg:px-8"><div className="mx-auto flex max-w-[1680px] items-center gap-3"><Link href="/dashboard" className="flex items-center gap-2 lg:hidden"><BrandLogo compact /><span className="text-[10px] font-black uppercase tracking-[.16em] text-blue-300">Command</span></Link><div className="hidden lg:block"><p className="text-[9px] font-black uppercase tracking-[.2em] text-blue-300">{VIEW_TITLES[view]}</p><p className="mt-0.5 text-xs text-[var(--text-muted)]">{greeting}, {firstName} · {role}</p></div><div className="ml-auto flex items-center gap-2"><details className="relative lg:hidden"><summary className="list-none rounded-md border border-[var(--border)] bg-[var(--surface-1)] px-2.5 py-2 text-[10px] font-black uppercase tracking-[.12em] text-[var(--text-secondary)]">Menu</summary><div className="absolute right-0 top-10 z-30 w-72 rounded-lg border border-[var(--border)] bg-[var(--surface-solid)] p-2 shadow-2xl"><OfficeToggle office={office} setOffice={setOffice} /><ReorderableNav {...navProps} compact /></div></details><span className="hidden rounded-full border border-blue-400/25 bg-blue-500/[.10] px-2.5 py-1 text-[9px] font-black uppercase tracking-[.13em] text-[var(--primary)] sm:inline-flex">{copy.badge}</span><button type="button" onClick={() => setShowNotices((shown) => !shown)} className="grid h-8 w-8 place-items-center rounded-md border border-[var(--border)] text-[var(--text-secondary)]" aria-label="Open announcements"><BellIcon /></button></div></div></header>
          {showNotices ? <div className="mx-4 mt-3 max-w-sm rounded-lg border border-[var(--border)] bg-[var(--surface-solid)] p-3 text-xs text-[var(--text-secondary)] sm:mx-6 lg:mx-8">{copy.notice} <Link href="/announcements" className="font-semibold text-blue-300">Open announcements →</Link></div> : null}
          <div className={'border-b px-4 py-2 sm:px-6 lg:px-8 ' + (demoEnabled ? 'border-blue-400/15 bg-blue-500/[.055]' : 'border-emerald-400/15 bg-emerald-500/[.055]')}><div className={'mx-auto flex max-w-[1680px] items-center gap-2 text-[10px] font-semibold tracking-wide ' + (demoEnabled ? 'text-[var(--primary)]' : 'text-emerald-700')}><span className={'inline-block h-1.5 w-1.5 rounded-full ' + (demoEnabled ? 'bg-[var(--accent-cyan)]' : 'bg-emerald-400')} /> {copy.banner}{copy.practiceNote ? <span data-practice-note="" className="ml-2 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[9px] font-black tracking-[.12em] text-amber-700">{copy.practiceNote}</span> : null}{copy.twilioNote ? <span data-twilio-status="" className="ml-2 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[9px] font-black tracking-[.12em] text-emerald-700">{copy.twilioNote}</span> : null}</div></div>
          <div className="px-4 py-5 sm:px-6 lg:px-8 lg:py-7"><div className="mx-auto max-w-[1680px]">{children}</div></div>
        </div>
      </div>
    </main>
  );
}
