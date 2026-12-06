export type PdfLeadField = "fullName" | "phone" | "address" | "city" | "state" | "zip" | "dob" | "age" | "beneficiary" | "coverage";
export type PdfLeadDraft = {
  id: string;
  page: number;
  fields: Record<PdfLeadField, string>;
  lowConfidence: PdfLeadField[];
  sourceText: string;
};

const emptyFields = (): Record<PdfLeadField, string> => ({
  fullName: "", phone: "", address: "", city: "", state: "", zip: "", dob: "", age: "", beneficiary: "", coverage: "",
});
const clean = (value: string) => value.replace(/\s+/g, " ").trim().slice(0, 240);
const capture = (text: string, labels: string[]) => {
  const label = labels.join("|");
  const match = text.match(new RegExp(`(?:^|\\n)\\s*(?:${label})\\s*[:#-]\\s*([^\\n]{1,240})`, "im"));
  return clean(match?.[1] || "");
};

/**
 * Deterministic, local-only form parser. It deliberately returns drafts rather
 * than writing contacts so an agent always reviews uncertain handwriting/OCR.
 */
export function parsePdfLeadText(text: string, page: number): PdfLeadDraft {
  const fields = emptyFields();
  const normalized = text.replace(/\r/g, "").replace(/[|]/g, " ");
  fields.fullName = capture(normalized, ["full\\s*name", "name", "applicant"]);
  fields.phone = capture(normalized, ["phone", "telephone", "cell", "mobile"])
    || (normalized.match(/(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}/)?.[0] || "");
  fields.address = capture(normalized, ["address", "street(?:\\s*address)?"]);
  fields.city = capture(normalized, ["city", "town"]);
  fields.state = capture(normalized, ["state"]).toUpperCase();
  fields.zip = capture(normalized, ["zip(?:\\s*code)?", "postal(?:\\s*code)?"]);
  fields.dob = capture(normalized, ["d\\.?o\\.?b\\.?", "date\\s*of\\s*birth", "birth\\s*date"]);
  fields.age = capture(normalized, ["age"]);
  fields.beneficiary = capture(normalized, ["beneficiary", "beneficiary\\s*name"]);
  fields.coverage = capture(normalized, ["coverage(?:\\s*(?:wanted|amount))?", "face\\s*amount", "benefit\\s*amount"]);

  // A common unlabelled address line is still useful, but remains highlighted.
  if (!fields.zip) fields.zip = normalized.match(/\b\d{5}(?:-\d{4})?\b/)?.[0] || "";
  if (!fields.state) fields.state = normalized.match(/\b(AL|AK|AZ|AR|CA|CO|CT|DC|DE|FL|GA|HI|IA|ID|IL|IN|KS|KY|LA|MA|MD|ME|MI|MN|MO|MS|MT|NC|ND|NE|NH|NJ|NM|NV|NY|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VA|VT|WA|WI|WV|WY)\b/i)?.[1]?.toUpperCase() || "";
  if (!fields.city && fields.state) {
    const city = normalized.match(new RegExp(`([A-Za-z .'-]{2,60}),\\s*${fields.state}\\s*${fields.zip ? fields.zip.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : "\\d{5}"}`, "i"));
    fields.city = clean(city?.[1] || "");
  }

  const lowConfidence = (Object.keys(fields) as PdfLeadField[]).filter((key) => {
    const value = fields[key];
    if (!value) return key !== "beneficiary" && key !== "coverage";
    if (key === "phone") return !/\d{10}/.test(value.replace(/\D/g, ""));
    if (key === "state") return !/^[A-Z]{2}$/.test(value);
    if (key === "zip") return !/^\d{5}(?:-\d{4})?$/.test(value);
    if (key === "age") return !/^\d{1,3}$/.test(value);
    return false;
  });
  return { id: `pdf-${page}-${Math.random().toString(36).slice(2, 8)}`, page, fields, lowConfidence, sourceText: normalized.slice(0, 4000) };
}

export function draftsToCsv(drafts: PdfLeadDraft[], filename: string) {
  const headers = ["Full name", "Phone", "Address", "City", "State", "ZIP", "Date of birth", "Age", "Beneficiary", "Coverage wanted", "Source"];
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const source = `Direct mail · ${filename}`;
  const rows = drafts.map((draft) => [
    draft.fields.fullName, draft.fields.phone, draft.fields.address, draft.fields.city, draft.fields.state,
    draft.fields.zip, draft.fields.dob, draft.fields.age, draft.fields.beneficiary, draft.fields.coverage, source,
  ].map(escape).join(","));
  return [headers.map(escape).join(","), ...rows].join("\n");
}
