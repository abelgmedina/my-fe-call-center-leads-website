import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CommandIntakeValidationError,
  normalizeCommandLead,
  recordFromSheetRow,
} from '../../src/lib/command-crm/intake-normalize';

test('normalizes Meta field_data into the narrow Command intake contract', () => {
  const lead = normalizeCommandLead({
    leadgen_id: 'meta-lead-1001',
    field_data: [
      { name: 'full_name', values: ['Taylor Example'] },
      { name: 'phone_number', values: ['(415) 555-0123'] },
      { name: 'email', values: ['TAYLOR@example.test'] },
      { name: 'date_of_birth', values: ['03/04/1958'] },
      { name: 'beneficiary', values: ['Jordan Example'] },
      { name: 'coverage_amount', values: ['$20,000'] },
      { name: 'ad_set_name', values: ['Bay Area FE'] },
      { name: 'campaign_name', values: ['November final expense'] },
    ],
  }, 'meta');

  assert.equal(lead.externalEventId, 'meta-lead-1001');
  assert.equal(lead.phoneE164, '+14155550123');
  assert.equal(lead.email, 'taylor@example.test');
  assert.equal(lead.firstName, 'Taylor');
  assert.equal(lead.lastName, 'Example');
  assert.equal(lead.sourceAdSet, 'Bay Area FE');
  assert.equal(lead.sourceCampaign, 'November final expense');
  assert.deepEqual(lead.leadProfile, {
    date_of_birth: '1958-03-04',
    beneficiary_name: 'Jordan Example',
    requested_coverage: '$20,000',
    source_label: 'Meta lead form',
  });
});

test('requires a stable provider event id rather than accepting a generic row id', () => {
  assert.throws(
    () => normalizeCommandLead({ id: 'not-a-provider-event', name: 'Taylor Example', phone: '4155550123' }, 'meta'),
    (error: unknown) => error instanceof CommandIntakeValidationError && error.code === 'MISSING_EXTERNAL_EVENT_ID'
  );
});

test('rejects a phone value that contains text instead of silently stripping it', () => {
  assert.throws(
    () => normalizeCommandLead({ leadgen_id: 'meta-lead-1002', name: 'Taylor Example', phone: 'call 4155550123' }, 'meta'),
    (error: unknown) => error instanceof CommandIntakeValidationError && error.code === 'INVALID_PHONE'
  );
});

test('maps a header-keyed Sheets row with an explicit stable lead id', () => {
  const row = recordFromSheetRow(
    ['Lead ID', 'First Name', 'Last Name', 'Phone Number', 'Age', 'State', 'Coverage'],
    ['sheet-44', 'Morgan', 'Example', '1-512-555-0134', '67', 'tx', '25000']
  );
  const lead = normalizeCommandLead(row, 'sheets');

  assert.equal(lead.externalEventId, 'sheet-44');
  assert.equal(lead.phoneE164, '+15125550134');
  assert.deepEqual(lead.leadProfile, {
    state_or_region: 'TX',
    age: 67,
    requested_coverage: '25000',
    source_label: 'Hosted Sheets import',
  });
});
