import assert from 'node:assert/strict';
import test from 'node:test';
import { commandShellCopy, commandShellMode, COMMAND_DIALER_VIEWS, LIVE_PRACTICE_NOTE } from '../../src/lib/command-crm/shell-copy';
import { commandIsLiveProduction } from '../../src/lib/command-crm/command-env';

const supa = { NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-test', UPLINE_COMMAND_SUPABASE_ENABLED: 'true' };

test('live mode only on Vercel Production with the explicit opt-in', () => {
  assert.equal(commandIsLiveProduction({ ...supa, VERCEL_ENV: 'production', UPLINE_COMMAND_PRODUCTION_ENABLED: 'true' }), true);
  assert.equal(commandIsLiveProduction({ ...supa, VERCEL_ENV: 'production' }), false);
  assert.equal(commandIsLiveProduction({ ...supa, VERCEL_ENV: 'preview', UPLINE_COMMAND_PRODUCTION_ENABLED: 'true' }), false);
  assert.equal(commandIsLiveProduction({ ...supa, UPLINE_COMMAND_PRODUCTION_ENABLED: 'true' }), false);
});

test('mode: demo wins, then live, else preview', () => {
  assert.equal(commandShellMode(true, true), 'demo');
  assert.equal(commandShellMode(false, true), 'live');
  assert.equal(commandShellMode(false, false), 'preview');
});

test('Preview and demo keep their existing wording', () => {
  const preview = commandShellCopy('preview', 'home');
  assert.equal(preview.badge, 'Secure Preview data');
  assert.equal(preview.banner, 'SECURE PREVIEW CRM DATA · PROVIDER MESSAGING AND DIALING REMAIN DISABLED');
  assert.equal(commandShellCopy('preview', 'power-dialer').practiceNote, null);
  const demo = commandShellCopy('demo', 'power-dialer');
  assert.equal(demo.badge, 'Preview workspace');
  assert.match(demo.banner, /FICTIONAL/);
  assert.equal(demo.practiceNote, null);
});

test('live wording never mentions Preview; practice note only on dialer pages', () => {
  for (const view of ['home', 'leads', 'agent-portal', 'system-health', ...COMMAND_DIALER_VIEWS]) {
    const copy = commandShellCopy('live', view);
    assert.equal(copy.badge, 'Upline Command · Live');
    assert.equal(copy.banner, 'UPLINE COMMAND · LIVE');
    assert.doesNotMatch(copy.badge + copy.banner + copy.notice + (copy.practiceNote || ''), /preview/i);
    assert.equal(copy.practiceNote, COMMAND_DIALER_VIEWS.includes(view) ? LIVE_PRACTICE_NOTE : null);
  }
  assert.match(LIVE_PRACTICE_NOTE, /TWILIO/);
});
