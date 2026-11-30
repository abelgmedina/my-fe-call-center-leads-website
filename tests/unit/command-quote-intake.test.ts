import assert from 'node:assert/strict';
import test from 'node:test';
import { manualQuotePreparation } from '../../src/lib/command-crm/quote-intake';

test('quote preparation preserves only lead facts and never persists a calculated premium', () => {
  const intake = manualQuotePreparation({
    product: 'Final Expense',
    age: 67,
    state: 'CA',
    faceAmount: 12_000,
    budget: 85,
    carrier: 'Carrier selected manually',
    tier: 'Manual review',
    manualPremium: 47.25,
    monthlyPremium: 47.25,
    extra: 'must not persist',
  });

  assert.deepEqual(intake, {
    product: 'Final Expense',
    age: 67,
    state: 'CA',
    faceAmount: 12_000,
    budget: 85,
    carrier: 'Carrier selected manually',
    tier: 'Manual review',
    rateSource: 'manual-only',
    monthlyPremium: null,
  });
});
