import React from 'react';
import { useTranslation } from 'react-i18next';
import rules from '../../../backend/config/supplierRules.json';

const traitKeys = Object.keys(rules.traits);
export function optionParams(value) {
  return {traits:Object.keys(value.traits || {}).join(',') || undefined, vehicle:value.vehicle,
    duration:value.duration, extras:value.extras?.join(',') || undefined};
}
export function optionsFromParams(params) {
  const selected = key => (params.get(key) || '').split(',');
  return {
    traits:Object.fromEntries(traitKeys.filter(k=>selected('traits').includes(k)).map(k=>[k,0])),
    extras:rules.extras.filter(k=>selected('extras').includes(k)),
    vehicle:rules.vehicles.find(k=>k===params.get('vehicle')),
    duration:rules.durations.find(k=>k===params.get('duration')),
  };
}
export function matchesOptions(row, filter) {
  const opt = row?.service_options || row?.details?.service_options || {};
  return (!filter.vehicle || opt.vehicle===filter.vehicle) && (!filter.duration || opt.duration===filter.duration)
    && Object.keys(filter.traits || {}).every(k=>Object.hasOwn(opt.traits || {},k))
    && (filter.extras || []).every(k=>opt.extras?.includes(k));
}
function labels(value, t, currency) {
  const opt = value || {};
  const transport = [opt.vehicle,opt.duration,...(Array.isArray(opt.extras)?opt.extras:[])].filter(Boolean);
  return [...transport.map(k=>t('service_options.'+k)), ...traitKeys.filter(k=>Object.hasOwn(opt.traits || {},k))
    .map(k=>t('service_options.'+k)+(opt.traits[k]>0?' +'+opt.traits[k]+' '+currency:''))];
}
export function OptionSummary({value,currency=''}) {
  const {t}=useTranslation();
  const items=labels(value,t,currency);
  if (!items.length) return null;
  return <div className="my-2 flex flex-wrap gap-1 text-xs font-medium text-slate-700">
    {items.map(item=><span className="rounded-md bg-slate-100 px-2 py-1" key={item}>{item}</span>)}
    {Object.values(value.traits || {}).some(x=>x>0)&&<span className="w-full text-slate-600">{t('service_options.fee_note')}</span>}
  </div>;
}
export default function ServiceOptions({value,onChange,transport=false,filter=false,currency='',visibleTraits=traitKeys,filterLabel='filters'}) {
  const {t}=useTranslation();
  const name = k=>t('service_options.'+k);
  const opt=value || {}, traits=opt.traits || {}, extras=opt.extras || [];
  const items=labels(opt,t,currency);
  const set=(key,v)=>onChange({...opt,[key]:v});
  const toggle=k=>{
    const copy={...traits};
    if(Object.hasOwn(copy,k)) delete copy[k]; else copy[k]=0;
    set('traits',copy);
  };
  return <details className="my-3 min-w-0 rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-800">
    <summary className="cursor-pointer font-semibold">{name(filter?filterLabel:'conditions')}{items.length?' · '+items.join(' · '):''}</summary>
    {transport&&<>
      <div className="my-3 grid gap-3 sm:grid-cols-2">
        {['vehicle','duration'].map(key=><label key={key}>{name(key)}
          <select className="mt-1 block w-full rounded-lg border p-2" value={opt[key]||''} onChange={e=>set(key,e.target.value||undefined)}>
            <option value="">{name(filter?'any':'unset')}</option>
            {rules[key+'s'].map(k=><option key={k} value={k}>{name(k)}</option>)}
          </select>
        </label>)}
      </div>
      <div className="mb-3 flex flex-wrap gap-3">{rules.extras.map(k=><label key={k}>
        <input type="checkbox" checked={extras.includes(k)} onChange={()=>set('extras',extras.includes(k)?extras.filter(x=>x!==k):[...extras,k])}/> {name(k)}
      </label>)}</div>
    </>}
    {!filter&&<p className="mt-3 text-xs text-slate-600">{name('fee_hint')}</p>}
    <div className="mt-3 flex flex-wrap gap-3">{visibleTraits.map(k=>{
      const checked=Object.hasOwn(traits,k);
      return <div className="flex flex-wrap items-center gap-2" key={k}>
        <label><input type="checkbox" checked={checked} onChange={()=>toggle(k)}/> {name(k)}</label>
        {!filter&&checked&&<label className="text-xs">{name('fee')} {currency}
          <input type="number" min="0" step="0.01" className="ml-1 w-24 rounded-md border p-1" placeholder="0" value={traits[k]||''}
            onChange={e=>set('traits',{...traits,[k]:Number(e.target.value)})}/>
        </label>}
      </div>;
    })}</div>
    {filter&&items.length>0&&<button type="button" className="mt-3 text-orange-700" onClick={()=>onChange({})}>{name('clear')}</button>}
  </details>;
}
