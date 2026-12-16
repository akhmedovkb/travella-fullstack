import React,{useEffect,useRef,useState} from 'react';
import {extractBooking} from '../utils/moderationIntelligence';
import {mc} from './moderationText';

export const labels={startDate:'Дата начала',endDate:'Дата окончания',hotel:'Отель',roomCategory:'Тип номера',food:'Питание',party:'Взрослые + дети'};
export default function BookingReview({images,rows,boxes=[],onResult,apply,jump,issues,checks}){
 const [index,setIndex]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 const controller=useRef(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 async function scan(){
   const job=new AbortController();
   controller.current=job;
   setBusy(true);setError(false);onResult(null);
   try{
     const {recognize}=await import('../utils/bookingOcr');
     const result=await recognize(images[index],job.signal);
     if(!job.signal.aborted)onResult(result.fields,result.boxes);
   }catch{if(!job.signal.aborted)setError(true);}
   finally{if(!job.signal.aborted)setBusy(false);}
 }
 const passed=checks.filter(c=>c.ok).length+rows.filter(r=>r.match).length;
 const count=checks.length+issues.length+(rows.length||1);
 return <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-sm">
   <div className="flex flex-wrap justify-between gap-1 font-bold"><span>{mc('Готовность карточки')} · {count?Math.floor(100*passed/count):0}%</span><span>{passed} / {count}</span></div>
   <progress className="w-full accent-emerald-600" max={count||1} value={passed}/>
   {checks.filter(c=>!c.ok).map(c=><div key={c.key}>• {mc(c.label)}</div>)}
   {issues.map(i=><button className="block text-left text-amber-800 underline" type="button" key={i.label} onClick={()=>jump(i.field)}>⚠ {mc(i.label)} →</button>)}
   <div className="flex flex-wrap gap-2">
     {images.length>1&&<select aria-label={mc('Подтверждение')} disabled={busy} value={index} onChange={e=>{setIndex(+e.target.value);onResult(null);setError(false)}}>{images.map((_,i)=><option key={i} value={i}>{mc('Подтверждение')} №{i+1}</option>)}</select>}
     {images.length>0&&<button type="button" className="rounded-lg bg-slate-900 px-3 py-2 text-white" disabled={busy} onClick={scan}>{busy?mc('Сверяем…'):mc('🔎 Сверить по фото')}</button>}
     {busy&&<button type="button" onClick={()=>{controller.current.abort();setBusy(false)}}>{mc('Отмена')}</button>}
   </div>
   {error&&<p role="alert">{mc('Фото не прочитано. Проверьте вручную.')}</p>}
   <details><summary className="cursor-pointer">{mc('Сверить по тексту брони')}</summary>
     <textarea key={index} disabled={busy} className="w-full rounded border p-2" placeholder={mc('Без личных данных. Например, Отель: Rixos')} onChange={e=>onResult(e.target.value?extractBooking(e.target.value):null)}/>
   </details>
   {!rows.length&&<p className="text-xs text-slate-500">{mc('Сверка брони ещё не выполнена')}</p>}
   {boxes.length>0&&<details open>
     <summary className="cursor-pointer font-semibold">{mc('Расхождения на фото')}</summary>
     <div className="overflow-auto max-h-96 rounded border">
       <div className="relative min-w-[680px]">
         <img src={images[index]} alt={mc('Подтверждение')} className="block w-full"/>
         {boxes.map(({keys,style},i)=>keys.some(key=>rows.some(r=>r.field===key&&!r.match&&r.next))&&
           <span key={i} className="pointer-events-none absolute bg-amber-300/25 ring-2 ring-orange-600" style={style}/>)}
       </div>
     </div>
   </details>}
   {rows.map(r=><div className="flex flex-wrap items-center justify-between gap-2 border-t py-2" key={r.field}>
     <button className="text-left underline" type="button" onClick={()=>jump(r.field)}>{r.match?'✅':'⚠️'} {mc(labels[r.field])}</button>
     <span className="break-all">{r.value||'—'}{!r.match&&(' → '+(r.next||mc('Проверьте вручную')))}</span>
     {!r.match&&r.next&&r.field!=='party'&&<button className="rounded-lg bg-blue-50 p-2 text-blue-800" type="button" onClick={()=>apply(r.field,r.next)}>{mc('Взять из брони')}</button>}
   </div>)}
 </section>;
}
