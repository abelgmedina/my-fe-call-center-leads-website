import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeRateReference, encodeRateReference, rateReferenceInput, rateReferenceTitle } from '../../src/lib/command-crm/rate-reference';

test('stores an approved rate source reference without a rate or premium', () => {
  const reference = rateReferenceInput({
    product: 'Final Expense', carrier: 'Example Carrier', source: 'Approved carrier illustration', effectiveDate: '2026-12-01',
    monthlyPremium: 42.50, rate: 0.0042,
  });
  assert.deepEqual(reference, { product: 'Final Expense', carrier: 'Example Carrier', source: 'Approved carrier illustration', effectiveDate: '2026-12-01', notes: '' });
  assert.deepEqual(decodeRateReference(encodeRateReference(reference!)), reference);
  assert.equal(rateReferenceTitle(reference!), 'Final Expense · Example Carrier');
});

test('rejects incomplete or malformed rate source references', () => {
  assert.equal(rateReferenceInput({ product: 'Final Expense', source: 'Approved source', effectiveDate: '12/01/2026' }), null);
  assert.equal(rateReferenceInput({ product: 'Final Expense', effectiveDate: '2026-12-01' }), null);
  assert.equal(decodeRateReference('not a rate reference'), null);
});
