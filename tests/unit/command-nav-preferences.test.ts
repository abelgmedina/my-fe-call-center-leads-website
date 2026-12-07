import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultNavOrder, mergeNavOrder, navStorageKey, validateNavOrder } from '../../src/lib/command-nav-preferences';

test('front navigation default matches the approved Command order', () => {
  assert.deepEqual(defaultNavOrder('front'), ['home', 'ai-upline', 'leads', 'dialer', 'power-dialer', 'ai-power-dialer', 'inbound-calls', 'quoter', 'recruiting', 'messaging', 'messaging-setup', 'resources', 'financial-success', 'agent-portal']);
});

test('merge drops removed and duplicate ids, then appends new defaults', () => {
  assert.deepEqual(mergeNavOrder('front', ['leads', 'leaderboard', 'leads', 'unknown', 'home']), ['leads', 'home', 'ai-upline', 'dialer', 'power-dialer', 'ai-power-dialer', 'inbound-calls', 'quoter', 'recruiting', 'messaging', 'messaging-setup', 'resources', 'financial-success', 'agent-portal']);
});

test('API validation rejects foreign, unknown, oversized, and duplicate orders', () => {
  const front = defaultNavOrder('front');
  assert.deepEqual(validateNavOrder('front', front), front);
  assert.equal(validateNavOrder('front', [...front.slice(0, -1), 'book-of-business']), null);
  assert.equal(validateNavOrder('front', [...front.slice(0, -1), 'leaderboard']), null);
  assert.equal(validateNavOrder('front', [...front.slice(0, -1), 'leads']), null);
  assert.equal(validateNavOrder('front', Array.from({ length: 51 }, () => 'leads')), null);
});

test('local fallback keys remain per user and office', () => {
  assert.equal(navStorageKey('user-a', 'front'), 'upline.nav.v1.user-a.front');
  assert.notEqual(navStorageKey('user-a', 'front'), navStorageKey('user-b', 'front'));
  assert.notEqual(navStorageKey('user-a', 'front'), navStorageKey('user-a', 'back'));
});
