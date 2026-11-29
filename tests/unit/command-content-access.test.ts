import assert from 'node:assert/strict';
import test from 'node:test';
import { canReadAnnouncement, canReadResource } from '../../src/lib/command-crm/content-access';
const now = Date.parse('2026-11-28T12:00:00Z');
const published = { id: 'r1', published_at: '2026-11-27T12:00:00Z', visibility: 'agency' };
test('announcement publication and audience boundaries', () => {
  assert.equal(canReadAnnouncement({}, 'agent', now), false);
  assert.equal(canReadAnnouncement({ published_at: '2026-12-01' }, 'agent', now), false);
  assert.equal(canReadAnnouncement(published, 'agent', now), true);
  assert.equal(canReadAnnouncement({ ...published, audience_role: 'owner' }, 'agent', now), false);
  assert.equal(canReadAnnouncement({}, 'owner', now), true);
  assert.equal(canReadAnnouncement({ ...published, archived_at: '2026-11-28' }, 'owner', now), false);
});
test('assignment does not publish draft resources or grant owner content', () => {
  const assigned = new Set(['r1']);
  assert.equal(canReadResource({ id: 'r1', visibility: 'assigned' }, 'agent', assigned, now), false);
  assert.equal(canReadResource({ ...published, visibility: 'assigned' }, 'agent', assigned, now), true);
  assert.equal(canReadResource({ ...published, visibility: 'assigned' }, 'agent', new Set(), now), false);
  assert.equal(canReadResource({ ...published, visibility: 'owner' }, 'admin', assigned, now), false);
  assert.equal(canReadResource({ ...published, published_at: 'invalid' }, 'agent', assigned, now), false);
});
