import assert from 'node:assert/strict';
import test from 'node:test';
import { FINANCIAL_SUCCESS_CATEGORIES, buildRoadmap, containsSensitiveFinancialDetail, parseAdminMessage, parseAssessment, parseContent, parseProgress, parseRoadmap } from '../../src/lib/financial-success';

const required = ['Credit Repair', 'Personal Credit Building', 'Business Formation', 'Business Banking', 'Business Credit Building', 'Funding Center', 'Auto Financing', 'Housing & Real Estate', 'Taxes & Accounting', 'Business Acumen', 'Financial Literacy', 'AI Financial Coach'];

test('the Financial Success Hub exposes exactly the twelve requested modules', () => {
  assert.deepEqual(FINANCIAL_SUCCESS_CATEGORIES, required);
});

test('assessment parser allows only bounded, non-sensitive module choices', () => {
  assert.deepEqual(parseAssessment({ readiness: 'starting', weeklyMinutes: 15, focus: ['Financial Literacy'], hasBusiness: false }), { readiness: 'starting', weeklyMinutes: 15, focus: ['Financial Literacy'], hasBusiness: false });
  assert.equal(parseAssessment({ readiness: 'starting', weeklyMinutes: 20, focus: [], hasBusiness: false }), null);
  assert.equal(parseAssessment({ readiness: 'starting', weeklyMinutes: 15, focus: ['Not a module'], hasBusiness: false }), null);
});

test('roadmap is educational, bounded, and begins editable', () => {
  const roadmap = buildRoadmap({ readiness: 'building', weeklyMinutes: 30, focus: ['AI Financial Coach'], hasBusiness: true });
  assert.ok(roadmap.length >= 4 && roadmap.length <= 6);
  assert.ok(roadmap.every((item) => item.done === false && item.detail.length > 0));
  assert.ok(roadmap.some((item) => item.category === 'AI Financial Coach'));
  assert.deepEqual(parseRoadmap(roadmap), roadmap);
});

test('privacy boundaries reject SSNs, account credentials, bank details, reports, and exact balances', () => {
  for (const value of ['123-45-6789', 'routing number 021000021', 'my bank account is 1234567890123', 'my password is secret', 'my full credit report', 'my exact balance is $100']) assert.equal(containsSensitiveFinancialDetail(value), true, value);
  assert.equal(containsSensitiveFinancialDetail('Review CFPB guidance this week'), false);
  assert.equal(parseProgress({ milestoneId: 'step-1', done: true, note: 'My exact balance is $100' }), null);
  assert.equal(parseRoadmap([{ id: 'step-1', title: 'My password is secret', category: 'Financial Literacy', detail: 'Learn it', done: false }]), null);
});

test('content and owner messages accept only bounded safe educational records', () => {
  assert.deepEqual(parseContent({ title: 'CFPB guide', summary: 'Learn consumer basics.', category: 'Personal Credit Building', href: 'https://www.consumerfinance.gov/consumer-tools/' }), { title: 'CFPB guide', summary: 'Learn consumer basics.', category: 'Personal Credit Building', href: 'https://www.consumerfinance.gov/consumer-tools/' });
  assert.equal(parseContent({ title: 'Bad', summary: 'No.', category: 'Credit Repair', href: 'http://example.com' }), null);
  assert.deepEqual(parseAdminMessage({ kind: 'announcement', title: 'Office hours', body: 'Join the educational session.', published: true }), { kind: 'announcement', title: 'Office hours', body: 'Join the educational session.', published: true });
});
