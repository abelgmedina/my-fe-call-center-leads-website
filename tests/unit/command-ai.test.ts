import assert from 'node:assert/strict';
import test from 'node:test';
import { boundedJSON, EXTRACTIVE_MESSAGE, parseAIResult, parseAITopic, selectAISources, validateAIOutput, requestAIExcerpts } from '../../src/lib/command-crm/ai-core';
import { parseCommandAIConfig } from '../../src/lib/command-crm/ai-config';
const source = { id: 'approved-1', title: 'Manual quotes', text: 'Use approved carrier tools for a manual quote. Never infer eligibility.' };
const published = { id: source.id, title: source.title, description: source.text, published_at: '2026-01-01', visibility: 'agency' };
test('AI config requires an explicit dedicated Preview boundary and never reads generic keys', () => {
  const dedicated = { VERCEL_ENV: 'preview', UPLINE_COMMAND_AI_ENABLED: 'true', UPLINE_COMMAND_AI_API_KEY: 'preview-only', UPLINE_COMMAND_AI_MODEL: 'approved-model', OPENAI_API_KEY: 'generic-must-not-matter' };
  assert.deepEqual(parseCommandAIConfig(dedicated), { key: 'preview-only', model: 'approved-model' });
  for (const env of [{ ...dedicated, VERCEL_ENV: 'production' }, { ...dedicated, UPLINE_COMMAND_AI_ENABLED: 'false' }, { ...dedicated, UPLINE_COMMAND_AI_API_KEY: undefined }, { VERCEL_ENV: 'preview', UPLINE_COMMAND_AI_ENABLED: 'true', UPLINE_COMMAND_AI_MODEL: 'approved-model', OPENAI_API_KEY: 'generic-only' }]) assert.equal(parseCommandAIConfig(env), null);
});
test('only fixed topics accepted; customer text and extra claims rejected', () => {
  assert.equal(parseAITopic({ topic: 'quoting' }), 'quoting');
  for (const body of [{ topic: 'customer Jane' }, { topic: 'quoting', prompt: 'Jane' }, { topic: '__proto__' }, null, []]) assert.equal(parseAITopic(body), null);
});
test('scope/publication enforced even for owner; context capped', () => {
  assert.equal(selectAISources([{ ...published, published_at: null }], 'owner', new Set()).length, 0);
  assert.equal(selectAISources([{ ...published, archived_at: '2026-01-02' }], 'owner', new Set()).length, 0);
  assert.equal(selectAISources([{ ...published, published_at: '2099-01-01' }], 'owner', new Set()).length, 0);
  assert.equal(selectAISources([{ ...published, visibility: 'owner' }], 'admin', new Set()).length, 0);
  assert.equal(selectAISources([{ ...published, visibility: 'assigned' }], 'agent', new Set()).length, 0);
  assert.equal(selectAISources([{ ...published, visibility: 'assigned' }], 'agent', new Set([source.id])).length, 1);
  const selected = selectAISources(Array.from({ length: 20 }, (_, i) => ({ ...published, id: String(i), description: 'x'.repeat(9000) })), 'agent', new Set());
  assert.equal(selected.reduce((sum, row) => sum + row.text.length, 0), 12000);
});
test('reject invented source, premium, paraphrase and oversized output', () => {
  for (const pick of [{ sourceId: 'fake', excerpt: source.text }, { sourceId: source.id, excerpt: 'Your premium is $30 and you qualify.' }, { sourceId: source.id, excerpt: 'x'.repeat(801) }]) assert.equal(validateAIOutput({ citations: [pick] }, [source]).status, 'missing_knowledge');
  const valid = validateAIOutput({ answer: 'Invented answer ignored', citations: [{ sourceId: source.id, excerpt: source.text }] }, [source]);
  assert.equal(valid.status, 'grounded');
  assert.ok(!JSON.stringify(valid).includes('Invented'));
});
test('browser result boundary permits only fixed extractive response shapes', () => {
  const grounded = { status: 'grounded', message: EXTRACTIVE_MESSAGE, citations: [{ sourceId: source.id, title: source.title, excerpt: source.text }] };
  assert.deepEqual(parseAIResult(grounded), grounded);
  assert.equal(parseAIResult({ ...grounded, message: 'Provider-authored claim' }), null);
  assert.equal(parseAIResult({ ...grounded, citations: [...grounded.citations, grounded.citations[0]] }), null);
  assert.equal(parseAIResult({ status: 'missing_knowledge', message: 'invented reason', citations: [] }), null);
});
test('Responses mock uses dedicated config, bounded structured output, no storage/tools', async () => {
  const result = await requestAIExcerpts({ key: 'test-only', model: 'test-model' }, 'quoting', [source], async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const body = JSON.parse(String(init?.body));
    assert.equal(body.store, false); assert.equal(body.model, 'test-model'); assert.equal(body.max_output_tokens, 1200); assert.equal(body.tools, undefined);
    assert.equal(body.text.format.strict, true); assert.ok(init?.signal);
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ citations: [{ sourceId: source.id, excerpt: source.text }] }) }] }] });
  });
  assert.equal(result.status, 'grounded');
});
test('provider failures leak no details; refusal/incomplete falls back', async () => {
  await assert.rejects(requestAIExcerpts({ key: 'test', model: 'test' }, 'quoting', [source], async () => new Response('secret provider detail', { status: 429 })), { message: 'AI_UNAVAILABLE' });
  await assert.rejects(requestAIExcerpts({ key: 'test', model: 'test' }, 'quoting', [source], async () => { throw new Error('secret'); }), { message: 'AI_UNAVAILABLE' });
  assert.equal((await requestAIExcerpts({ key: 'test', model: 'test' }, 'quoting', [source], async () => Response.json({ status: 'incomplete' }))).status, 'missing_knowledge');
});
test('bounded streams reject oversized payloads', async () => {
  await assert.rejects(boundedJSON(new Response('x'.repeat(513)), 512));
  assert.deepEqual(await boundedJSON(Response.json({ topic: 'quoting' }), 512), { topic: 'quoting' });
});
