import test from 'node:test';
import assert from 'node:assert/strict';
import {executeVoiceAction,parseVoiceAction} from '../../src/lib/command-crm/voice-contract';
const id='00000000-0000-4000-8000-000000000001';
test('voice contract has no live dial/provider/browser authority action',()=>{
 for(const action of ['dial','accept','transfer','send','provider.event']) assert.equal(parseVoiceAction({action,target:id}),null);
 const parsed=parseVoiceAction({action:'start',target:id,lanes:3,agencyId:'attacker',userId:'attacker',liveDialing:true});
 assert.deepEqual(parsed,{action:'start',target:id,lanes:3});
});
test('voice validates lanes, identifiers and disposition',()=>{
 for(const lanes of [0,4,1.5,'3',null]) assert.equal(parseVoiceAction({action:'start',target:id,lanes}),null);
 assert.equal(parseVoiceAction({action:'reserve',target:'bad'}),null);
 assert.equal(parseVoiceAction({action:'wrapup',target:id,disposition:'connected'}),null);
 assert.ok(parseVoiceAction({action:'wrapup',target:id,disposition:'do_not_call'}));
});
test('adapter passes authenticated scope only and surfaces durable errors',async()=>{
 const identity={userId:'server-user',agencyId:'server-agency',workspaceId:'server-workspace'};
 let args:Record<string,unknown>={};
 const result=await executeVoiceAction(identity,{action:'preflight',target:id},async input=>{args=input;return {data:{decision:'blocked',liveDialing:false},error:null};});
 assert.equal(args.p_user,'server-user');assert.equal(args.p_agency,'server-agency');assert.equal(args.p_workspace,'server-workspace');
 assert.deepEqual(result,{decision:'blocked',liveDialing:false});
 await assert.rejects(executeVoiceAction(identity,{action:'reserve',target:id},async()=>({data:null,error:{message:'private database details'}})),/Voice transition unavailable/);
 await assert.rejects(executeVoiceAction({...identity,workspaceId:null},{action:'snapshot'},async()=>{throw new Error('must not run');}),/workspace unavailable/);
});
