'use client';
import { useCallback, useEffect, useState } from 'react';
type Task = {id:string;title:string;due_at:string;status:string};
export function LeadTasks({leadId}: {leadId:string}) {
  const [tasks,setTasks] = useState<Task[]>([]);
  const [title,setTitle] = useState(''); const [due,setDue] = useState('');
  const [notice,setNotice] = useState(''); const [busy,setBusy] = useState(false);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch('/api/command/tasks?leadId='+encodeURIComponent(leadId),{cache:'no-store',signal});
    const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Tasks unavailable.');
    setTasks(data.tasks);
  },[leadId]);
  useEffect(() => { const controller = new AbortController(); void refresh(controller.signal).catch(error => {if (!controller.signal.aborted) setNotice(error.message);}); return () => controller.abort(); },[refresh]);
  async function save(action:'create'|'complete'|'cancel',taskId?:string) {
    setBusy(true); setNotice('');
    try {
      const response = await fetch('/api/command/tasks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({leadId,action,taskId,...(action==='create'?{title,dueAt:new Date(due).toISOString()}:{})})});
      const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Task not saved.');
      await refresh(); if(action==='create'){setTitle('');setDue('');} setNotice('Task saved.');
    } catch(error) {setNotice(error instanceof Error ? error.message:'Task unavailable.');} finally {setBusy(false);}
  }
  return <section className="mt-4 border-t border-[var(--border)] pt-4"><h3 className="text-sm font-semibold text-[var(--text-primary)]">Lead tasks</h3><p className="mt-1 text-xs text-[var(--text-muted)]">Durable follow-ups. Dates use your browser timezone.</p><div className="mt-3 space-y-2">{tasks.map(task=><div key={task.id} className="rounded border border-[var(--border)] p-2 text-xs"><p>{task.title}</p><p className="text-[var(--text-secondary)]">{new Date(task.due_at).toLocaleString()} · {task.status}</p>{task.status==='open'?<div className="mt-2 flex gap-3"><button disabled={busy} onClick={()=>void save('complete',task.id)}>Complete</button><button disabled={busy} onClick={()=>void save('cancel',task.id)}>Cancel</button></div>:null}</div>)}</div><form onSubmit={event=>{event.preventDefault();void save('create');}} className="mt-3 space-y-2"><input aria-label="Task title" required maxLength={160} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Task title" className="w-full rounded bg-[var(--surface-2)] p-2 text-xs"/><input aria-label="Task due date" required type="datetime-local" value={due} onChange={e=>setDue(e.target.value)} className="w-full rounded bg-[var(--surface-2)] p-2 text-xs"/><button disabled={busy || !title.trim() || !due} className="rounded border border-sky-400/30 px-3 py-2 text-xs disabled:opacity-40">Add task</button></form><p role="status" className="mt-2 text-xs text-amber-200">{notice}</p></section>;
}
