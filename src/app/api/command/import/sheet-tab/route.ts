import { NextResponse } from 'next/server';
import { CommandAuthError, requireCommandIdentity, requireCommandImportIdentity } from '@/lib/command-crm/auth';
import { parseCsv } from '@/lib/command-crm/csv-import';
import { parseSheetTabRef, publicSheetCsvUrl, sheetTabRange, sheetValuesToCsv, SHEET_TAB_MAX_ROWS, SOURCE_TAB_HEADER } from '@/lib/command-crm/sheet-source';
import { hostedSheetsConfiguration, isHostedSheetsError, sheetsJson } from '@/lib/hosted-sheets';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const headers = { 'Cache-Control': 'no-store' };
const MAX_BYTES = 5 * 1024 * 1024;

function fail(status: number, error: string) {
  return NextResponse.json({ ok: false, error }, { status, headers });
}

async function readPublicCsv(url: string, tab: string) {
  const response = await fetch(url, { method: 'GET', redirect: 'follow', cache: 'no-store', signal: AbortSignal.timeout(15_000) });
  const type = response.headers.get('content-type') || '';
  if (!response.ok || !/text\/csv|text\/plain/.test(type)) throw new Error('SHEET_NOT_SHARED');
  const text = await response.text();
  if (text.length > MAX_BYTES) throw new Error('SHEET_TOO_LARGE');
  const rows = parseCsv(text).slice(0, SHEET_TAB_MAX_ROWS + 1);
  return sheetValuesToCsv(rows, tab);
}

/**
 * Agent-safe, read-only: loads one Google Sheet tab and returns it as CSV text
 * so the existing CSV preview → commit → dial list flow handles mapping and
 * dedupe. This route never writes to the sheet.
 */
export async function POST(request: Request) {
  try {
    const ref = parseSheetTabRef(await request.json().catch(() => null));
    if (!ref) return fail(400, 'Enter a Google Sheet link and the tab name.');
    requireCommandImportIdentity(await requireCommandIdentity());

    let result: { csv: string; rows: number };
    let via: 'service_account' | 'shared_link';
    if (hostedSheetsConfiguration().configured) {
      const response = await sheetsJson(['sheets', 'get', ref.spreadsheetId, sheetTabRange(ref.tab)], { account: 'hosted-command-import' });
      result = sheetValuesToCsv(response.values || [], ref.tab);
      via = 'service_account';
    } else {
      result = await readPublicCsv(publicSheetCsvUrl(ref), ref.tab);
      via = 'shared_link';
    }
    if (result.csv.length > MAX_BYTES) return fail(413, 'That tab is larger than 5 MB.');
    return NextResponse.json({ ok: true, csv: result.csv, rows: result.rows, filename: `${ref.tab}.csv`, sourceTabColumn: SOURCE_TAB_HEADER, via }, { headers });
  } catch (error) {
    if (error instanceof CommandAuthError) return fail(error.code === 'UNAUTHENTICATED' ? 401 : error.code === 'FORBIDDEN' ? 403 : 503, 'Sheet import is unavailable.');
    if (isHostedSheetsError(error)) return fail(502, 'That sheet tab could not be read. Check the link, the tab name, and that the sheet is shared with the CRM.');
    const code = error instanceof Error ? error.message : '';
    if (code === 'SHEET_TAB_EMPTY' || code === 'SHEET_TAB_NO_HEADER') return fail(422, 'That tab has no header row or no leads.');
    if (code === 'SHEET_TOO_LARGE') return fail(413, 'That tab is larger than 5 MB.');
    return fail(502, 'That sheet tab could not be read. Share it as "anyone with the link can view", or ask for the CRM service account to be added.');
  }
}
