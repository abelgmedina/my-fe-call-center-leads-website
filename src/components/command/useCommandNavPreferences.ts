'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { defaultNavOrder, mergeNavOrder, navStorageKey, type CommandOffice } from '@/lib/command-nav-preferences';
import type { CommandView } from '@/lib/command-routes';

type Orders = Record<CommandOffice, CommandView[]>;
type Status = '' | 'Saving…' | 'Saved' | "Couldn't save — kept on this device";

function readLocal(userId: string, office: CommandOffice) {
  try { return mergeNavOrder(office, JSON.parse(window.localStorage.getItem(navStorageKey(userId, office)) || 'null')); } catch { return defaultNavOrder(office); }
}
function writeLocal(userId: string, office: CommandOffice, order: CommandView[]) {
  try { window.localStorage.setItem(navStorageKey(userId, office), JSON.stringify(order)); } catch { /* browser storage is only a fallback */ }
}

export function useCommandNavPreferences(demoEnabled: boolean) {
  const [orders, setOrders] = useState<Orders>(() => ({ front: defaultNavOrder('front'), back: defaultNavOrder('back') }));
  const [status, setStatus] = useState<Status>('');
  const userId = useRef(demoEnabled ? 'demo' : 'anonymous');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => {
    const fallbackId = demoEnabled ? 'demo' : 'anonymous';
    userId.current = fallbackId;
    queueMicrotask(() => setOrders({ front: readLocal(fallbackId, 'front'), back: readLocal(fallbackId, 'back') }));
    if (demoEnabled) return;
    void fetch('/api/command/nav-preferences', { cache: 'no-store' }).then(async (response) => {
      const payload = await response.json().catch(() => null) as { ok?: boolean; userId?: string; preferences?: { frontOrder?: unknown; backOrder?: unknown } } | null;
      if (!response.ok || !payload?.ok || typeof payload.userId !== 'string') throw new Error('preferences unavailable');
      userId.current = payload.userId;
      setOrders({ front: mergeNavOrder('front', payload.preferences?.frontOrder), back: mergeNavOrder('back', payload.preferences?.backOrder) });
      setStatus('');
    }).catch(() => setStatus("Couldn't save — kept on this device"));
  }, [demoEnabled]);

  const save = useCallback((office: CommandOffice, order: CommandView[]) => {
    writeLocal(userId.current, office, order);
    if (demoEnabled) { setStatus('Saved'); return; }
    if (timer.current) clearTimeout(timer.current);
    setStatus('Saving…');
    timer.current = setTimeout(() => {
      void fetch('/api/command/nav-preferences', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ office, order }) })
        .then((response) => { if (!response.ok) throw new Error('save failed'); setStatus('Saved'); })
        .catch(() => setStatus("Couldn't save — kept on this device"));
    }, 400);
  }, [demoEnabled]);

  const setOrder = useCallback((office: CommandOffice, order: CommandView[]) => {
    const merged = mergeNavOrder(office, order);
    setOrders((current) => ({ ...current, [office]: merged }));
    save(office, merged);
  }, [save]);

  return { orders, setOrder, status };
}
