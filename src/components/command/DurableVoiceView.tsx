'use client';
import { useCallback, useEffect, useState } from 'react';
import type { CommandViewProps } from './types';
import type { AgentAvailability } from '@/lib/command-crm/types';
import { parseVoiceResult, type VoiceAction, type VoiceSnapshot, type VoiceTransition } from '@/lib/command-crm/voice-contract';
const button='rounded border border-[var(--border)] bg-[var(--surface-1)] px-3 py-2 text-xs text-[var(--text-secondary)] transition hover:border-blue-400/40 hover:bg-blue-500/[.08] disabled:opacity-40';
type DurableVoiceProps = Pick<CommandViewProps, 'workspace'> & { inbound?: boolean; maxLanes?: number; availability?: AgentAvailability; setPresence?: (status: AgentAvailability) => Promise<void> };
export function DurableVoiceView({workspace, inbound=false, maxLanes=3, availability='OFF', setPresence}: DurableVoiceProps) {
 const [data,setData]=useState<VoiceSnapshot>({liveDialing:false,queues:[],lanes:[],inbound:[]});
 const [queue,setQueue]=useState(''); const [lanes,setLanes]=useState(1);
 const [busy,setBusy]=useState(false); const [presenceBusy,setPresenceBusy]=useState(false); const [notice,setNotice]=useState('');
 const [disposition,setDisposition]=useState('reviewed');
 const request=useCallback(async(action:VoiceAction)=>{
  const response=await fetch('/api/command/voice',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(action)});
  const payload=await response.json();
  if (!response.ok || !payload.ok) throw new Error(payload.error || 'Voice unavailable.');
  const result=parseVoiceResult(action,payload.result);
  if(!result) throw new Error('Voice transition returned an unsafe response.');
  return result;
 },[]);
 const refresh=useCallback(async()=>{const result=await request({action:'snapshot'});if(!('queues' in result))throw new Error('Voice snapshot unavailable.');setData(result);},[request]);
 useEffect(()=>{void refresh().catch(()=>setNotice('Preview voice database is not configured. No calls can be placed.'));},[refresh]);
 async function act(action:VoiceAction) {
  setBusy(true);setNotice('');
  try {const result:VoiceTransition|VoiceSnapshot=await request(action);setNotice(('reasons' in result&&result.reasons?.join(' · ')) || ('empty' in result&&result.empty?'No eligible queue record to review.':'Durable preview change saved. No call placed.'));await refresh();}
  catch(error){setNotice(error instanceof Error?error.message:'Unable to save.');} finally {setBusy(false);}
 }
 async function savePresence(status: AgentAvailability) {
  if (!setPresence || presenceBusy || status === availability) return;
  setPresenceBusy(true); setNotice('');
  try { await setPresence(status); setNotice('Agent availability saved.'); }
  catch(error) { setNotice(error instanceof Error ? error.message : 'Agent availability could not be saved.'); }
  finally { setPresenceBusy(false); }
 }
 const name=(id:string|null)=>workspace.leads.find(l=>l.id===id)?.name || 'Unmatched / restricted caller';
 return <section className="space-y-5 rounded-xl border border-[var(--border)] p-5">
 <h1 className="text-xl font-semibold">{inbound?'Durable inbound queue':'Durable dialer preflight'}</h1>
 <p className="text-sm text-amber-700">LIVE DIALING OFF — preview reservations and wrap-up only. No provider calls, accept, transfer, SMS or email actions.</p>
 <p className="text-xs text-[var(--text-secondary)]">Every preflight records a blocked compliance decision. Reservation is a 10-minute review lease, never permission to dial. Provider callbacks and controlled one-lane testing remain unverified.</p>
 {inbound && setPresence ? <div className="rounded border border-[var(--border)] p-3"><p className="text-xs font-semibold text-[var(--text-primary)]">Agent availability</p><p className="mt-1 text-xs text-[var(--text-secondary)]">Save routing availability before an approved inbound test. This does not accept or place a call.</p><div className="mt-3 flex gap-2">{(['AVAILABLE','BREAK','OFF'] as AgentAvailability[]).map(status=><button key={status} className={button} disabled={busy || presenceBusy || status === availability} onClick={()=>savePresence(status)}>{presenceBusy ? 'Saving…' : status === 'OFF' ? 'Off' : status[0] + status.slice(1).toLowerCase()}</button>)}</div></div> : null}
 <div className="flex flex-wrap gap-3"><button className={button} disabled={busy} onClick={()=>void act({action:'snapshot'})}>Refresh records</button><label className="text-xs">Disposition <select className="rounded border border-[var(--border)] bg-[var(--surface-1)] p-2 text-[var(--text-primary)]" value={disposition} onChange={e=>setDisposition(e.target.value)}><option value="reviewed">Reviewed (no call)</option><option value="callback">Callback follow-up</option><option value="do_not_call">Do not call</option><option value="not_interested">Not interested</option></select></label></div>
 {!inbound && <><div className="flex flex-wrap gap-3"><select aria-label="Voice queue" className="rounded border border-[var(--border)] bg-[var(--surface-1)] p-2 text-[var(--text-primary)]" value={queue} onChange={e=>setQueue(e.target.value)}><option value="">Select configured queue</option>{data.queues.map(q=><option key={q.id} value={q.id}>{q.name}</option>)}</select><select aria-label="Preview lanes" className="rounded border border-[var(--border)] bg-[var(--surface-1)] p-2 text-[var(--text-primary)]" value={lanes} onChange={e=>setLanes(Number(e.target.value))}>{Array.from({length:maxLanes},(_,i)=><option key={i} value={i+1}>{i+1} lane(s)</option>)}</select><button className={button} disabled={busy||!queue||data.lanes.length>0} onClick={()=>void act({action:'start',target:queue,lanes})}>Create review session</button></div><div className="grid gap-4 md:grid-cols-3">{data.lanes.map(l=><article className="space-y-3 rounded border border-[var(--border)] p-4" key={l.id}><h2>Lane {l.lane} · {l.status}</h2><p className="text-sm">{l.leadId?name(l.leadId):'No review reservation'}</p>{l.expiresAt&&<p className="text-xs">Lease: {l.expiresAt}</p>}<button className={button} disabled={busy} onClick={()=>void act({action:'reserve',target:l.id})}>Reserve next for review</button><button className={button} disabled={busy||!l.leadId} onClick={()=>void act({action:'preflight',target:l.id})}>Recheck gates (no dial)</button><button className={button} disabled={busy||!l.leadId} onClick={()=>void act({action:'wrapup',target:l.id,disposition})}>Save review + advance</button><button className={button} disabled={busy} onClick={()=>void act({action:'stop',target:l.id})}>Close session</button></article>)}</div></>}
 {inbound&&<div className="space-y-3">{data.inbound.map(c=><article className="flex flex-wrap items-center gap-3 rounded border border-[var(--border)] p-3" key={c.id}><span>{name(c.leadId)} · {c.status} · {c.disposition || 'No wrap-up'}</span><button className={button} disabled={busy||Boolean(c.disposition)||!['completed','missed','voicemail','failed','blocked'].includes(c.status)} onClick={()=>void act({action:'inbound.wrapup',target:c.id,disposition})}>Save terminal-call wrap-up</button></article>)}{!data.inbound.length&&<p className="text-sm text-[var(--text-secondary)]">No authorized durable inbound records. No synthetic provider events are created here.</p>}</div>}
 {notice&&<p role="status" className="text-sm text-amber-100">{notice}</p>}
 </section>;
}
