export const GOOGLE_SHEET_URL_MAX_LENGTH = 2048;

/**
 * Accepts only a canonical Google Sheets document URL. This is deliberately
 * narrower than a generic Google URL because it becomes an iframe source.
 */
export function normalizeGoogleSheetUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const input = value.trim();
  if (!input || input.length > GOOGLE_SHEET_URL_MAX_LENGTH) return null;
  try {
    const url = new URL(input);
    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'docs.google.com' ||
      url.port ||
      url.username ||
      url.password ||
      !/^\/spreadsheets\/(?:u\/\d+\/)?d\/[A-Za-z0-9_-]+(?:\/.*)?$/.test(url.pathname)
    ) return null;
    // Fragments are not required to open the document and can change embedded
    // navigation; retain only the validated origin, path, and query.
    return url.origin + url.pathname + url.search;
  } catch {
    return null;
  }
}

/** Google Sheets accepts rm=minimal for a less chrome-heavy embedded view. */
export function googleSheetEmbedUrl(value: string): string {
  const normalized = normalizeGoogleSheetUrl(value);
  if (!normalized) throw new Error('Invalid Google Sheet URL.');
  const url = new URL(normalized);
  url.searchParams.set('rm', 'minimal');
  return url.toString();
}
