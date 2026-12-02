import { BACK_NAV, COMMAND_VIEWS, FRONT_NAV, type CommandNavItem, type CommandView } from '@/lib/command-routes';

export type CommandOffice = 'front' | 'back';
export type CommandNavPreferences = { frontOrder: CommandView[]; backOrder: CommandView[] };

const ORDER_ID = /^[a-z0-9-]{1,40}$/;

export function defaultNav(office: CommandOffice): CommandNavItem[] {
  return office === 'front' ? FRONT_NAV : BACK_NAV;
}

export function defaultNavOrder(office: CommandOffice): CommandView[] {
  return defaultNav(office).map((item) => item.view);
}

/** Preserve a user's valid choices while safely absorbing navigation changes. */
export function mergeNavOrder(office: CommandOffice, saved: unknown): CommandView[] {
  const defaults = defaultNavOrder(office);
  if (!Array.isArray(saved)) return defaults;
  const allowed = new Set<CommandView>(defaults);
  const seen = new Set<CommandView>();
  const retained: CommandView[] = [];
  for (const value of saved) {
    if (typeof value !== 'string' || !allowed.has(value as CommandView)) continue;
    const view = value as CommandView;
    if (!seen.has(view)) { seen.add(view); retained.push(view); }
  }
  return [...retained, ...defaults.filter((view) => !seen.has(view))];
}

/** Strict API validation: clients must save a complete order for the selected office. */
export function validateNavOrder(office: CommandOffice, value: unknown): CommandView[] | null {
  if (!Array.isArray(value) || value.length > 50) return null;
  const defaults = defaultNavOrder(office);
  if (value.length !== defaults.length) return null;
  const allowed = new Set<CommandView>(defaults);
  const seen = new Set<CommandView>();
  for (const item of value) {
    if (typeof item !== 'string' || !ORDER_ID.test(item) || !allowed.has(item as CommandView) || seen.has(item as CommandView)) return null;
    seen.add(item as CommandView);
  }
  return value as CommandView[];
}

export function navStorageKey(userId: string, office: CommandOffice) {
  return 'upline.nav.v1.' + userId + '.' + office;
}

export function moveNavItem(order: CommandView[], view: CommandView, targetIndex: number): CommandView[] {
  const from = order.indexOf(view);
  if (from < 0 || targetIndex < 0 || targetIndex >= order.length || from === targetIndex) return order;
  const next = [...order];
  next.splice(from, 1);
  next.splice(targetIndex, 0, view);
  return next;
}

export function isCommandView(value: unknown): value is CommandView {
  return typeof value === 'string' && (COMMAND_VIEWS as readonly string[]).includes(value);
}
