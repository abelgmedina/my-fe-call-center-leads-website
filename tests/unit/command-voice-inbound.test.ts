import test from 'node:test';
import assert from 'node:assert/strict';
import twilio from 'twilio';
import {inboundConfig,receiveInbound,InboundError,type InboundConfig} from '../../src/lib/command-crm/voice-inbound';
const config:InboundConfig={callbackUrl:'https://isolated-preview.example/api/command/voice/inbound',accountSid:'AC'+'1'.repeat(32),authToken:'fictional-test-token',agencyId:'00000000-0000-4000-8000-000000000001',workspaceId:'00000000-0000-4000-8000-000000000002',queueId:'00000000-0000-4000-8000-000000000003'};
const params={AccountSid:config.accountSid,CallSid:'CA'+'2'.repeat(32),Direction:'inbound',From:'+1 (202) 555-0100',CallStatus:'completed'};
function request(values=params,signature?:string,url=config.callbackUrl){return new Request(url,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded','x-twilio-signature':signature??twilio.getExpectedTwilioSignature(config.authToken,config.callbackUrl,values)},body:new URLSearchParams(values)});}
test('inbound requires dedicated Preview configuration, never generic Twilio secrets',()=>{
 assert.equal(inboundConfig({VERCEL_ENV:'preview',TWILIO_AUTH_TOKEN:'ignored'}),null);
 const env={VERCEL_ENV:'preview',UPLINE_COMMAND_SUPABASE_ENABLED:'true',UPLINE_COMMAND_VOICE_CALLBACK_ENABLED:'true',UPLINE_COMMAND_VOICE_CALLBACK_URL:config.callbackUrl,UPLINE_COMMAND_VOICE_ACCOUNT_SID:config.accountSid,UPLINE_COMMAND_VOICE_AUTH_TOKEN:config.authToken,UPLINE_COMMAND_VOICE_AGENCY_ID:config.agencyId,UPLINE_COMMAND_VOICE_WORKSPACE_ID:config.workspaceId,UPLINE_COMMAND_VOICE_QUEUE_ID:config.queueId};
 assert.deepEqual(inboundConfig(env),config);assert.equal(inboundConfig({...env,VERCEL_ENV:'production'}),null);
 assert.equal(inboundConfig({...env,UPLINE_COMMAND_VOICE_CALLBACK_URL:'http://invalid.test/api/command/voice/inbound'}),null);
});
test('signed callback normalizes and submits only scoped allowlisted fields',async()=>{
 let args:Record<string,unknown>={};
 await receiveInbound(request(),config,async v=>{args=v;return {data:'id',error:null};});
 assert.deepEqual(args,{p_agency:config.agencyId,p_workspace:config.workspaceId,p_queue:config.queueId,p_sid:params.CallSid,p_phone:'+12025550100',p_status:'completed'});
});
test('invalid signature, scope, direction, number and replay host never reach RPC',async()=>{
 let calls=0;const rpc=async()=>{calls++;return {data:null,error:null};};
 for(const r of [request(params,'invalid'),request({...params,AccountSid:'AC'+'9'.repeat(32)}),request({...params,Direction:'outbound-api'}),request({...params,From:'anonymous'}),request({...params,CallStatus:'invented'}),request(params,undefined,'https://other.example/api/command/voice/inbound')])await assert.rejects(receiveInbound(r,config,rpc),InboundError);
 await assert.rejects(receiveInbound(request(),null,rpc),InboundError);assert.equal(calls,0);
});
test('duplicate event deliveries use same canonical provider SID and DB errors fail closed',async()=>{
 const ids:string[]=[];const rpc=async(v:Record<string,unknown>)=>{ids.push(String(v.p_sid));return {data:'same-id',error:null};};
 await receiveInbound(request(),config,rpc);await receiveInbound(request(),config,rpc);assert.deepEqual(ids,[params.CallSid,params.CallSid]);
 await assert.rejects(receiveInbound(request(),config,async()=>({data:null,error:{message:'sensitive'}})),e=>e instanceof InboundError&&e.status===503);
});
