export type VoiceAction = { action: 'snapshot' | 'start' | 'reserve' | 'preflight' | 'wrapup' | 'stop' | 'inbound.wrapup'; target?: string; lanes?: number; disposition?: string };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function parseVoiceAction(input: unknown): VoiceAction | null {
 if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
 const v = input as Record<string, unknown>;
 if (!['snapshot','start','reserve','preflight','wrapup','stop','inbound.wrapup'].includes(String(v.action))) return null;
 if (v.action !== 'snapshot' && (typeof v.target !== 'string' || !uuid.test(v.target))) return null;
 if (v.action === 'start' && (!Number.isInteger(v.lanes) || Number(v.lanes)<1 || Number(v.lanes)>3)) return null;
 if (['wrapup','inbound.wrapup'].includes(String(v.action)) && !['reviewed','callback','do_not_call','not_interested'].includes(String(v.disposition))) return null;
 return {action:v.action as VoiceAction['action'], ...(typeof v.target==='string'?{target:v.target}:{}), ...(v.action==='start'?{lanes:Number(v.lanes)}:{}), ...(['wrapup','inbound.wrapup'].includes(String(v.action))?{disposition:String(v.disposition)}:{})};
}
export async function executeVoiceAction(identity: {userId:string; agencyId:string; workspaceId:string | null}, action: VoiceAction, rpc: (args: Record<string, unknown>) => PromiseLike<{data:unknown; error:unknown}>) {
 if (!identity.workspaceId) throw new Error('Voice workspace unavailable');
 const result = await rpc({p_user:identity.userId,p_agency:identity.agencyId,p_workspace:identity.workspaceId,p_action:action.action,p_target:action.target ?? null,p_lanes:action.lanes ?? 1,p_disposition:action.disposition ?? null});
 if (result.error) throw new Error('Voice transition unavailable');
 return result.data;
}
