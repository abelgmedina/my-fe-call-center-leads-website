const QUOTE_PREPARATION_FIELDS = ['product', 'age', 'state', 'faceAmount', 'budget', 'carrier', 'tier'] as const;

/**
 * Command never calculates, stores, or echoes a premium as a quote. A policy
 * premium is a separately verified manual ledger entry; this preparation record
 * can contain only lead facts and licensed-agent workflow notes.
 */
export function manualQuotePreparation(input: Record<string, unknown>) {
  const intake: Record<string, string | number | null> = {};
  for (const field of QUOTE_PREPARATION_FIELDS) {
    const value = input[field];
    if (typeof value === 'string' || typeof value === 'number') intake[field] = value;
  }
  return { ...intake, rateSource: 'manual-only', monthlyPremium: null };
}
