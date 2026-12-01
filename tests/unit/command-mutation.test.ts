import assert from 'node:assert/strict';
import test from 'node:test';
import { canTransitionRecruitStage, recruitCreation, recruitPipelineStage } from '../../src/lib/command-crm/recruit-input';

test('accepts a durable recruit creation with one contact method', () => {
  assert.deepEqual(recruitCreation({ name: 'Ada Recruit', email: 'ada@example.test', source: 'Referral' }), { name: 'Ada Recruit', email: 'ada@example.test', source: 'Referral' });
  assert.deepEqual(recruitCreation({ name: 'Sam Recruit', phone: '+14155550123', source: 'Event' }), { name: 'Sam Recruit', phone: '+14155550123', source: 'Event' });
});

test('rejects recruit creation without a contact method or with an invalid email', () => {
  assert.equal(recruitCreation({ name: 'Ada Recruit', source: 'Referral' }), null);
  assert.equal(recruitCreation({ name: 'Ada Recruit', email: 'not-an-email', source: 'Referral' }), null);
});

test('keeps closed recruit stages out of the new-candidate pipeline', () => {
  assert.equal(recruitPipelineStage('rejected'), 'Rejected');
  assert.equal(recruitPipelineStage('archived'), 'Archived');
  assert.equal(recruitPipelineStage('ready'), 'Activated');
});

test('allows only forward candidate stages and never treats readiness as account access', () => {
  assert.equal(canTransitionRecruitStage('new', 'interview'), true);
  assert.equal(canTransitionRecruitStage('interview', 'contracting'), true);
  assert.equal(canTransitionRecruitStage('contracting', 'ready'), true);
  assert.equal(canTransitionRecruitStage('ready', 'archived'), true);
  assert.equal(canTransitionRecruitStage('new', 'ready'), false);
  assert.equal(canTransitionRecruitStage('ready', 'contracting'), false);
  assert.equal(canTransitionRecruitStage('archived', 'interview'), false);
});
