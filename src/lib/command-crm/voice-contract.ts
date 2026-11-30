export type VoiceAction = { action: 'snapshot' | 'start' | 'reserve' | 'preflight' | 'wrapup' | 'stop' | 'inbound.wrapup'; target?: string; lanes?: number; disposition?: string };
export type VoiceQueue = {id:string;name:string};
export type VoiceLane = {id:string;lane:number;status:'idle'|'reserved'|'wrap_up';leadId:string|null;expiresAt:string|null};
export type VoiceInbound = {id:string;status:'queued'|'ringing'|'in_progress'|'completed'|'missed'|'voicemail'|'failed'|'blocked';disposition:string|null;leadId:string|null};
export type VoiceSnapshot = {liveDialing:false;queues:VoiceQueue[];lanes:VoiceLane[];inbound:VoiceInbound[]};
export type VoiceTransition = {liveDialing:false;sessionId?:string;reserved?:true;empty?:true;retry?:true;stopped?:true;saved?:true;decision?:'blocked';reasons?:string[]};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const laneStatuses = new Set<VoiceLane['status']>(['idle','reserved','wrap_up']);
const inboundStatuses = new Set<VoiceInbound['status']>(['queued','ringing','in_progress','completed','missed','voicemail','failed','blocked']);
function record(value:unknown):Record<string,unknown>|null { return value && typeof value==='object' && !Array.isArray(value) ? value as Record<string,unknown> : null; }
function id(value:unknown):string|null { return typeof value==='string' && uuid.test(value) ? value : null; }
function optionalId(value:unknown):string|null|undefined { return value===null ? null : id(value) || undefined; }
function text(value:unknown,max=240):string|null { return typeof value==='string' && value.length<=max ? value : null; }
/** Reject malformed or live-capable RPC output before it reaches the browser. */
export function parseVoiceResult(action:VoiceAction,value:unknown):VoiceSnapshot|VoiceTransition|null {
 const raw=record(value); if(!raw || raw.liveDialing!==false) return null;
 if(action.action==='snapshot') {
  if(!Array.isArray(raw.queues)||!Array.isArray(raw.lanes)||!Array.isArray(raw.inbound)||raw.queues.length>100||raw.lanes.length>3||raw.inbound.length>200) return null;
  const queues:VoiceQueue[]=[]; for(const item of raw.queues){const row=record(item),queueId=id(row?.id),name=text(row?.name);if(!row||!queueId||name===null) return null;queues.push({id:queueId,name});}
  const lanes:VoiceLane[]=[]; for(const item of raw.lanes){const row=record(item),laneId=id(row?.id),leadId=optionalId(row?.leadId),expiresAt=row?.expiresAt===null?null:text(row?.expiresAt,64),status=typeof row?.status==='string'&&laneStatuses.has(row.status as VoiceLane['status'])?row.status as VoiceLane['status']:null;if(!row||!laneId||!Number.isInteger(row.lane)||Number(row.lane)<1||Number(row.lane)>3||leadId===undefined||expiresAt===null&&row.expiresAt!==null||!status)return null;lanes.push({id:laneId,lane:Number(row.lane),status,leadId,expiresAt});}
  const inbound:VoiceInbound[]=[]; for(const item of raw.inbound){const row=record(item),callId=id(row?.id),leadId=optionalId(row?.leadId),disposition=row?.disposition===null?null:text(row?.disposition,64),status=typeof row?.status==='string'&&inboundStatuses.has(row.status as VoiceInbound['status'])?row.status as VoiceInbound['status']:null;if(!row||!callId||!status||leadId===undefined||disposition===null&&row.disposition!==null)return null;inbound.push({id:callId,status,leadId,disposition});}
  return {liveDialing:false,queues,lanes,inbound};
 }
 const result:VoiceTransition={liveDialing:false};
 if(raw.sessionId!==undefined){const sessionId=id(raw.sessionId);if(!sessionId)return null;result.sessionId=sessionId;}
 for(const key of ['reserved','empty','retry','stopped','saved'] as const) { if(raw[key]===true) result[key]=true; else if(raw[key]!==undefined) return null; }
 if(raw.decision!==undefined){if(raw.decision!=='blocked')return null;result.decision='blocked';}
 if(raw.reasons!==undefined){if(!Array.isArray(raw.reasons)||raw.reasons.length>20||raw.reasons.some(reason=>typeof reason!=='string'||!/^[_A-Z0-9]{1,80}$/.test(reason)))return null;result.reasons=raw.reasons;}
 return Object.keys(result).length>1 ? result : null;
}
export function parseVoiceAction(input: unknown): VoiceAction | null {
 if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
 const v = input as Record<string, unknown>;
 if (!['snapshot','start','reserve','preflight','wrapup','stop','inbound.wrapup'].includes(String(v.action))) return null;
 if (v.action !== 'snapshot' && (typeof v.target !== 'string' || !uuid.test(v.target))) return null;
 if (v.action === 'start' && (!Number.isInteger(v.lanes) || Number(v.lanes)<1 || Number(v.lanes)>3)) return null;
 if (['wrapup','inbound.wrapup'].includes(String(v.action)) && !['reviewed','callback','do_not_call','not_interested'].includes(String(v.disposition))) return null;
 return {action:v.action as VoiceAction['action'], ...(typeof v.target==='string'?{target:v.target}:{}), ...(v.action==='start'?{lanes:Number(v.lanes)}:{}), ...(['wrapup','inbound.wrapup'].includes(String(v.action))?{disposition:String(v.disposition)}:{})};
}
export async function executeVoiceAction(identity: {userId:string; agencyId:string; workspaceId:string | null}, action: VoiceAction, rpc: (args: Record<string, unknown>) => PromiseLike<{data:unknown; error:unknown}>):Promise<VoiceSnapshot|VoiceTransition> {
 if (!identity.workspaceId) throw new Error('Voice workspace unavailable');
 const result = await rpc({p_user:identity.userId,p_agency:identity.agencyId,p_workspace:identity.workspaceId,p_action:action.action,p_target:action.target ?? null,p_lanes:action.lanes ?? 1,p_disposition:action.disposition ?? null});
 if (result.error) throw new Error('Voice transition unavailable');
 const parsed=parseVoiceResult(action,result.data);
 if(!parsed) throw new Error('Voice transition unavailable');
 return parsed;
}
