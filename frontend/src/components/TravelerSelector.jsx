import React,{useEffect,useRef} from 'react';
import {useTranslation} from 'react-i18next';
import {Users,Minus,Plus,ChevronDown} from 'lucide-react';

export function travelerSummary(t,{adults=1,children=0,infants=0}={}) {
 return [t('marketplace_travelers.adults_count',{count:Number(adults)}),Number(children)>0&&t('marketplace_travelers.children_count',{count:Number(children)}),Number(infants)>0&&t('marketplace_travelers.infants_count',{count:Number(infants)})].filter(Boolean).join(', ');
}
export default function TravelerSelector({value,onChange,inline=false,disabled=false}) {
 const {t}=useTranslation(),ref=useRef(null);
 const counts={adults:1,children:0,infants:0,...value};
 useEffect(()=>{if(inline)return;const outside=e=>{if(ref.current&&!ref.current.contains(e.target))ref.current.open=false;};const escape=e=>{if(e.key==='Escape'&&ref.current?.open){ref.current.open=false;ref.current.querySelector('summary')?.focus();}};document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};},[inline]);
 const update=(key,delta)=>{const next={...counts,[key]:Math.max(key==='adults'?1:0,Number(counts[key])+delta)};if(key==='adults')next.infants=Math.min(next.infants,next.adults);onChange(next);};
 const rows=<>{['adults','children','infants'].map(key=><div className="mp-traveler-row" key={key}><span>{t('marketplace_travelers.'+key)}</span><div className="mp-traveler-counter"><button type="button" disabled={disabled||counts[key]<=(key==='adults'?1:0)} onClick={()=>update(key,-1)} aria-label={t('marketplace_travelers.decrease',{type:t('marketplace_travelers.'+key)})}><Minus size={15}/></button><output aria-live="polite">{counts[key]}</output><button type="button" disabled={disabled||Number(counts.adults)+Number(counts.children)+Number(counts.infants)>=100||(key==='infants'&&counts.infants>=counts.adults)} onClick={()=>update(key,1)} aria-label={t('marketplace_travelers.increase',{type:t('marketplace_travelers.'+key)})}><Plus size={15}/></button></div></div>)}</>;
 if(inline)return <fieldset className="mp-travelers-inline" disabled={disabled}><legend>{t('marketplace_travelers.title')}</legend>{rows}</fieldset>;
 return <div className="mp-traveler-field"><span className="mp-field-label">{t('marketplace_travelers.title')}</span><details ref={ref} className="mp-travelers"><summary aria-label={t('marketplace_travelers.title')}><Users size={16}/><span>{travelerSummary(t,counts)}</span><ChevronDown size={15}/></summary><div className="mp-traveler-popover">{rows}<button type="button" className="mp-travelers-done" onClick={()=>{ref.current.open=false;ref.current.querySelector('summary')?.focus();}}>{t('marketplace_travelers.done')}</button></div></details></div>;
}
