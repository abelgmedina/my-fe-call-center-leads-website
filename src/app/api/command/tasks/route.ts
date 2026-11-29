import { NextResponse } from 'next/server';
import { CommandAuthError, requireCommandIdentity } from '@/lib/command-crm/auth';
import { createCommandServerClient } from '@/lib/command-crm/supabase';
import { isCommandId, parseTaskInput } from '@/lib/command-crm/task-input';
export const dynamic = 'force-dynamic';
const reply = (data: unknown, status = 200) => NextResponse.json(data, {status,headers:{'Cache-Control':'no-store'}});
async function context(leadId: string) {
  const identity = await requireCommandIdentity();
  const client = await createCommandServerClient();
  if (!client) throw new CommandAuthError('CONFIGURATION');
  // Visitor reads enforce RLS; the mutation RPC rechecks scope under row locks.
  const {data,error} = await client.from('command_lead_assignments').select('contact_id').eq('agency_id',identity.agencyId).eq('workspace_id',identity.workspaceId).eq('contact_id',leadId).maybeSingle();
  if (error) throw new Error('Task access unavailable');
  if (!data) throw new CommandAuthError('FORBIDDEN');
  return {identity,client};
}
function failure(error: unknown) {
  const status = error instanceof CommandAuthError ? error.code === 'UNAUTHENTICATED' ? 401 : error.code === 'FORBIDDEN' ? 403 : 503 : 503;
  return reply({ok:false,error:'Tasks are unavailable for this account or record.'},status);
}
export async function GET(request: Request) {
  const leadId = new URL(request.url).searchParams.get('leadId');
  if (!isCommandId(leadId)) return reply({ok:false,error:'Invalid lead.'},400);
  try {
    const {identity,client} = await context(leadId);
    const {data,error} = await client.from('follow_up_tasks').select('id,title,due_at,status').eq('workspace_id',identity.workspaceId).eq('contact_id',leadId).order('due_at',{ascending:true}).limit(100);
    if (error) throw error;
    return reply({ok:true,tasks:data});
  } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  if (request.headers.get('origin') && request.headers.get('origin') !== new URL(request.url).origin) return reply({ok:false,error:'Invalid origin.'},403);
  const raw = await request.text();
  if (raw.length > 4096) return reply({ok:false,error:'Request too large.'},413);
  let body: unknown; try { body = JSON.parse(raw); } catch { return reply({ok:false,error:'Invalid task.'},400); }
  const input = parseTaskInput(body);
  if (!input) return reply({ok:false,error:'Invalid task.'},400);
  try {
    const {identity,client} = await context(input.leadId);
    const {data,error} = await client.rpc('command_task_mutate', {p_workspace_id:identity.workspaceId,p_contact_id:input.leadId,p_action:input.action,p_title:input.action==='create'?input.title:null,p_due_at:input.action==='create'?input.dueAt:null,p_task_id:input.action==='create'?null:input.taskId});
    if (error) throw error;
    if (!data) return reply({ok:false,error:'Task changed or access was revoked. Refresh and retry.'},409);
    return reply({ok:true,taskId:data});
  } catch (error) { return failure(error); }
}
