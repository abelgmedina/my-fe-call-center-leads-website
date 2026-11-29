type Content = Record<string, unknown>;
export function isPublishedContent(row: Content, now = Date.now()) {
  const published = typeof row.published_at === 'string' ? Date.parse(row.published_at) : NaN;
  return !row.archived_at && Number.isFinite(published) && published <= now;
}
export function canReadAnnouncement(row: Content, role: string, now = Date.now()) {
  if (row.archived_at) return false;
  return role === 'owner' || (isPublishedContent(row, now) && (!row.audience_role || row.audience_role === role));
}
export function canReadResource(row: Content, role: string, assigned: ReadonlySet<string>, now = Date.now()) {
  if (row.archived_at) return false;
  return role === 'owner' || (isPublishedContent(row, now) && (row.visibility === 'agency' || (row.visibility === 'assigned' && assigned.has(String(row.id)))));
}
