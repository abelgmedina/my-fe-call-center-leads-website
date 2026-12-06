"use client";

import { useState } from "react";
import { PdfLeadImport } from "./PdfLeadImport";
import {
  guessCsvMapping,
  parseCsv,
  type CsvMapping,
  type CsvMappingField,
  type CsvPreviewRow,
} from "@/lib/command-crm/csv-import";

const fields: Array<{ key: CsvMappingField; label: string; required?: boolean }> = [
  { key: "fullName", label: "Full name" },
  { key: "firstName", label: "First name" },
  { key: "lastName", label: "Last name" },
  { key: "phone", label: "Phone", required: true },
  { key: "email", label: "Email" },
  { key: "address", label: "Address" },
  { key: "city", label: "City" },
  { key: "state", label: "State" },
  { key: "zip", label: "ZIP" },
  { key: "dob", label: "Date of birth" },
  { key: "age", label: "Age" },
  { key: "beneficiary", label: "Beneficiary" },
  { key: "beneficiaryRelationship", label: "Beneficiary relationship" },
  { key: "coverage", label: "Coverage wanted" },
  { key: "coverageNotes", label: "Coverage notes" },
  { key: "source", label: "Source" },
  { key: "sourceTab", label: "Source tab" },
  { key: "leadDate", label: "Lead date" },
  { key: "consentSource", label: "Consent source" },
  { key: "consentTimestamp", label: "Consent timestamp" },
  { key: "consentText", label: "Consent text" },
  { key: "consentUrl", label: "Consent URL" },
];
type Payload = { mapping: CsvMapping; rows: CsvPreviewRow[]; counts: Record<string, number>; total: number };
export type ImportAgentOption = { id: string; name: string };
type Committed = { batchId: string; inserted: number; existing: number; assignee: string | null };
const MODE_LABEL = { power3: "3-line Power Dialer", manual: "Manual Dialer", ai: "AI Power Dialer" } as const;

