export type RecruitCreationInput = { name: string; email?: string; phone?: string; source: string };
export type RecruitPipelineStage = 'New' | 'Interview' | 'Contracting' | 'Activated' | 'Rejected' | 'Archived';
export type RecruitStorageStage = 'new' | 'contacted' | 'interview' | 'invited' | 'profile_incomplete' | 'contracting' | 'ready' | 'rejected' | 'archived';

function text(value: unknown, max: number, min = 0) {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim();
  return cleaned.length >= min && cleaned.length <= max ? cleaned : null;
}

/** Validates the narrow, pre-account recruiting intake contract. */
export function recruitCreation(value: Record<string, unknown>): RecruitCreationInput | null {
  const name = text(value.name, 160, 1);
  const email = value.email === undefined || value.email === null || value.email === '' ? undefined : text(value.email, 320, 3);
  const phone = value.phone === undefined || value.phone === null || value.phone === '' ? undefined : text(value.phone, 40, 7);
  const source = text(value.source, 120, 1);
  if (!name || email === null || phone === null || !source || (!email && !phone)) return null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return { name, ...(email ? { email } : {}), ...(phone ? { phone } : {}), source };
}

/** Maps only the known database values; closed candidates never reappear as new. */
export function recruitPipelineStage(value: unknown): RecruitPipelineStage {
  if (value === 'interview') return 'Interview';
  if (value === 'contracting') return 'Contracting';
  if (value === 'ready') return 'Activated';
  if (value === 'rejected') return 'Rejected';
  if (value === 'archived') return 'Archived';
  return 'New';
}

/** Candidate movement is deliberately narrower than account provisioning. */
export function canTransitionRecruitStage(from: unknown, to: unknown) {
  const allowed: Record<RecruitStorageStage, RecruitStorageStage[]> = {
    new: ['interview', 'rejected', 'archived'],
    contacted: ['interview', 'rejected', 'archived'],
    invited: ['interview', 'rejected', 'archived'],
    profile_incomplete: ['interview', 'rejected', 'archived'],
    interview: ['contracting', 'rejected', 'archived'],
    contracting: ['ready', 'rejected', 'archived'],
    ready: ['archived'],
    rejected: ['archived'],
    archived: [],
  };
  return typeof from === 'string' && typeof to === 'string' && from in allowed && allowed[from as RecruitStorageStage].includes(to as RecruitStorageStage);
}
