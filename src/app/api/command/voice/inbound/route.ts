import {NextResponse} from 'next/server';
import {getCommandAdminClient} from '@/lib/command-crm/supabase';
import {inboundConfig,InboundError,receiveInbound} from '@/lib/command-crm/voice-inbound';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function POST(request:Request){
 try{
  const client=getCommandAdminClient();
  if(!client)throw new InboundError(503);
  await receiveInbound(request,inboundConfig(process.env),args=>client.rpc('command_voice_receive_inbound',args));
  // A status callback acknowledgment only: never TwiML answering/dialing instructions.
  return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
 }catch(error){return NextResponse.json({ok:false,error:'Inbound callback unavailable or rejected.'},{status:error instanceof InboundError?error.status:503,headers:{'Cache-Control':'no-store'}});}
}
