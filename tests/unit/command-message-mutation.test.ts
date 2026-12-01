import assert from 'node:assert/strict';
import test from 'node:test';
import { messageDraftInput, messagePermissionInput } from '../../src/lib/command-crm/message-input';

const leadId = '11111111-1111-4111-8111-111111111111';

test('accepts bounded draft-only messaging mutations', () => {
  assert.deepEqual(messageDraftInput({ leadId, channel: 'sms', purpose: 'marketing', body: 'Please call when convenient.' }), { type: 'message.draft', leadId, channel: 'sms', purpose: 'marketing', body: 'Please call when convenient.' });
  assert.deepEqual(messageDraftInput({ leadId, channel: 'email', purpose: 'transactional', subject: 'Appointment', body: 'Your review is scheduled.' }), { type: 'message.draft', leadId, channel: 'email', purpose: 'transactional', subject: 'Appointment', body: 'Your review is scheduled.' });
  assert.deepEqual(messagePermissionInput({ leadId, channel: 'sms', purpose: 'marketing', status: 'do_not_contact', source: 'Inbound STOP reply' }), { type: 'message.permission', leadId, channel: 'sms', purpose: 'marketing', status: 'do_not_contact', source: 'Inbound STOP reply' });
});

test('rejects malformed drafts and consent writes', () => {
  assert.equal(messageDraftInput({ leadId, channel: 'sms', purpose: 'marketing', body: '' }), null);
  assert.equal(messageDraftInput({ leadId, channel: 'fax', purpose: 'marketing', body: 'Nope' }), null);
  assert.equal(messagePermissionInput({ leadId, channel: 'sms', purpose: 'marketing', status: 'invalid', source: 'Manual' }), null);
});
