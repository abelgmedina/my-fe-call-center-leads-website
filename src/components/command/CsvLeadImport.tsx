'use client';

import { useState } from 'react';
import { guessCsvMapping, parseCsv, type CsvMapping, type CsvMappingField, type CsvPreviewRow } from '@/lib/command-crm/csv-import';

const fields: Array<{ key: CsvMappingField; label: string; required?: boolean }> = [
  { key: 'fullName', label: 'Full name' }, { key: 'firstName', label: 'First name' }, { key: 'lastName', label: 'Last name' },
  { key: 'phone', label: 'Phone', required: true }, { key: 'email', label: 'Email' }, { key: 'state', label: 'State' },
  { key: 'zip', label: 'ZIP' }, { key: 'dob', label: 'Date of birth' }, { key: 'age', label: 'Age' },
  { key: 'source', label: 'Source' }, { key: 'leadDate', label: 'Lead date' }, { key: 'consentSource', label: 'Consent source' },
  { key: 'consentTimestamp', label: 'Consent timestamp' }, { key: 'consentText', label: 'Consent text' }, { key: 'consentUrl', label: 'Consent URL' },
];
type Payload = { mapping: CsvMapping; rows: CsvPreviewRow[]; counts: Record<string, number>; total: number };

export function CsvLeadImport() {
  const [csv, setCsv] = useState(''); const [filename, setFilename] = useState(''); const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<CsvMapping>({}); const [preview, setPreview] = useState<Payload | null>(null);
  const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);

  async function pick(file: File | null) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setNotice('CSV files are limited to 5 MB.'); return; }
    try {
      const text = await file.text(); const rows = parseCsv(text);
      if (rows.length < 2) throw new Error('The CSV needs a header row and at least one lead.');
      setFilename(file.name); setCsv(text); setHeaders(rows[0]); setMapping(guessCsvMapping(rows[0])); setPreview(null); setNotice('Columns auto-mapped. Confirm or change them, then preview.');
    } catch (error) { setNotice(error instanceof Error ? error.message : 'That CSV could not be read.'); }
  }
  function setField(key: CsvMappingField, value: string) {
    setMapping(current => { const next = { ...current }; if (value === '') delete next[key]; else next[key] = Number(value); return next; });
    setPreview(null);
  }
  async function request(url: string) {
    if (!csv) return; setBusy(true); setNotice('');
    try {
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ csv, filename, mapping }) });
      const body = await response.json().catch(() => null) as Payload & { ok?: boolean; error?: string; batchId?: string };
      if (!response.ok || !body?.ok) throw new Error(body?.error || 'Import is unavailable.');
      if (url.endsWith('/preview')) { setPreview(body); setMapping(body.mapping); setNotice('Preview ready. Review new, duplicate, and invalid rows before committing.'); }
      else { setNotice('Import committed: ' + (body.counts?.new || 0) + ' new rows processed. Create a dial list from this import in the Dial Lists panel.'); setCsv(''); setFilename(''); setHeaders([]); setMapping({}); setPreview(null); }
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Import failed.'); } finally { setBusy(false); }
  }

  return <section className="rounded-lg border border-blue-400/25 bg-blue-500/[.045] p-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[.16em] text-blue-300">Owner import</p><h2 className="mt-1 text-lg font-semibold text-[var(--text-primary)]">Import leads</h2><p className="mt-1 text-xs text-[var(--text-secondary)]">CSV only · max 5 MB / 10,000 rows · phone is required. Duplicates skip by default.</p></div><label className="rounded-md border border-blue-400/35 px-3 py-2 text-xs font-bold text-blue-100 hover:bg-blue-500/10">Choose CSV<input type="file" accept=".csv,text/csv" className="sr-only" onChange={e => void pick(e.target.files?.[0] || null)} /></label></div>
    {filename ? <><div className="mt-4 rounded border border-[var(--border)] bg-[var(--surface-2)] p-3"><div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold text-[var(--text-primary)]">Column mapping · {filename}</p><span className="text-[10px] text-[var(--text-muted)]">Ignore any unused columns</span></div><div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{fields.map(field => <label key={field.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] items-center gap-2 text-xs"><span className="text-[var(--text-secondary)]">{field.label}{field.required ? <b className="ml-1 text-blue-300">*</b> : null}</span><select value={mapping[field.key] === undefined ? '' : String(mapping[field.key])} onChange={e => setField(field.key, e.target.value)} className="min-w-0 rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[var(--text-primary)]"><option value="">Ignore</option>{headers.map((header, index) => <option key={index} value={index}>{header || 'Column ' + (index + 1)}</option>)}</select></label>)}</div></div><div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]"><button type="button" disabled={busy || mapping.phone === undefined} onClick={() => void request('/api/command/import/csv/preview')} className="rounded border border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--text-primary)] disabled:opacity-40">{busy ? 'Working…' : 'Preview import'}</button>{preview ? <button type="button" disabled={busy || !preview.counts.new} onClick={() => void request('/api/command/import/csv/commit')} className="rounded bg-blue-500 px-3 py-1.5 font-bold text-white disabled:opacity-40">Commit {preview.counts.new} new</button> : null}</div></> : null}
    {preview ? <div className="mt-4"><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{Object.entries(preview.counts).map(([key, value]) => <div key={key} className="rounded border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs"><span className="block text-[var(--text-muted)]">{key.replace('_', ' ')}</span><strong className="text-[var(--text-primary)]">{value}</strong></div>)}</div><div className="mt-3 max-h-44 overflow-auto rounded border border-[var(--border)]"><table className="w-full text-left text-xs"><thead className="text-[var(--text-muted)]"><tr><th className="p-2">Row</th><th>Phone</th><th>Outcome</th></tr></thead><tbody>{preview.rows.map(row => <tr key={row.sourceRow} className="border-t border-[var(--border)]"><td className="p-2">{row.sourceRow}</td><td>{row.lead?.phoneE164 || row.error || '—'}</td><td>{row.outcome}</td></tr>)}</tbody></table></div></div> : null}
    {notice ? <p role="status" className="mt-3 text-xs text-amber-100">{notice}</p> : null}
  </section>;
}
