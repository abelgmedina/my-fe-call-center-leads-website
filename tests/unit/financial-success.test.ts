import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRoadmap, containsSensitiveFinancialDetail, parseAdminMessage, parseAssessment, parseContent, parseProgress } from '../../src/lib/financial-success';

test('assessment parser allows only bounded, non-sensitive readiness choices', () => {
  assert.deepEqual(parseAssessment({ readiness: 'starting', weeklyMinutes: 15, focus: ['Spending plan'], hasBusiness: false }), { readiness: 'starting', weeklyMinutes: 15, focus: ['Spending plan'], hasBusiness: false });
  assert.equal(parseAssessment({ readiness: 'starting', weeklyMinutes: 20, focus: [], hasBusiness: false }), null);
  assert.equal(parseAssessment({ readiness: 'starting', weeklyMinutes: 15, focus: ['Not a category'], hasBusiness: false }), null);
});

test('roadmap is educational, bounded, and editable completion state begins false', () => {
  const roadmap = buildRoadmap({ readiness: 'building', weeklyMinutes: 30, focus: ['Identity protection'], hasBusiness: true });
  assert.ok(roadmap.length >= 4 && roadmap.length <= 6);
  assert.ok(roadmap.every((item) => item.done === false && item.detail.length > 0));
  assert.ok(roadmap.some((item) => item.category === 'Identity protection'));
});

test('privacy boundaries reject common sensitive financial details and unsafe notes', () => {
  assert.equal(containsSensitiveFinancialDetail('123-45-6789'), true);
  assert.equal(containsSensitiveFinancialDetail('routing number 021000021'), true);
  assert.equal(containsSensitiveFinancialDetail('Review my spending habit'), false);
  assert.equal(parseProgress({ milestoneId: 'step-1', done: true, note: 'My exact balance is $100' }), null);
  assert.deepEqual(parseProgress({ milestoneId: 'step-2', done: true, note: 'Read the CFPB guide' }), { milestoneId: 'step-2', done: true, note: 'Read the CFPB guide' });
});

test('content parser accepts only bounded official-style https learning records', () => {
  assert.deepEqual(parseContent({ title: 'CFPB guide', summary: 'Learn consumer basics.', category: 'Credit education', href: 'https://www.consumerfinance.gov/consumer-tools/' }), { title: 'CFPB guide', summary: 'Learn consumer basics.', category: 'Credit education', href: 'https://www.consumerfinance.gov/consumer-tools/' });
  assert.equal(parseContent({ title: 'Bad', summary: 'No.', category: 'Credit education', href: 'http://example.com' }), null);
  assert.deepEqual(parseAdminMessage({ kind: 'announcement', title: 'Office hours', body: 'Join the educational session.', published: true }), { kind: 'announcement', title: 'Office hours', body: 'Join the educational session.', published: true });
});
