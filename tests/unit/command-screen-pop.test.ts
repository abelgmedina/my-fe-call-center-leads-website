import assert from 'node:assert/strict';
import test from 'node:test';
import { screenPopPhone, screenPopQuery, screenPopSearch } from '../../src/lib/command-crm/dialer/screen-pop';
import { buildLeadCard } from '../../src/lib/command-crm/dialer/session';

const ENTRY = '11111111-1111-4111-8111-111111111111';
const CONTACT = '22222222-2222-4222-8222-222222222222';

test('answered calls match by entry ID, then contact ID, then the remote number', () => {
  assert.deepEqual(screenPopQuery({ entryId: ENTRY, contactId: CONTACT, To: '+15550100101' }, 'outbound'), { entryId: ENTRY });
  assert.deepEqual(screenPopQuery({ contactId: CONTACT, To: '+15550100101' }, 'outbound'), { contactId: CONTACT });
  assert.deepEqual(screenPopQuery({ To: '(555) 010-0101', From: 'client:agent_1' }, 'outbound'), { phone: '+15550100101' });
  assert.deepEqual(screenPopQuery({ From: '+1 555 010 0102', To: '+19165550000' }, 'inbound'), { phone: '+15550100102' });
  assert.equal(screenPopQuery({ From: 'client:agent_1' }, 'inbound'), null);
  assert.deepEqual(screenPopQuery({ entryId: 'not-a-uuid', From: '5550100103' }, 'inbound'), { phone: '+15550100103' });
});

test('phone normalization accepts Twilio formats and rejects identities', () => {
  assert.equal(screenPopPhone('+15550100101'), '+15550100101');
  assert.equal(screenPopPhone('tel:+15550100101'), '+15550100101');
  assert.equal(screenPopPhone('sip:+15550100101@example.sip.twilio.com'), '+15550100101');
  assert.equal(screenPopPhone('15550100101'), '+15550100101');
  assert.equal(screenPopPhone('client:agent'), null);
  assert.equal(screenPopPhone('12345'), null);
  assert.equal(screenPopPhone(undefined), null);
  assert.equal(screenPopSearch({ phone: '+15550100101' }), '/api/command/dialer/screen-pop?phone=%2B15550100101');
  assert.equal(screenPopSearch({ entryId: ENTRY }), `/api/command/dialer/screen-pop?entryId=${ENTRY}`);
});

test('the screen-pop card carries the full lead record', () => {
  const card = buildLeadCard(
    { id: ENTRY, contact_id: CONTACT, attempts: 2, last_disposition: 'no_answer' },
    { first_name: 'Test', last_name: 'Lead One', phone: '+15550100101', email: 'test.one@example.test' },
    {
      city: 'Sacramento', state_or_region: 'CA', postal_code: '95814', age: 68, date_of_birth: '1958-03-14',
      beneficiary_name: 'Jamie Test', beneficiary_relationship: 'Spouse', requested_coverage: '$15,000', coverage_notes: 'Final expense',
      source_label: 'Facebook', source_tab: 'FB Instant Form', source_timestamp: '2026-12-03T17:42:00Z',
      form_answers: { 'do_you_currently_use_tobacco?': 'No', best_time_to_call: 'Mornings', empty: '' },
    },
    { source: 'Facebook Instant Form', timestamp: '2026-12-03T17:42:00Z', text: 'I agree to be contacted', url: null },
  );
  assert.equal(card.name, 'Test Lead One');
  assert.equal(card.firstName, 'Test');
  assert.equal(card.city, 'Sacramento');
  assert.equal(card.zip, '95814');
  assert.equal(card.age, 68);
  assert.equal(card.dob, '1958-03-14');
  assert.equal(card.beneficiary, 'Jamie Test');
  assert.equal(card.beneficiaryRelationship, 'Spouse');
  assert.equal(card.coverage, '$15,000');
  assert.equal(card.leadDate, '2026-12-03T17:42:00Z');
  assert.equal(card.sourceTab, 'FB Instant Form');
  assert.deepEqual(card.formAnswers, [
    { question: 'do you currently use tobacco?', answer: 'No' },
    { question: 'best time to call', answer: 'Mornings' },
  ]);
  assert.deepEqual(card.consent, { source: 'Facebook Instant Form', capturedAt: '2026-12-03T17:42:00Z', written: true });
  assert.equal(card.attempts, 2);
  assert.equal(card.lastDisposition, 'no_answer');
});

test('older leads without the new fields still render a card', () => {
  const card = buildLeadCard({ id: ENTRY, contact_id: CONTACT }, { first_name: '', last_name: '', phone: '+15550100109' }, {}, null);
  assert.equal(card.name, 'Unnamed lead');
  assert.equal(card.city, null);
  assert.deepEqual(card.formAnswers, []);
  assert.equal(card.consent, null);
});
