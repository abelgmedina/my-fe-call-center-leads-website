/**
 * Read-only Google Sheet tab → CSV text for the existing CSV import pipeline
 * (mapping, dedupe, commit, dial list). Pure helpers; the route does the read.
 * Nothing here ever writes to a sheet.
 */
export const SHEET_TAB_MAX_ROWS = 10_000;
export const SHEET_TAB_COLUMNS = 'A1:AZ';
export const SOURCE_TAB_HEADER = 'Source Tab';

export type SheetTabRef = { spreadsheetId: string; tab: string };

const SPREADSHEET_ID = /^[A-Za-z0-9_-]{20,128}$/;

/** Accepts a docs.google.com spreadsheet URL or a bare spreadsheet ID. */
export function parseSpreadsheetId(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const value = input.trim();
  if (!value || value.length > 2048) return null;
  if (SPREADSHEET_ID.test(value)) return value;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com') return null;
  const match = url.pathname.match(/^\/spreadsheets\/d\/([A-Za-z0-9_-]+)/);
  return match && SPREADSHEET_ID.test(match[1]) ? match[1] : null;
}

/** Tab names: 1–100 visible characters; no control characters. */
export function validTabName(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const tab = input.trim();
  if (!tab || tab.length > 100 || /[\u0000-\u001f\u007f]/.test(tab)) return null;
  return tab;
}

export function parseSheetTabRef(body: unknown): SheetTabRef | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  const spreadsheetId = parseSpreadsheetId(record.url ?? record.spreadsheetId);
  const tab = validTabName(record.tab);
  return spreadsheetId && tab ? { spreadsheetId, tab } : null;
}

/** A1 range for a whole tab, quoting the tab name the way Sheets requires. */
export function sheetTabRange(tab: string, maxRows = SHEET_TAB_MAX_ROWS) {
  return `'${tab.replace(/'/g, "''")}'!${SHEET_TAB_COLUMNS}${maxRows + 1}`;
}

function csvCell(value: unknown) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Turns Sheets API `values` (header row first) into CSV text. Adds a
 * "Source Tab" column holding the tab name unless the sheet already has one,
 * so every imported lead remembers which tab it came from.
 */
export function sheetValuesToCsv(values: unknown, tab: string): { csv: string; rows: number } {
  if (!Array.isArray(values) || values.length < 2) throw new Error('SHEET_TAB_EMPTY');
  const rows = values
    .filter((row): row is unknown[] => Array.isArray(row))
    .slice(0, SHEET_TAB_MAX_ROWS + 1)
    .map((row) => row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))));
  const header = rows[0];
  if (!header.some((cell) => cell.trim())) throw new Error('SHEET_TAB_NO_HEADER');
  const hasSourceTab = header.some((cell) => cell.trim().toLowerCase().replace(/[._-]+/g, ' ') === 'source tab');
  const width = header.length;
  const lines = rows.map((row, index) => {
    const padded = Array.from({ length: width }, (_, i) => row[i] ?? '');
    if (!hasSourceTab) padded.push(index === 0 ? SOURCE_TAB_HEADER : tab);
    return padded.map(csvCell).join(',');
  });
  const dataRows = rows.length - 1;
  if (dataRows < 1) throw new Error('SHEET_TAB_EMPTY');
  return { csv: lines.join('\n'), rows: dataRows };
}

/**
 * Parses the CSV export of a sheet that is shared "anyone with the link"
 * (fallback when no hosted service account is configured).
 */
export function publicSheetCsvUrl(ref: SheetTabRef) {
  return `https://docs.google.com/spreadsheets/d/${ref.spreadsheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(ref.tab)}`;
}
