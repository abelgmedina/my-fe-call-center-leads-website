'use client';
import { useState } from 'react';
import { AI_TOPICS, parseAIResult, type AITopic, type AIResult } from '@/lib/command-crm/ai-core';
export function CommandAI() {
  const [topic, setTopic] = useState<AITopic>('resources');
  const [result, setResult] = useState<AIResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function ask() {
    if (busy) return;
    setBusy(true); setError(''); setResult(null);
    try {
      const response = await fetch('/api/command/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic }), signal: AbortSignal.timeout(20000) });
      const body = await response.json();
      if (!response.ok || !body.ok) { setError(typeof body.error === 'string' ? body.error : 'Preview AI is unavailable.'); return; }
      const parsed = parseAIResult(body.result);
      if (!parsed) { setError('Preview AI returned an unsafe response.'); return; }
      setResult(parsed);
    } catch { setError('Preview AI is unavailable. Please try again later.'); }
    finally { setBusy(false); }
  }
  return <section className="space-y-4 rounded-lg border border-white/10 bg-[#10131a] p-5 text-slate-300">
    <h1 className="text-2xl font-semibold text-white">AI Upline · Preview</h1>
    <p className="text-sm">Approved resource descriptions only. Trello knowledge has not been imported. No customer data, free-text prompts, premiums or eligibility determinations.</p>
    <form className="flex flex-wrap gap-3" onSubmit={(event) => { event.preventDefault(); void ask(); }}>
      <select aria-label="Knowledge topic" value={topic} onChange={(event) => setTopic(event.target.value as AITopic)} className="rounded bg-slate-900 p-2">{Object.entries(AI_TOPICS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
      <button disabled={busy} type="submit" className="rounded bg-red-500 px-4 py-2 text-white disabled:opacity-50">{busy ? 'Checking approved sources…' : 'Ask AI Upline'}</button>
    </form>
    <div aria-live="polite">{error ? <p role="alert">{error}</p> : null}{result ? <><p>{result.message}</p>{result.citations.map((citation, index) => <blockquote key={citation.sourceId + index} className="mt-3 border-l-2 border-red-400 pl-3"><p className="whitespace-pre-wrap">{citation.excerpt}</p><footer className="mt-2 text-xs">Source: {citation.title} · {citation.sourceId}</footer></blockquote>)}</> : null}</div>
    <p className="text-xs text-slate-500">Server AI requires explicit Preview activation. Up to 20 requests per member and 200 per agency per UTC day. Only the selected topic and scoped published resource descriptions are sent; no chat history is stored.</p>
  </section>;
}
