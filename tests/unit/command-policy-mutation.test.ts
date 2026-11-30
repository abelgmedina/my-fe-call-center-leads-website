import assert from 'node:assert/strict';
import test from 'node:test';
import { policyCorrection } from '../../src/lib/command-crm/policy-correction';

const policyId = '123e4567-e89b-12d3-a456-426614174000';

test('policy corrections accept only bounded manual ledger fields', () => {
  const mutation = policyCorrection({ policyId, status: 'Active', carrier: 'Acme Life', product: 'Final Expense', faceAmount: 10000, monthlyPremium: 58.25, annualPremium: 699, effectiveDate: '2026-12-01', writingNumber: 'SAFE-REF-42' });
  assert.deepEqual(mutation, { policyId, status: 'Active', carrier: 'Acme Life', product: 'Final Expense', faceAmount: 10000, monthlyPremium: 58.25, annualPremium: 699, effectiveDate: '2026-12-01', writingNumber: 'SAFE-REF-42' });
});

test('policy corrections reject invalid dates, strings as money, and unbounded text', () => {
  assert.equal(policyCorrection({ policyId, status: 'Active', effectiveDate: 'not-a-date' }), null);
  assert.equal(policyCorrection({ policyId, status: 'Active', monthlyPremium: 'free' }), null);
  assert.equal(policyCorrection({ policyId, status: 'Active', carrier: 'x'.repeat(161) }), null);
});
