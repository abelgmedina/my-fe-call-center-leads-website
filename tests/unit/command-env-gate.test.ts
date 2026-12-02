import assert from 'node:assert/strict';
import test from 'node:test';
import { commandBlandDialingEnabled, commandBlandWebhookEnabled, commandSupabaseAdminEnabled, commandSupabaseAuthEnabled } from '../../src/lib/command-crm/command-env';
import { parseCommandAIConfig } from '../../src/lib/command-crm/ai-config';
import { inboundConfig } from '../../src/lib/command-crm/voice-inbound';
import { hasPreviewAdmin } from '../../src/lib/command-crm/bland-webhook';

const supa = { NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-test', UPLINE_COMMAND_SUPABASE_ENABLED: 'true' };
const prod = { ...supa, VERCEL_ENV: 'production', UPLINE_COMMAND_PRODUCTION_ENABLED: 'true' };

test('Preview keeps its existing explicit opt-in', () => {
  assert.equal(commandSupabaseAuthEnabled({ ...supa, VERCEL_ENV: 'preview' }), true);
  assert.equal(commandSupabaseAuthEnabled({ ...supa, VERCEL_ENV: 'preview', UPLINE_COMMAND_SUPABASE_ENABLED: 'false' }), false);
});

test('Production needs both the Supabase flag and the separate production switch', () => {
  assert.equal(commandSupabaseAuthEnabled(prod), true);
  for (const env of [
    { ...prod, UPLINE_COMMAND_PRODUCTION_ENABLED: undefined },
    { ...prod, UPLINE_COMMAND_PRODUCTION_ENABLED: 'false' },
    { ...prod, UPLINE_COMMAND_PRODUCTION_ENABLED: 'TRUE' },
    { ...prod, UPLINE_COMMAND_SUPABASE_ENABLED: undefined },
    { ...prod, NEXT_PUBLIC_SUPABASE_URL: '' },
    { ...prod, NEXT_PUBLIC_SUPABASE_ANON_KEY: '  ' },
  ]) assert.equal(commandSupabaseAuthEnabled(env), false);
});

test('generic Supabase variables never enable other environments', () => {
  for (const VERCEL_ENV of [undefined, 'development', 'staging', '']) {
    assert.equal(commandSupabaseAuthEnabled({ ...prod, VERCEL_ENV }), false);
  }
  assert.equal(commandSupabaseAuthEnabled({ NEXT_PUBLIC_SUPABASE_URL: 'x', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'y', VERCEL_ENV: 'production' }), false);
});

test('admin additionally needs the service role key', () => {
  assert.equal(commandSupabaseAdminEnabled(prod), false);
  assert.equal(commandSupabaseAdminEnabled({ ...prod, SUPABASE_SERVICE_ROLE_KEY: 'service-test' }), true);
  assert.equal(commandSupabaseAdminEnabled({ ...prod, UPLINE_COMMAND_PRODUCTION_ENABLED: undefined, SUPABASE_SERVICE_ROLE_KEY: 'service-test' }), false);
});

test('Bland, AI and voice stay Preview-only even with the production switch on', () => {
  const full = { ...prod, SUPABASE_SERVICE_ROLE_KEY: 'service-test', BLAND_WEBHOOK_SECRET: 'whsec', BLAND_API_KEY: 'bland', UPLINE_COMMAND_AI_ENABLED: 'true', UPLINE_COMMAND_AI_API_KEY: 'k', UPLINE_COMMAND_AI_MODEL: 'm', UPLINE_COMMAND_VOICE_CALLBACK_ENABLED: 'true' };
  assert.equal(commandBlandWebhookEnabled(full), false);
  assert.equal(commandBlandDialingEnabled(full), false);
  assert.equal(hasPreviewAdmin(full as unknown as NodeJS.ProcessEnv), false);
  assert.equal(parseCommandAIConfig(full), null);
  assert.equal(inboundConfig(full), null);
  const preview = { ...full, VERCEL_ENV: 'preview' };
  assert.equal(commandBlandWebhookEnabled(preview), true);
  assert.equal(commandBlandDialingEnabled(preview), true);
});
