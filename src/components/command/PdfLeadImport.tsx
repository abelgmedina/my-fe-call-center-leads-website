"use client";

import Image from "next/image";
import { useState } from "react";
import { draftsToCsv, parsePdfLeadText, type PdfLeadDraft, type PdfLeadField } from "@/lib/command-crm/pdf-lead-import";

type PageDraft = PdfLeadDraft & { filename: string; thumbnail?: string; extraction: "text" | "ocr" };
const fields: Array<[PdfLeadField, string]> = [
  ["fullName", "Name"], ["phone", "Phone"], ["address", "Address"], ["city", "City"], ["state", "State"], ["zip", "ZIP"],
  ["dob", "DOB"], ["age", "Age"], ["beneficiary", "Beneficiary"], ["coverage", "Coverage"],
];

/** Local PDF reader. Files stay in the browser until the reviewed CSV commit. */
export function PdfLeadImport({ onReady }: { onReady: (csv: string, filename: string) => void }) {
  const [drafts, setDrafts] = useState<PageDraft[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function read(files: FileList | null) {
    const selected = Array.from(files || []).filter((file) => file.type === "application/pdf" || /\.pdf$/i.test(file.name));
    if (!selected.length || busy) return;
    if (selected.some((file) => file.size > 15 * 1024 * 1024)) { setNotice("PDF files are limited to 15 MB each."); return; }
    if (selected.length > 10) { setNotice("Choose up to 10 PDFs at a time."); return; }
    setBusy(true); setNotice("");
    try {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      // Bundled worker: extraction stays in-browser and does not need a server
      // endpoint or a third-party document upload.
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
      const next: PageDraft[] = [];
      for (const file of selected) {
        const pdfDocument = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
        if (pdfDocument.numPages > 50) throw new Error(`${file.name} has more than 50 pages.`);
        for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber += 1) {
          const page = await pdfDocument.getPage(pageNumber);
          const textContent = await page.getTextContent();
          let text = textContent.items.map((item: unknown) => (typeof item === "object" && item && "str" in item ? String(item.str) : "")).join(" ");
          let extraction: "text" | "ocr" = "text";
          const viewport = page.getViewport({ scale: 0.5 });
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.floor(viewport.width)); canvas.height = Math.max(1, Math.floor(viewport.height));
          const context = canvas.getContext("2d");
          if (context) await page.render({ canvas, canvasContext: context, viewport }).promise;
          const thumbnail = context ? canvas.toDataURL("image/jpeg", 0.7) : undefined;
          if (text.replace(/\s/g, "").length < 25 && context) {
            const tesseract = await import("tesseract.js");
            const result = await tesseract.recognize(canvas, "eng", { logger: () => undefined });
            text = result.data.text; extraction = "ocr";
          }
          const draft = parsePdfLeadText(text, pageNumber);
          next.push({ ...draft, filename: file.name, thumbnail, extraction });
        }
      }
      setDrafts((current) => [...current, ...next]);
      setNotice(`${next.length} page${next.length === 1 ? "" : "s"} read locally. Review every highlighted field before importing.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Those PDFs could not be read.");
    } finally { setBusy(false); }
  }

  function update(id: string, field: PdfLeadField, value: string) {
    setDrafts((current) => current.map((draft) => draft.id !== id ? draft : {
      ...draft, fields: { ...draft.fields, [field]: value }, lowConfidence: draft.lowConfidence.filter((key) => key !== field),
    }));
  }
  function remove(id: string) { setDrafts((current) => current.filter((draft) => draft.id !== id)); }
  function prepare() {
    if (!drafts.length) return;
    const filename = drafts.length === 1 ? drafts[0].filename : "direct-mail-pdf-import.pdf";
    onReady(draftsToCsv(drafts, filename), filename);
    setNotice("PDF review is ready for the normal import preview. Direct-mail leads have no autodial consent and are limited to a Manual Dialer list until consent is documented.");
  }

  return <div className="mt-3 rounded border border-[var(--border)] bg-[var(--surface-2)] p-3" data-testid="pdf-lead-import">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><p className="text-xs font-semibold text-[var(--text-primary)]">Direct-mail PDF import</p><p className="mt-1 text-[10px] leading-4 text-[var(--text-muted)]">Text PDFs are read locally. Scanned/handwritten pages use free browser OCR; review every result. No AI provider or paid API is used.</p></div>
      <label className="rounded border border-blue-400/35 px-3 py-2 text-xs font-bold text-[var(--primary)] hover:bg-blue-500/10">Choose PDF(s)<input className="sr-only" type="file" accept="application/pdf,.pdf" multiple onChange={(event) => void read(event.target.files)} /></label>
    </div>
    {busy ? <p role="status" className="mt-2 text-xs text-[var(--text-secondary)]">Reading pages locally…</p> : null}
    {drafts.length ? <div className="mt-3 space-y-3">{drafts.map((draft) => <div key={draft.id} className="grid gap-3 rounded border border-[var(--border)] p-2 sm:grid-cols-[112px_minmax(0,1fr)]">
      <div className="space-y-1">{draft.thumbnail ? <Image src={draft.thumbnail} alt={`Page ${draft.page} preview`} width={112} height={144} unoptimized className="max-h-36 w-full rounded object-contain" /> : <div className="grid h-24 place-items-center rounded bg-[var(--surface-1)] text-[10px]">Page {draft.page}</div>}<p className="truncate text-[10px] text-[var(--text-muted)]">{draft.filename} · p{draft.page} · {draft.extraction === "ocr" ? "OCR" : "text"}</p></div>
      <div><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{fields.map(([field, label]) => <label key={field} className="text-[10px] font-semibold text-[var(--text-muted)]">{label}<input value={draft.fields[field]} onChange={(event) => update(draft.id, field, event.target.value)} className={`mt-1 w-full rounded border bg-[var(--surface-1)] px-2 py-1.5 text-xs text-[var(--text-primary)] ${draft.lowConfidence.includes(field) ? "border-amber-400" : "border-[var(--border)]"}`} /></label>)}</div><button type="button" onClick={() => remove(draft.id)} className="mt-2 text-[10px] font-semibold text-[var(--danger)]">Remove page</button></div>
    </div>)}</div> : null}
    {drafts.length ? <button type="button" disabled={busy} onClick={prepare} className="mt-3 rounded bg-[var(--primary)] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">Use reviewed PDF leads</button> : null}
    {notice ? <p role="status" className="mt-2 text-xs text-[var(--warning)]">{notice}</p> : null}
  </div>;
}
