'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';

export type Theme = 'light' | 'dark';
export const DEFAULT_THEME: Theme = 'dark';
export const THEME_STORAGE_KEY = 'theme';
const LOGGED_OUT_ENTRY_PATHS = new Set(['/', '/agent/login', '/agent/signup', '/agent/reset']);

export function isLoggedOutEntryPath(pathname: string) {
  return LOGGED_OUT_ENTRY_PATHS.has(pathname);
}

export function resolveTheme(stored: string | null | undefined, prefersDark = false): Theme {
  if (stored === 'light' || stored === 'dark') return stored;
  return prefersDark ? 'dark' : 'light';
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}

function browserTheme(): Theme {
  const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
  return resolveTheme(stored, window.matchMedia('(prefers-color-scheme: dark)').matches);
}

const themeListeners = new Set<() => void>();

function subscribeTheme(onChange: () => void) {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const onSystemChange = () => {
    // Follow the OS only while the user has not picked a theme explicitly.
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored !== 'light' && stored !== 'dark') applyTheme(browserTheme());
    onChange();
  };
  themeListeners.add(onChange);
  media.addEventListener('change', onSystemChange);
  window.addEventListener('storage', onChange);
  return () => {
    themeListeners.delete(onChange);
    media.removeEventListener('change', onSystemChange);
    window.removeEventListener('storage', onChange);
  };
}

/**
 * Server render and hydration use DEFAULT_THEME (so markup always matches);
 * React then switches to the browser value. ThemeInitScript has already set
 * data-theme before hydration, so the page itself never flashes.
 */
export function useTheme() {
  const theme = useSyncExternalStore(subscribeTheme, browserTheme, () => DEFAULT_THEME);

  function toggle() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
    applyTheme(next);
    themeListeners.forEach((listener) => listener());
  }

  return { theme, toggle };
}

function SunIcon() {
  return <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="4" /><path strokeLinecap="round" d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></svg>;
}

function MoonIcon() {
  return <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M20.4 15.7A8.5 8.5 0 0 1 8.3 3.6 8.5 8.5 0 1 0 20.4 15.7Z" /></svg>;
}

export function ThemeToggle({ className }: { className?: string }) {
  const { theme, toggle } = useTheme();
  const isDark = theme === 'dark';
  return <button suppressHydrationWarning type="button" onClick={toggle} className={(className || '') + ' inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--surface-1)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:border-[var(--border-accent)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]'} aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'} aria-pressed={isDark}>
    {isDark ? <SunIcon /> : <MoonIcon />}<span>{isDark ? 'Light' : 'Dark'}</span>
  </button>;
}

/**
 * Logged-out entry pages are deliberately dark, independent of browser or
 * saved preference. When client navigation enters the authenticated app,
 * restore the visitor's normal saved or system-selected theme.
 */
export function ThemeRouteSync() {
  const pathname = usePathname();

  useEffect(() => {
    applyTheme(isLoggedOutEntryPath(pathname) ? 'dark' : browserTheme());
  }, [pathname]);

  return null;
}

export function ThemeInitScript() {
  const code = "(() => { try { const entryPaths = new Set(['/', '/agent/login', '/agent/signup', '/agent/reset']); const isLoggedOutEntry = entryPaths.has(window.location.pathname); const stored = localStorage.getItem('theme'); const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches; const t = isLoggedOutEntry ? 'dark' : ((stored === 'light' || stored === 'dark') ? stored : (prefersDark ? 'dark' : 'light')); document.documentElement.dataset.theme = t; } catch (e) {} })();";
  return <script dangerouslySetInnerHTML={{ __html: code }} />;
}