export function CsvLeadImport({ agents = [], isOwner = false }: { agents?: ImportAgentOption[]; isOwner?: boolean }) {
  const [assignTo, setAssignTo] = useState("");
  const [directMail, setDirectMail] = useState(false);
  const [committed, setCommitted] = useState<Committed | null>(null);
  const [listName, setListName] = useState("");
  const [listMode, setListMode] = useState<keyof typeof MODE_LABEL>("power3");
  const [listNotice, setListNotice] = useState("");
  const [csv, setCsv] = useState("");
  const [filename, setFilename] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<CsvMapping>({});
  const [preview, setPreview] = useState<Payload | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [sheetUrl, setSheetUrl] = useState("");
  const [sheetTab, setSheetTab] = useState("");

  function load(text: string, name: string, extra = "") {
    const rows = parseCsv(text);
    if (rows.length < 2) throw new Error("The list needs a header row and at least one lead.");
    setFilename(name);
    setCsv(text);
    setHeaders(rows[0]);
    setMapping(guessCsvMapping(rows[0]));
    setPreview(null);
    setCommitted(null);
    setNotice("Columns auto-mapped" + extra + ". Unmapped columns are kept as form answers on each lead. Confirm or change them, then preview.");
  }

  async function loadSheetTab() {
    if (!sheetUrl.trim() || !sheetTab.trim() || busy) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/command/import/sheet-tab", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: sheetUrl.trim(), tab: sheetTab.trim() }),
      });
      const body = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; csv?: string; filename?: string; rows?: number } | null;
      if (!response.ok || !body?.ok || !body.csv) throw new Error(body?.error || "That sheet tab could not be read.");
      setDirectMail(false);
      load(body.csv, body.filename || sheetTab.trim() + ".csv", " from tab “" + sheetTab.trim() + "” (" + (body.rows || 0) + " rows, read-only)");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "That sheet tab could not be read.");
    } finally {
      setBusy(false);
    }
  }

  function loadPdfReview(text: string, name: string) {
    setDirectMail(true);
    load(text, name, " from a reviewed direct-mail PDF");
    setListMode("manual");
  }

  async function pick(file: File | null) {
    if (!file) return;
    setDirectMail(false);
    if (file.size > 5 * 1024 * 1024) {
      setNotice("CSV files are limited to 5 MB.");
      return;
    }
    try {
      load(await file.text(), file.name);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "That CSV could not be read.");
    }
  }
  function setField(key: CsvMappingField, value: string) {
    setMapping((current) => {
      const next = { ...current };
      if (value === "") delete next[key];
      else next[key] = Number(value);
      return next;
    });
    setPreview(null);
  }
  async function request(url: string) {
    if (!csv) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv, filename, mapping, ...(url.endsWith("/commit") && isOwner && assignTo ? { assignProfileId: assignTo } : {}) }),
      });
      const body = (await response.json().catch(() => null)) as Payload & {
        ok?: boolean;
        error?: string;
        batchId?: string;
        result?: { inserted?: number };
      };
      if (!response.ok || !body?.ok) throw new Error(body?.error || "Import is unavailable.");
      if (url.endsWith("/preview")) {
        setPreview(body);
        setMapping(body.mapping);
        setNotice("Preview ready. Review new, duplicate, and invalid rows before committing.");
      } else {
        const inserted = Number(body.result?.inserted ?? body.counts?.new ?? 0);
        const existing = Number(body.counts?.duplicate_existing ?? 0);
        const assignee = isOwner ? agents.find((a) => a.id === assignTo)?.name || null : "you";
        setCommitted({ batchId: String(body.batchId || ""), inserted, existing, assignee });
        setListName(filename.replace(/\.csv$/i, "").slice(0, 120) || "Imported leads");
        setListNotice("");
        setNotice(
          "Import committed: " + inserted + " new lead" + (inserted === 1 ? "" : "s") +
            (existing ? " + " + existing + " already in the CRM (kept as-is)" : "") +
            (assignee ? " assigned to " + assignee : " left unassigned") + ".",
        );
        setCsv("");
        setFilename("");
        setHeaders([]);
        setMapping({});
        setPreview(null);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  async function createDialList() {
    if (!committed?.batchId || busy) return;
    setBusy(true);
    setListNotice("");
    try {
      const response = await fetch("/api/command/dial-lists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: listName.trim() || "Imported leads",
          mode: listMode,
          importBatchId: committed.batchId,
          agentProfileIds: isOwner && assignTo ? [assignTo] : [],
        }),
      });
      const body = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; entryCount?: number } | null;
      if (!response.ok || !body?.ok) throw new Error(body?.error || "The dial list could not be created.");
      setListNotice(
        "Dial list ready: " + (body.entryCount || 0) + " leads in the " + MODE_LABEL[listMode] + ". Open the matching dialer to begin a " + (listMode === "manual" ? "manual click-to-dial workflow" : "calling workflow") + ".",
      );
      setCommitted(null);
    } catch (error) {
      setListNotice(error instanceof Error ? error.message : "The dial list could not be created.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section data-testid="csv-lead-import" className="rounded-lg border border-blue-400/25 bg-blue-500/[.045] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[.16em] text-[var(--primary)]">Lead import</p>
          <h2 className="mt-1 text-lg font-semibold text-[var(--text-primary)]">Import leads</h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            CSV, shared Google Sheet tab, or direct-mail PDF · CSV/Sheets max 5 MB / 10,000 rows · phone is required. Duplicates are never re-created.
          </p>
        </div>
        <label className="rounded-md border border-blue-400/35 px-3 py-2 text-xs font-bold text-[var(--primary)] hover:bg-blue-500/10">
          Choose CSV
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(e) => void pick(e.target.files?.[0] || null)}
          />
        </label>
      </div>
      <PdfLeadImport onReady={loadPdfReview} />
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs" data-testid="sheet-tab-import">
        <span className="font-semibold text-[var(--text-secondary)]">Or load a Google Sheet tab:</span>
        <input
          aria-label="Google Sheet link"
          value={sheetUrl}
          onChange={(e) => setSheetUrl(e.target.value)}
          placeholder="https://docs.google.com/spreadsheets/d/…"
          className="min-w-64 flex-1 rounded border border-[var(--border)] bg-[var(--surface-1)] px-2 py-1.5 text-[var(--text-primary)]"
        />
        <input
          aria-label="Sheet tab name"
          value={sheetTab}
          onChange={(e) => setSheetTab(e.target.value)}
          placeholder="Tab name"
          maxLength={100}
          className="w-40 rounded border border-[var(--border)] bg-[var(--surface-1)] px-2 py-1.5 text-[var(--text-primary)]"
        />
        <button
          type="button"
          disabled={busy || !sheetUrl.trim() || !sheetTab.trim()}
          onClick={() => void loadSheetTab()}
          className="rounded border border-blue-400/35 px-3 py-1.5 font-bold text-[var(--primary)] disabled:opacity-40"
        >
          Load tab
        </button>
        <span className="text-[10px] text-[var(--text-muted)]">Read-only: the CRM never writes. If it is not shared with the CRM service account, set Google Sheets to “Anyone with the link · Viewer”.</span>
      </div>
      {filename ? (
        <>
          <div className="mt-4 rounded border border-[var(--border)] bg-[var(--surface-2)] p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[var(--text-primary)]">Column mapping · {filename}</p>
              <span className="text-[10px] text-[var(--text-muted)]">Ignore any unused columns</span>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {fields.map((field) => (
                <label
                  key={field.key}
                  className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] items-center gap-2 text-xs"
                >
                  <span className="text-[var(--text-secondary)]">
                    {field.label}
                    {field.required ? <b className="ml-1 text-[var(--primary)]">*</b> : null}
                  </span>
                  <select
                    value={mapping[field.key] === undefined ? "" : String(mapping[field.key])}
                    onChange={(e) => setField(field.key, e.target.value)}
                    className="min-w-0 rounded border border-[var(--border)] bg-[var(--surface-1)] px-2 py-1 text-[var(--text-primary)]"
                  >
                    <option value="">Ignore</option>
                    {headers.map((header, index) => (
                      <option key={index} value={index}>
                        {header || "Column " + (index + 1)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
            <button
              type="button"
              disabled={busy || mapping.phone === undefined}
              onClick={() => void request("/api/command/import/csv/preview")}
              className="rounded border border-[var(--border)] px-3 py-1.5 font-semibold text-[var(--text-primary)] disabled:opacity-40"
            >
              {busy ? "Working…" : "Preview import"}
            </button>
            {isOwner ? <label className="flex items-center gap-2">
              <span>Assign to</span>
              <select
                aria-label="Assign imported leads to agent"
                value={assignTo}
                onChange={(e) => setAssignTo(e.target.value)}
                className="rounded border border-[var(--border)] bg-[var(--surface-1)] px-2 py-1.5 text-[var(--text-primary)]"
              >
                <option value="">Unassigned (owner pool)</option>
                {agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
              </select>
            </label> : <span className="font-medium text-[var(--text-secondary)]">Imported leads are assigned to you.</span>}
            {preview ? (
              <button
                type="button"
                disabled={busy || !(preview.counts.new + (preview.counts.duplicate_existing || 0))}
                onClick={() => void request("/api/command/import/csv/commit")}
                className="rounded bg-[var(--primary)] px-3 py-1.5 font-bold text-white disabled:opacity-40"
              >
                Commit {preview.counts.new} new{preview.counts.duplicate_existing ? " · include " + preview.counts.duplicate_existing + " existing" : ""}
              </button>
            ) : null}
          </div>
        </>
      ) : null}
      {preview ? (
        <div className="mt-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {Object.entries(preview.counts).map(([key, value]) => (
              <div
                key={key}
                className="rounded border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs"
              >
                <span className="block text-[var(--text-muted)]">{key.replace("_", " ")}</span>
                <strong className="text-[var(--text-primary)]">{value}</strong>
              </div>
            ))}
          </div>
          <div className="mt-3 max-h-44 overflow-auto rounded border border-[var(--border)]">
            <table className="w-full text-left text-xs">
              <thead className="text-[var(--text-muted)]">
                <tr>
                  <th className="p-2">Row</th>
                  <th>Name</th>
                  <th>Phone</th>
                  <th>Outcome</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((row) => (
                  <tr key={row.sourceRow} className="border-t border-[var(--border)]">
                    <td className="p-2">{row.sourceRow}</td>
                    <td>{row.lead ? [row.lead.firstName, row.lead.lastName].filter(Boolean).join(" ") : "—"}</td>
                    <td>{row.lead?.phoneE164 || row.error || "—"}</td>
                    <td>{row.outcome}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
      {notice ? (
        <p role="status" className="mt-3 text-xs font-medium text-[var(--warning)]">
          {notice}
        </p>
      ) : null}
      {committed && committed.inserted + committed.existing > 0 ? (
        <div className="mt-4 rounded border border-[var(--border-accent)] bg-[var(--surface-2)] p-3 text-xs">
          <p className="font-semibold text-[var(--text-primary)]">Create a dial list from this import</p>
          <p className="mt-1 text-[var(--text-secondary)]">
            {committed.inserted + committed.existing} lead{committed.inserted + committed.existing === 1 ? "" : "s"}
            {committed.existing ? " (" + committed.existing + " already in the CRM)" : ""}
            {committed.assignee ? " · visible to " + committed.assignee : " · owner only until assigned"}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              aria-label="Dial list name"
              value={listName}
              onChange={(e) => setListName(e.target.value)}
              maxLength={160}
              className="min-w-56 rounded border border-[var(--border)] bg-[var(--surface-1)] px-2 py-1.5 text-[var(--text-primary)]"
            />
            <select
              aria-label="Dialer for this list"
              value={listMode}
              onChange={(e) => setListMode(e.target.value as keyof typeof MODE_LABEL)}
              className="rounded border border-[var(--border)] bg-[var(--surface-1)] px-2 py-1.5 text-[var(--text-primary)]"
            >
              {(Object.keys(MODE_LABEL) as Array<keyof typeof MODE_LABEL>).filter((mode) => !directMail || mode === "manual").map((mode) => (
                <option key={mode} value={mode}>{MODE_LABEL[mode]}{mode === "manual" ? " · human click-to-dial" : ""}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy}
              onClick={() => void createDialList()}
              className="rounded bg-[var(--primary)] px-3 py-1.5 font-bold text-white disabled:opacity-40"
            >
              Create dial list
            </button>
          </div>
          {directMail ? <p className="mt-2 text-[10px] leading-4 text-amber-200">Direct-mail leads default to no autodial consent. They may be used only in a Manual Dialer list with a human acknowledgement; Power3 and AI dialers remain blocked until documented consent is added.</p> : null}
        </div>
      ) : null}
      {listNotice ? (
        <p role="status" className="mt-2 text-xs font-medium text-[var(--success)]">
          {listNotice}
        </p>
      ) : null}
    </section>
  );
}
