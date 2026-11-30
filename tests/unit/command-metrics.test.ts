import assert from 'node:assert/strict';
import test from 'node:test';
import { callbacksDueToday, policyMetrics, queuedCalls } from '../../src/lib/command-crm/metrics';
import type { DemoPolicy } from '../../src/lib/demo-crm-data';
const policy = (patch: Partial<DemoPolicy>): DemoPolicy => ({id:'p',leadId:'lead',client:'Test',carrier:'Manual',product:'FE',faceAmount:10000,premium:10,annualPremium:120,effectiveDate:'2027-01-01',status:'Active',draftDate:'2026-11-28',writingNumber:'',lapseRisk:false,...patch});
test('Home and leaderboard exclude drafts, future written dates and pending active counts', () => {
  const result = policyMetrics([policy({}),policy({status:'Pending',annualPremium:240}),policy({status:'Draft',annualPremium:9999}),policy({draftDate:'2026-12-01',status:'Pending',annualPremium:9999}),policy({draftDate:'2026-10-01',status:'Lapse risk',lapseRisk:false})],new Date('2026-11-28T12:00:00Z'));
  assert.deepEqual(result,{activeAP:120,activePolicies:1,activeClients:1,monthAP:360,weekAP:360,policies:3,lapseRisk:1});
});
test('seven UTC dates bounded by today, not effective dates', () => {
  const result = policyMetrics([policy({draftDate:'2026-11-21'}),policy({draftDate:'2026-11-22'}),policy({draftDate:''})],new Date('2026-11-28T12:00:00Z'));
  assert.equal(result.weekAP,120); assert.equal(result.monthAP,240);
});
test('callback KPI reads durable task timestamps instead of a formatted display label', () => {
  const now = new Date('2026-11-29T20:00:00-08:00');
  assert.equal(callbacksDueToday([
    { callbackAt: 'Nov 29, 9:00 AM', callbackDueAt: '2026-11-29T09:00:00-08:00' },
    { callbackAt: 'Today · 10:00 AM' },
    { callbackAt: 'Today · stale label', callbackDueAt: '2026-11-30T09:00:00-08:00' },
    { callbackAt: 'Nov 28, 9:00 AM', callbackDueAt: 'not-a-date' },
  ], now), 2);
});
test('queue KPIs normalize durable status casing without counting terminal calls', () => {
  assert.deepEqual(queuedCalls([
    { direction: 'Inbound', disposition: 'queued' },
    { direction: 'Inbound', disposition: 'Queued' },
    { direction: 'Outbound', disposition: 'Callback' },
    { direction: 'Inbound', disposition: 'completed' },
  ]), [
    { direction: 'Inbound', disposition: 'queued' },
    { direction: 'Inbound', disposition: 'Queued' },
    { direction: 'Outbound', disposition: 'Callback' },
  ]);
  assert.equal(queuedCalls([{ direction: 'Inbound', disposition: 'queued' }, { direction: 'Outbound', disposition: 'queued' }], 'Inbound').length, 1);
});
