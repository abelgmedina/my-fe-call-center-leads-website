import assert from 'node:assert/strict';
import test from 'node:test';
import { FINANCIAL_SUCCESS_CATEGORIES, RESOURCE_OPENS_MAX, applyMilestoneCompletions, buildRoadmap, containsSensitiveFinancialDetail, incrementResourceOpens, mergeMilestoneCompletions, mergeRoadmapProgress, parseAdminMessage, parseAssessment, parseContent, parseMilestoneCompletions, parseProgress, parsePublishUpdate, parseResourceOpens, parseRoadmap, stableMilestoneId } from '../../src/lib/financial-success';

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

test('roadmap milestone ids are stable and derived from step content, not position', () => {
  const starting = buildRoadmap({ readiness: 'starting', weeklyMinutes: 15, focus: ['Funding Center'], hasBusiness: false });
  const steady = buildRoadmap({ readiness: 'steady', weeklyMinutes: 15, focus: [], hasBusiness: false });
  assert.ok(starting.every((item) => /^ms-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.id) && item.id.length <= 80));
  const fundingFromStarting = starting.find((item) => item.category === 'Funding Center');
  const fundingFromSteady = steady.find((item) => item.category === 'Funding Center');
  assert.ok(fundingFromStarting && fundingFromSteady);
  // "Explore Funding Center" (focus pick) and the steady funding step are different steps with different ids.
  assert.notEqual(fundingFromStarting!.id, fundingFromSteady!.id);
  const startingAgain = buildRoadmap({ readiness: 'starting', weeklyMinutes: 60, focus: [], hasBusiness: true });
  assert.deepEqual(starting.slice(0, 4).map((item) => item.id), startingAgain.map((item) => item.id));
  assert.equal(new Set([...starting, ...steady].map((item) => item.id)).size, starting.length + steady.length);
});

test('refreshing the roadmap keeps completion on the same step and never moves it to a different step in the same position', () => {
  const starting = buildRoadmap({ readiness: 'starting', weeklyMinutes: 15, focus: [], hasBusiness: false });
  const checked = starting.map((item, index) => (index === 0 ? { ...item, done: true } : item));
  const refreshedSame = mergeRoadmapProgress(checked, buildRoadmap({ readiness: 'starting', weeklyMinutes: 30, focus: [], hasBusiness: false }));
  assert.equal(refreshedSame[0].done, true);
  assert.equal(refreshedSame.filter((item) => item.done).length, 1);
  const refreshedSteady = mergeRoadmapProgress(checked, buildRoadmap({ readiness: 'steady', weeklyMinutes: 15, focus: [], hasBusiness: false }));
  assert.equal(refreshedSteady.some((item) => item.done), false);
  const memory = mergeMilestoneCompletions({}, checked);
  const backToStarting = applyMilestoneCompletions(refreshedSteady.length ? mergeRoadmapProgress(refreshedSteady, buildRoadmap({ readiness: 'starting', weeklyMinutes: 15, focus: [], hasBusiness: false })) : [], memory);
  assert.equal(backToStarting[0].id, checked[0].id);
  assert.equal(backToStarting[0].done, true);
  const steadyWithMemory = applyMilestoneCompletions(refreshedSteady, memory);
  assert.equal(steadyWithMemory.some((item) => item.done), false);
});

test('legacy positional roadmap ids are normalized to stable ids while keeping completion on the right step', () => {
  const legacy = [
    { id: 'step-1', category: 'Funding Center', title: 'Learn funding vocabulary and eligibility questions', detail: 'Use official SBA funding resources before pursuing any option.', done: true },
    { id: 'step-2', category: 'Auto Financing', title: 'Learn auto-finance comparison questions', detail: 'Review CFPB materials; no recommendation or outcome is implied.', done: false },
  ];
  const parsed = parseRoadmap(legacy);
  assert.ok(parsed);
  assert.equal(parsed![0].id, stableMilestoneId('Funding Center', 'Learn funding vocabulary and eligibility questions'));
  assert.equal(parsed![0].done, true);
  assert.equal(parsed![1].done, false);
  const steady = applyMilestoneCompletions(mergeRoadmapProgress(parsed!, buildRoadmap({ readiness: 'steady', weeklyMinutes: 15, focus: [], hasBusiness: false })), {});
  assert.equal(steady.find((item) => item.category === 'Funding Center')?.done, true);
  assert.equal(steady.find((item) => item.category === 'Auto Financing')?.done, false);
  assert.equal(parseRoadmap([{ id: 'bad id!', category: 'Funding Center', title: 'x', detail: 'y', done: false }]), null);
});

test('completion memory and resource open counters stay bounded and validated', () => {
  const id = stableMilestoneId('Financial Literacy', 'Set a private learning baseline');
  assert.deepEqual(parseMilestoneCompletions({ [id]: true }), { [id]: true });
  assert.deepEqual(parseMilestoneCompletions({ 'step-1': true }), {});
  assert.deepEqual(parseMilestoneCompletions({ [id]: 'yes' }), {});
  assert.equal(parseResourceOpens(3), 3);
  assert.equal(parseResourceOpens(-1), 0);
  assert.equal(parseResourceOpens('4'), 0);
  assert.equal(incrementResourceOpens(undefined), 1);
  assert.equal(incrementResourceOpens(RESOURCE_OPENS_MAX), RESOURCE_OPENS_MAX);
});

test('publish updates accept only a known kind, a uuid, and a boolean', () => {
  const id = '3f1c2a9e-6b7d-4c8e-9f10-2a3b4c5d6e7f';
  assert.deepEqual(parsePublishUpdate({ kind: 'announcement', id, published: true }), { kind: 'announcement', id, published: true });
  assert.equal(parsePublishUpdate({ kind: 'content', id, published: false })?.published, false);
  assert.equal(parsePublishUpdate({ kind: 'profile', id, published: true }), null);
  assert.equal(parsePublishUpdate({ kind: 'program', id: 'nope', published: true }), null);
  assert.equal(parsePublishUpdate({ kind: 'program', id, published: 'yes' }), null);
});
