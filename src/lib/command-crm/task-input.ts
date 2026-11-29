export const isCommandId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export type TaskInput = { leadId: string; action: 'create'; title: string; dueAt: string } | { leadId: string; action: 'complete' | 'cancel'; taskId: string };
export function parseTaskInput(value: unknown): TaskInput | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (!isCommandId(row.leadId)) return null;
  if ((row.action === 'complete' || row.action === 'cancel') && isCommandId(row.taskId)) return {leadId:row.leadId,action:row.action,taskId:row.taskId};
  if (row.action !== 'create' || typeof row.title !== 'string' || !row.title.trim() || row.title.trim().length > 160 || typeof row.dueAt !== 'string' || row.dueAt.length > 40 || !/(Z|[+-][0-9]{2}:[0-9]{2})$/.test(row.dueAt) || !Number.isFinite(Date.parse(row.dueAt))) return null;
  return {leadId:row.leadId,action:'create',title:row.title.trim(),dueAt:new Date(row.dueAt).toISOString()};
}
