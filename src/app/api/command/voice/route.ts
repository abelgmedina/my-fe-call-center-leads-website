import { NextResponse } from 'next/server';
import { CommandAuthError, requireCommandIdentity } from '@/lib/command-crm/auth';
import { getCommandAdminClient } from '@/lib/command-crm/supabase';
import { executeVoiceAction, parseVoiceAction } from '@/lib/command-crm/voice-contract';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const headers = {'Cache-Control':'no-store'};
export async function POST(request: Request) {
 try {
  const identity = await requireCommandIdentity();
  const raw = await request.text();
  if (raw.length>2048) return NextResponse.json({ok:false,error:'Request too large.'},{status:413,headers});
  let body:unknown; try { body=JSON.parse(raw); } catch { body=null; }
  const action=parseVoiceAction(body);
  if (!action) return NextResponse.json({ok:false,error:'Invalid voice action.'},{status:400,headers});
  const client=getCommandAdminClient();
  if (!client) throw new CommandAuthError('CONFIGURATION');
  const result=await executeVoiceAction(identity,action,args=>client.rpc('command_voice_action',args));
  return NextResponse.json({ok:true,result,liveDialing:false},{headers});
 } catch(error) {
  const status=error instanceof CommandAuthError && error.code==='UNAUTHENTICATED'?401:error instanceof CommandAuthError && error.code==='FORBIDDEN'?403:503;
  return NextResponse.json({ok:false,error:'Durable voice is unavailable or this transition is not permitted. No call was placed.'},{status,headers});
 }
}
