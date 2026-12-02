'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';
import { ThemeToggle } from '@/components/theme';
import { BACK_NAV, FRONT_NAV, type CommandView, VIEW_TITLES } from '@/lib/command-routes';

const subscribeNever = () => () => {};
function localGreeting() {
  const hour = new Date().getHours();
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

type Office = 'front' | 'back';

function BellIcon() {
  return <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>;
}

function BrandLogo({ compact = false }: { compact?: boolean }) {
  return <Image src="/brand/uai-logo.png" alt="Upline Agent AI" width={compact ? 32 : 36} height={compact ? 32 : 36} className="shrink-0 rounded-[11px] border border-blue-500/25 bg-[var(--surface-solid)] object-cover p-0.5 shadow-[0_0_24px_var(--glow)]" priority />;
}

function OfficeToggle({ office, setOffice }: { office: Office; setOffice: (office: Office) => void }) {
  return <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-1" role="tablist" aria-label="Command office">
    {(['front', 'back'] as Office[]).map((item) => <button key={item} type="button" role="tab" aria-selected={office === item} onClick={() => setOffice(item)} className={'w-1/2 rounded-md px-2 py-2 text-[10px] font-black uppercase tracking-[0.16em] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ' + (office === item ? 'bg-gradient-to-r from-blue-600 to-blue-500 text-white shadow-[0_8px_30px_rgba(59,130,246,.25)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]')}>{item}</button>)}
  </div>;
}

export function CommandShell({ children, view, displayName, role, demoEnabled, onResetDemo }: { children: React.ReactNode; view: CommandView; displayName: string; role: string; demoEnabled: boolean; onResetDemo: () => void; }) {
  const startsInBack = BACK_NAV.some((item) => item.view === view);
  const [office, setOffice] = useState<Office>(startsInBack ? 'back' : 'front');
  const [showNotices, setShowNotices] = useState(false);
  const nav = office === 'front' ? FRONT_NAV : BACK_NAV;
  const firstName = displayName.trim().split(/\s+/)[0] || 'Agent';
  // Server render/hydration use a neutral greeting so markup matches; the client then shows the local time-of-day greeting.
  const greeting = useSyncExternalStore(subscribeNever, localGreeting, () => 'Welcome');

  return <main className="min-h-screen bg-[var(--background)] text-[var(--text-primary)] selection:bg-blue-500/30">
    <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(900px_circle_at_20%_20%,rgba(37,99,235,.18),transparent_55%),radial-gradient(700px_circle_at_80%_70%,rgba(59,130,246,.08),transparent_55%)]" />
    <div className="relative flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-[254px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--sidebar)] px-3 py-4 backdrop-blur-xl lg:flex">
        <Link href="/dashboard" className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-blue-500/[.06]">
          <BrandLogo />
          <span className="min-w-0"><span className="block text-[10px] font-black uppercase tracking-[.19em] text-blue-300/90">Upline Agent AI</span><span className="mt-0.5 block text-sm font-semibold tracking-tight text-[var(--text-primary)]">Command Center</span></span>
        </Link>
        <div className="mt-7"><OfficeToggle office={office} setOffice={setOffice} /></div>
        <nav className="mt-5 space-y-1" aria-label={office + ' office navigation'}>
          <p className="px-3 pb-2 text-[9px] font-black uppercase tracking-[.2em] text-blue-300/90">{office} office</p>
          {nav.map((item) => { const active = item.view === view; return <Link key={item.view} href={item.href} className={'group flex items-center gap-3 rounded-md px-3 py-2.5 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ' + (active ? 'bg-blue-500/[.12] text-[var(--text-primary)] ring-1 ring-inset ring-blue-400/35' : 'text-[var(--text-secondary)] hover:bg-blue-500/[.06] hover:text-[var(--text-primary)]')}><span className={'grid h-5 w-5 place-items-center text-sm ' + (active ? 'text-[var(--accent-cyan)]' : 'text-[var(--text-muted)] group-hover:text-blue-400')}>{item.icon}</span><span className="truncate font-medium">{item.label}</span>{active ? <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[var(--accent-cyan)] shadow-[0_0_10px_var(--accent-cyan)]" /> : null}</Link>; })}
        </nav>
        <div className="mt-auto rounded-lg border border-[var(--border)] bg-[var(--surface-1)] p-3">
          <div className="flex items-center justify-between gap-2"><p className="text-[9px] font-black uppercase tracking-[.16em] text-[var(--text-muted)]">Signed in</p><ThemeToggle className="!px-2 !py-1.5" /></div>
          <p className="mt-2 truncate text-sm font-semibold text-[var(--text-primary)]">{displayName}</p><p className="mt-1 truncate text-xs text-[var(--text-muted)]">{role}</p>
          {demoEnabled ? <button type="button" onClick={onResetDemo} className="mt-3 w-full rounded-md border border-[var(--border)] px-2 py-1.5 text-[10px] font-bold uppercase tracking-[.12em] text-[var(--text-secondary)] transition hover:border-blue-400/40 hover:bg-blue-500/[.08] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]">Reset demo</button> : null}
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--topbar)] px-4 py-3 backdrop-blur-xl sm:px-6 lg:px-8"><div className="mx-auto flex max-w-[1680px] items-center gap-3">
          <Link href="/dashboard" className="flex items-center gap-2 lg:hidden"><BrandLogo compact /><span className="text-[10px] font-black uppercase tracking-[.16em] text-blue-300">Command</span></Link>
          <div className="hidden min-w-0 lg:block"><p className="text-[9px] font-black uppercase tracking-[.2em] text-blue-300">{VIEW_TITLES[view]}</p><p className="mt-0.5 text-xs text-[var(--text-muted)]">{greeting}, {firstName} · {role}</p></div>
          <div className="ml-auto flex items-center gap-2"><details className="relative lg:hidden"><summary className="list-none rounded-md border border-[var(--border)] bg-[var(--surface-1)] px-2.5 py-2 text-[10px] font-black uppercase tracking-[.12em] text-[var(--text-secondary)] marker:content-none">Menu</summary><div className="absolute right-0 top-10 z-30 w-64 rounded-lg border border-[var(--border)] bg-[var(--surface-solid)] p-2 shadow-2xl"><OfficeToggle office={office} setOffice={setOffice} /><div className="mt-2"><ThemeToggle className="w-full justify-center" /></div><nav className="mt-2 max-h-[58vh] overflow-auto">{nav.map((item) => <Link key={item.view} href={item.href} className={'flex items-center gap-2 rounded-md px-3 py-2 text-xs ' + (item.view === view ? 'bg-blue-500/[.12] text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:bg-blue-500/[.06]')}><span>{item.icon}</span>{item.label}</Link>)}</nav></div></details>
            <span className={'hidden rounded-full border px-2.5 py-1 text-[9px] font-black uppercase tracking-[.13em] sm:inline-flex ' + (demoEnabled ? 'border-blue-400/25 bg-blue-500/[.10] text-[var(--primary)]' : 'border-emerald-400/25 bg-emerald-500/[.10] text-emerald-700 dark:text-emerald-100')}>{demoEnabled ? 'Preview workspace' : 'Secure Preview data'}</span>
            <div className="relative"><button type="button" onClick={() => setShowNotices((shown) => !shown)} className="relative grid h-8 w-8 place-items-center rounded-md border border-[var(--border)] text-[var(--text-secondary)] transition hover:border-blue-400/40 hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]" aria-label="Open announcements"><BellIcon /><span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--accent-cyan)] shadow-[0_0_8px_var(--accent-cyan)]" /></button>{showNotices ? <div className="absolute right-0 mt-2 w-72 rounded-lg border border-[var(--border)] bg-[var(--surface-solid)] p-3 shadow-2xl"><p className="text-[10px] font-black uppercase tracking-[.16em] text-blue-500">{demoEnabled ? 'Preview notices' : 'Secure Preview notices'}</p><p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">{demoEnabled ? 'All CRM records are fictional. Messages, calls, carrier data, and policy values are not sent or connected to a provider.' : 'CRM changes use the durable Preview data store. Messages and calls remain provider-gated and cannot be sent or placed here.'}</p><Link href="/announcements" className="mt-3 inline-block text-xs font-semibold text-blue-600 hover:text-blue-500 dark:text-blue-300">Open announcements →</Link></div> : null}</div>
          </div>
        </div></header>
        <div className={'border-b px-4 py-2 sm:px-6 lg:px-8 ' + (demoEnabled ? 'border-blue-400/15 bg-blue-500/[.055]' : 'border-emerald-400/15 bg-emerald-500/[.055]')}><div className={'mx-auto flex max-w-[1680px] items-center gap-2 text-[10px] font-semibold tracking-wide ' + (demoEnabled ? 'text-[var(--primary)]' : 'text-emerald-700')}><span className={'inline-block h-1.5 w-1.5 rounded-full ' + (demoEnabled ? 'bg-[var(--accent-cyan)]' : 'bg-emerald-400')} /> {demoEnabled ? 'PREVIEW DEMO DATA · FICTIONAL · NO MESSAGES OR CALLS ARE SENT' : 'SECURE PREVIEW CRM DATA · PROVIDER MESSAGING AND DIALING REMAIN DISABLED'}</div></div>
        <div className="px-4 py-5 sm:px-6 lg:px-8 lg:py-7"><div className="mx-auto max-w-[1680px]">{children}</div></div>
      </div>
    </div>
  </main>;
}
