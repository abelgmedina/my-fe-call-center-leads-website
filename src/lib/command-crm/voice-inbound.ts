import twilio from 'twilio';
export type InboundConfig = {callbackUrl:string;accountSid:string;authToken:string;agencyId:string;workspaceId:string;queueId:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function inboundConfig(env:Record<string,string|undefined>):InboundConfig|null {
 if(env.VERCEL_ENV!=='preview'||env.UPLINE_COMMAND_SUPABASE_ENABLED!=='true'||env.UPLINE_COMMAND_VOICE_CALLBACK_ENABLED!=='true')return null;
 const callbackUrl=env.UPLINE_COMMAND_VOICE_CALLBACK_URL,accountSid=env.UPLINE_COMMAND_VOICE_ACCOUNT_SID,authToken=env.UPLINE_COMMAND_VOICE_AUTH_TOKEN;
 const agencyId=env.UPLINE_COMMAND_VOICE_AGENCY_ID,workspaceId=env.UPLINE_COMMAND_VOICE_WORKSPACE_ID,queueId=env.UPLINE_COMMAND_VOICE_QUEUE_ID;
 if(!callbackUrl||!accountSid||!authToken||!agencyId||!workspaceId||!queueId||!/^AC[0-9a-f]{32}$/i.test(accountSid)||![agencyId,workspaceId,queueId].every(v=>uuid.test(v)))return null;
 try {const url=new URL(callbackUrl);if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/api/command/voice/inbound')return null;}catch{return null;}
 return {callbackUrl,accountSid,authToken,agencyId,workspaceId,queueId};
}
export class InboundError extends Error {constructor(public status:number){super('Inbound callback rejected');}}
export async function receiveInbound(request:Request,config:InboundConfig|null,rpc:(args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown}>) {
 if(!config)throw new InboundError(503);
 if(request.url!==config.callbackUrl)throw new InboundError(403);
 if(!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))throw new InboundError(415);
 const raw=await request.text();if(raw.length>8192)throw new InboundError(413);
 const form=new URLSearchParams(raw),params:Record<string,string>={};
 for(const [key,value] of form){if(Object.hasOwn(params,key))throw new InboundError(400);params[key]=value;}
 const signature=request.headers.get('x-twilio-signature');
 if(!signature||!twilio.validateRequest(config.authToken,signature,config.callbackUrl,params))throw new InboundError(403);
 if(params.AccountSid!==config.accountSid||params.Direction!=='inbound'||!/^CA[0-9a-f]{32}$/i.test(params.CallSid||''))throw new InboundError(400);
 const phone=params.From?.replace(/[ ()-]/g,'');
 if(!phone||!/^\+[1-9][0-9]{7,14}$/.test(phone))throw new InboundError(400);
 const statuses:Record<string,string>={queued:'queued',ringing:'ringing','in-progress':'in_progress',completed:'completed','no-answer':'missed',busy:'missed',failed:'failed',canceled:'failed'};
 const status=statuses[params.CallStatus];if(!status)throw new InboundError(400);
 const result=await rpc({p_agency:config.agencyId,p_workspace:config.workspaceId,p_queue:config.queueId,p_sid:params.CallSid,p_phone:phone,p_status:status});
 if(result.error)throw new InboundError(503);
 return result.data;
}
