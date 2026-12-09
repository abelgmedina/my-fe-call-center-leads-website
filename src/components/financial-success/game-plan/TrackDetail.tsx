'use client';
import { type GamePlanStatus, type GamePlanTrack } from '@/lib/financial-success/game-plan';
import { StepRow } from './StepRow';
export function TrackDetail({ track, onBack, onUpdateStep, onChecklist }: { track: GamePlanTrack; onBack: () => void; onUpdateStep: (id: string, input: { status?: GamePlanStatus; dueDate?: string | null; agentNote?: string | null }) => Promise<void>; onChecklist: (id: string, completed: boolean) => Promise<void> }) {
  return <section className="space-y-4"><button type="button" onClick={onBack} className="text-sm font-semibold text-[var(--primary)]">Back to game plan</button><div><h2 className="text-2xl font-bold text-[var(--text-primary)]">{track.title}</h2><p className="mt-1 text-sm text-[var(--text-secondary)]">{track.summary}</p></div><div className="space-y-3">{track.steps.filter((step) => step.isActive && !step.isPlaceholder).sort((a, b) => a.sortOrder - b.sortOrder).map((step) => <StepRow key={step.id} step={step} onUpdate={(input) => onUpdateStep(step.id, input)} onChecklist={onChecklist} />)}</div></section>;
}
