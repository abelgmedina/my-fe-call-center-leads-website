export type RecruitCreationInput = { name: string; email?: string; phone?: string; source: string };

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
