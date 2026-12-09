import { containsSensitiveFinancialDetail, safeText } from '@/lib/financial-success';

export const GAME_PLAN_STATUSES = ['not_started', 'in_progress', 'done', 'skipped'] as const;
export type GamePlanStatus = (typeof GAME_PLAN_STATUSES)[number];

export type GamePlanChecklist = {
  id: string;
  label: string;
  isRequired: boolean;
  isActive: boolean;
  completed?: boolean;
};

export type GamePlanResource = {
  id: string;
  title: string;
  href: string;
  isPartner: boolean;
};

export type GamePlanStep = {
  id: string;
  trackId: string;
  title: string;
  detail: string;
  whyItMatters: string;
  sortOrder: number;
  isPlaceholder: boolean;
  isActive: boolean;
  linkTarget: string | null;
  status: GamePlanStatus;
  dueDate: string | null;
  agentNote: string | null;
  checklist: GamePlanChecklist[];
  resources: GamePlanResource[];
};

export type GamePlanTrack = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  sortOrder: number;
  isActive: boolean;
  steps: GamePlanStep[];
};

export type GamePlanPlan = {
  focusTrackId: string | null;
  weeklyCommitmentMinutes: 15 | 30 | 60 | null;
  shareProgressWithManager: boolean;
  shareNotesWithManager: boolean;
};

export type GamePlanNextAction = {
  trackId: string;
  trackTitle: string;
  stepId: string;
  stepTitle: string;
  dueDate: string | null;
} | null;

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function isUuid(value: unknown): value is string { return typeof value === 'string' && UUID_PATTERN.test(value); }
export function isGamePlanStatus(value: unknown): value is GamePlanStatus { return typeof value === 'string' && (GAME_PLAN_STATUSES as readonly string[]).includes(value); }
export function isRealDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
export function isSafeGamePlanText(value: unknown, max = 500) {
  return safeText(value, max) !== null && typeof value === 'string' && !value.includes('\u2013') && !value.includes('\u2014');
}
export function parseGamePlanNote(value: unknown) { return isSafeGamePlanText(value, 500) ? (value as string).trim() : null; }
export function textIsSafeForGamePlan(value: string | null | undefined) {
  return value == null || (!containsSensitiveFinancialDetail(value) && !value.includes('\u2013') && !value.includes('\u2014'));
}

export function stepChecklistFraction(step: GamePlanStep) {
  if (step.status === 'done') return 1;
  const required = step.checklist.filter((item) => item.isActive && item.isRequired);
  if (!required.length) return 0;
  return required.filter((item) => item.completed).length / required.length;
}
export function activeSteps(track: GamePlanTrack) { return track.steps.filter((step) => step.isActive && !step.isPlaceholder); }
export function trackProgress(track: GamePlanTrack) {
  const steps = activeSteps(track).filter((step) => step.status !== 'skipped');
  if (!steps.length) return { completed: 0, total: 0, percent: 0 };
  const completed = steps.filter((step) => step.status === 'done').length;
  return { completed, total: steps.length, percent: Math.round((100 * completed) / steps.length) };
}
export function overallProgress(tracks: GamePlanTrack[]) {
  const steps = tracks.filter((track) => track.isActive).flatMap(activeSteps).filter((step) => step.status !== 'skipped');
  if (!steps.length) return { completed: 0, total: 0, percent: 0 };
  const completed = steps.filter((step) => step.status === 'done').length;
  return { completed, total: steps.length, percent: Math.round((100 * completed) / steps.length) };
}
export function pacificToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
export function isOverdue(step: Pick<GamePlanStep, 'dueDate' | 'status'>, now = new Date()) {
  return Boolean(step.dueDate && step.dueDate < pacificToday(now) && step.status !== 'done' && step.status !== 'skipped');
}
export function nextAction(tracks: GamePlanTrack[], focusTrackId: string | null): GamePlanNextAction {
  const orderedTracks = tracks.filter((track) => track.isActive).slice().sort((a, b) => {
    const focusA = a.id === focusTrackId ? -1 : 0;
    const focusB = b.id === focusTrackId ? -1 : 0;
    return focusA - focusB || a.sortOrder - b.sortOrder;
  });
  const candidates = orderedTracks.flatMap((track, trackIndex) => activeSteps(track)
    .filter((step) => step.status !== 'done' && step.status !== 'skipped')
    .map((step) => ({ track, step, trackIndex })));
  candidates.sort((a, b) => a.trackIndex - b.trackIndex || (a.step.dueDate || '9999-12-31').localeCompare(b.step.dueDate || '9999-12-31') || a.step.sortOrder - b.step.sortOrder);
  const item = candidates[0];
  return item ? { trackId: item.track.id, trackTitle: item.track.title, stepId: item.step.id, stepTitle: item.step.title, dueDate: item.step.dueDate } : null;
}
