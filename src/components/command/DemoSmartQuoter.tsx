'use client';

import { useState } from 'react';
import { DEMO_RATE_TABLE } from '@/lib/command-crm/preview-fixtures';
import type { CommandViewProps } from './types';
import { Eyebrow, money, Panel, type QuoteProduct } from './LeadQuoterViews';

export function DemoSmartQuoterView({ workspace, setWorkspace }: CommandViewProps) {
  const demoEnabled = true;
  const [leadId, setLeadId] = useState(workspace.leads[0]?.id || '');
  const [product, setProduct] = useState<QuoteProduct>('Final Expense');
  const [age, setAge] = useState('68');
  const [sex, setSex] = useState('Female');
  const [state, setState] = useState('CA');
  const [tobacco, setTobacco] = useState('No');
  const [faceAmount, setFaceAmount] = useState('10000');
  const [premiumGoal, setPremiumGoal] = useState('60');
  const [health, setHealth] = useState('No major concerns reported');
  const [term, setTerm] = useState('10');
  const [ranQuote, setRanQuote] = useState(false);
  const [saved, setSaved] = useState('');
  const inputAge = Math.max(18, Number(age) || 0);
  const face = Math.max(1000, Number(faceAmount) || 0);
  const healthMultiplier = health === 'Major condition / needs carrier review' ? 1.34 : health === 'Moderate condition' ? 1.16 : 1;
  const tobaccoMultiplier = tobacco === 'Yes' ? 1.23 : 1;
  const ageMultiplier = 0.72 + inputAge / 175;
  const sexMultiplier = sex === 'Male' ? 1.09 : 1;
  const stateMultiplier = state === 'CA' ? 1.04 : state === 'FL' ? 1.02 : 1;
  const termMultiplier = product === 'Term' ? ({ 10: 1, 20: 1.35, 30: 1.75 }[Number(term)] || 1) : 1;
  const rows = DEMO_RATE_TABLE.filter((row) => row.product === product).map((row) => {
    const monthlyPremium = Math.round(row.baseRate * face * healthMultiplier * tobaccoMultiplier * ageMultiplier * sexMultiplier * stateMultiplier * termMultiplier * 100) / 100;
    return { ...row, monthlyPremium, withinPremiumGoal: monthlyPremium <= Math.max(0, Number(premiumGoal) || 0), eligibility: health === 'Major condition / needs carrier review' ? 'Carrier review required' : 'Illustrative eligibility' };
  });
  const selectedLead = workspace.leads.find((lead) => lead.id === leadId);

  function saveQuote(carrier: string, tier: string, monthlyPremium: number) {
    if (!demoEnabled || !selectedLead) return;
    const quoteId = `quote-demo-${workspace.quotes.length + 1}`;
    setWorkspace((current) => ({
      ...current,
      quotes: [{ id: quoteId, leadId: selectedLead.id, leadName: selectedLead.name, carrier, product, tier, faceAmount: face, monthlyPremium, createdAt: 'Just now · preview' }, ...current.quotes],
      timeline: [{ id: `evt-quote-${workspace.timeline.length + 1}`, leadId: selectedLead.id, kind: 'quote', title: 'Illustrative quote saved', detail: `${carrier} · ${tier} · estimate only, confirm in an approved carrier illustration.`, at: 'Just now · preview' }, ...current.timeline],
      leads: current.leads.map((lead) => lead.id === selectedLead.id ? { ...lead, stage: 'Quoted', lastActivity: 'Just now · preview' } : lead),
    }));
    setSaved(`Saved an illustrative ${product.toLowerCase()} estimate to ${selectedLead.name}'s preview timeline.`);
  }

  return <div className="space-y-5"><div><Eyebrow>Licensed workflow · preview simulation</Eyebrow><h1 className="mt-2 text-2xl font-semibold tracking-tight text-white">Smart Quoter</h1><p className="mt-1 text-sm text-slate-400">FEX and Term preparation using fictional rate rows. Every price is an estimate—not a carrier quote or illustration.</p></div><div className="grid gap-5 xl:grid-cols-[390px_minmax(0,1fr)]"><Panel className="p-4"><p className="text-sm font-semibold text-white">Quote intake</p><div className="mt-4 grid grid-cols-2 gap-3"><label className="col-span-2 text-[10px] font-bold uppercase tracking-wide text-slate-600">Save to lead<select value={leadId} onChange={(event) => setLeadId(event.target.value)} className="mt-1 w-full rounded-md border border-white/[0.1] bg-black/25 p-2 text-xs text-white">{workspace.leads.map((lead) => <option value={lead.id} key={lead.id}>{lead.name} · {lead.state}</option>)}</select></label><label className="text-[10px] font-bold uppercase tracking-wide text-slate-600">Product<select value={product} onChange={(event) => { setProduct(event.target.value as QuoteProduct); setRanQuote(false); }} className="mt-1 w-full rounded-md border border-white/[0.1] bg-black/25 p-2 text-xs text-white"><option>Final Expense</option><option>Term</option></select></label><label className="text-[10px] font-bold uppercase tracking-wide text-slate-600">Age<input inputMode="numeric" value={age} onChange={(event) => setAge(event.target.value)} className="mt-1 w-full rounded-md border border-white/[0.1] bg-black/25 p-2 text-xs text-white" /></label><label className="text-[10px] font-bold uppercase tracking-wide text-slate-600">Sex<select value={sex} onChange={(event) => setSex(event.target.value)} className="mt-1 w-full rounded-md border border-white/[0.1] bg-black/25 p-2 text-xs text-white"><option>Female</option><option>Male</option></select></label><label className="text-[10px] font-bold uppercase tracking-wide text-slate-600">State<select value={state} onChange={(event) => setState(event.target.value)} className="mt-1 w-full rounded-md border border-white/[0.1] bg-black/25 p-2 text-xs text-white"><option>CA</option><option>TX</option><option>FL</option></select></label><label className="text-[10px] font-bold uppercase tracking-wide text-slate-600">Tobacco<select value={tobacco} onChange={(event) => setTobacco(event.target.value)} className="mt-1 w-full rounded-md border border-white/[0.1] bg-black/25 p-2 text-xs text-white"><option>No</option><option>Yes</option></select></label><label className="text-[10px] font-bold uppercase tracking-wide text-slate-600">Face amount<input inputMode="numeric" value={faceAmount} onChange={(event) => setFaceAmount(event.target.value)} className="mt-1 w-full rounded-md border border-white/[0.1] bg-black/25 p-2 text-xs text-white" /></label><label className="text-[10px] font-bold uppercase tracking-wide text-slate-600">Premium goal<input inputMode="numeric" value={premiumGoal} onChange={(event) => setPremiumGoal(event.target.value)} className="mt-1 w-full rounded-md border border-white/[0.1] bg-black/25 p-2 text-xs text-white" /></label>{product === 'Term' ? <label className="text-[10px] font-bold uppercase tracking-wide text-slate-600">Term<select value={term} onChange={(event) => setTerm(event.target.value)} className="mt-1 w-full rounded-md border border-white/[0.1] bg-black/25 p-2 text-xs text-white"><option>10</option><option>20</option><option>30</option></select></label> : <span />}</div><label className="mt-3 block text-[10px] font-bold uppercase tracking-wide text-slate-600">Health screening<select value={health} onChange={(event) => setHealth(event.target.value)} className="mt-1 w-full rounded-md border border-white/[0.1] bg-black/25 p-2 text-xs text-white"><option>No major concerns reported</option><option>Moderate condition</option><option>Major condition / needs carrier review</option></select></label><button type="button" onClick={() => setRanQuote(true)} className="mt-4 w-full rounded-md bg-red-500 px-3 py-2.5 text-sm font-bold text-white hover:bg-red-400">Run illustrative quote</button><p className="mt-3 text-[11px] leading-5 text-slate-500">Inputs: age {age || '—'}, {sex.toLowerCase()}, {state}, tobacco {tobacco.toLowerCase()}, {money(face)}, premium goal {money(Number(premiumGoal) || 0)}{product === 'Term' ? `, ${term}-year term` : ''}.</p></Panel><div className="space-y-4"><Panel className="p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><Eyebrow>Carrier comparison</Eyebrow><h2 className="mt-2 text-lg font-semibold text-white">{ranQuote ? `${rows.length} illustrative options` : 'Complete the intake to compare'}</h2></div><span className="rounded-full border border-amber-300/25 bg-amber-400/10 px-2 py-1 text-[9px] font-black uppercase tracking-wide text-amber-100">Not carrier-approved</span></div>{ranQuote ? <div className="mt-4 overflow-x-auto"><table className="min-w-full text-left text-xs"><thead className="border-b border-white/[0.08] text-[9px] font-black uppercase tracking-[0.13em] text-slate-600"><tr><th className="px-2 py-2">Illustrative carrier</th><th className="px-2 py-2">Tier</th><th className="px-2 py-2">Eligibility</th><th className="px-2 py-2">Estimate / mo</th><th /></tr></thead><tbody>{rows.map((row) => <tr key={row.carrier} className="border-b border-white/[0.055] last:border-0"><td className="px-2 py-3 font-semibold text-white">{row.carrier}</td><td className="px-2 py-3 text-slate-300">{row.tier}</td><td className="px-2 py-3 text-slate-500">{row.eligibility}</td><td className="px-2 py-3 font-semibold text-red-100">{money(row.monthlyPremium)}</td><td className="px-2 py-3 text-right"><button type="button" onClick={() => saveQuote(row.carrier, row.tier, row.monthlyPremium)} disabled={!demoEnabled || !selectedLead} className="rounded-md border border-red-400/35 px-2 py-1.5 text-[10px] font-bold text-red-100 hover:bg-red-500/10 disabled:opacity-40">Save to lead</button></td></tr>)}</tbody></table></div> : <p className="mt-8 rounded-md border border-dashed border-white/[0.1] p-5 text-sm text-slate-500">The preview rate table has fictional rows only. Enter the lead facts, then run the calculation to test the flow.</p>}<p className="mt-4 text-[11px] leading-5 text-amber-100/75">Estimate only — confirm with an approved carrier quote/illustration and the licensed-agent workflow before presenting any option.</p></Panel>{saved ? <div role="status" className="rounded-md border border-emerald-400/20 bg-emerald-400/[0.08] px-3 py-2 text-xs text-emerald-100">{saved}</div> : null}</div></div></div>;
}

