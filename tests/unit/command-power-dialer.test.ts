import assert from 'node:assert/strict';
import test from 'node:test';
import { ABANDON_RATE_MINIMUM_CALLS, escapeIlikePattern, isPacificToday, maskPhone, pacificTodayBounds, powerDialerStats, type CommandCallIntelligence } from '../../src/lib/command-crm/power-dialer';

const empty = (id: string, overrides: Partial<CommandCallIntelligence> = {}): CommandCallIntelligence => ({ id, lead_id: null, direction: 'inbound', from_number: '+12025550101', to_number: null, started_at: '2026-12-01T20:00:00.000Z', ended_at: null, duration_seconds: null, status: 'completed', disposition: null, summary: null, transcript: null, recording_url: null, transferred_to: null, transferred_at: null, ...overrides });
const now = new Date('2026-12-01T20:00:00.000Z');

test('computes Los Angeles day boundaries across a local day', () => {
  const { start, end } = pacificTodayBounds(now);
  assert.equal(start.toISOString(), '2026-12-01T08:00:00.000Z');
  assert.equal(end.toISOString(), '2026-12-02T08:00:00.000Z');
  assert.equal(isPacificToday('2026-12-01T08:00:00.000Z', now), true);
  assert.equal(isPacificToday('2026-12-01T07:59:59.000Z', now), false);
});
test('counts transfers and only reports abandon rate with a sufficient sample', () => {
  const small = [empty('1', { status: 'abandoned' }), empty('2', { transferred_at: '2026-12-01T20:01:00.000Z' })];
  assert.deepEqual(powerDialerStats(small, now), { todayCalls: 2, hotTransfers: 1, abandoned: 1, abandonRate: null, abandonRateSampleSize: 2 });
  const enough = Array.from({ length: ABANDON_RATE_MINIMUM_CALLS }, (_, index) => empty(String(index), { status: index < 2 ? 'abandoned' : 'completed' }));
  assert.equal(powerDialerStats(enough, now).abandonRate, 0.2);
});
test('masks middle digits and escapes ILIKE metacharacters', () => {
  assert.equal(maskPhone('+1 (202) 555-0199'), '+1 ••• ••• 0199');
  assert.equal(maskPhone('2025550101'), '••• ••• 0101');
  assert.equal(maskPhone(null), 'Hidden');
  assert.equal(escapeIlikePattern('50%_\\test'), '50\\%\\_\\\\test');
});
