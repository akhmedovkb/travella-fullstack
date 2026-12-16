import {useTranslation} from 'react-i18next';
import {normalizePricing} from '../utils/refusalPricing';
import {GalaDinnerEditor} from './GalaDinner';
import {editorText,editorMessage,fillEditorText} from '../utils/refusalEditorCopy';
import {refusalPricePresentation} from '../utils/refusalPricePresentation';
export function pricingErrors(details,category,language='ru'){
  try {normalizePricing({...details,category});return [];} catch(error){return [editorMessage(error.message,language)];}
}
export function PriceTotal({details,category,currency='USD'}){
  const {i18n}=useTranslation();const c=editorText(i18n.language);
  const q=refusalPricePresentation(details,category,currency,i18n.language);
  return <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm">
    <h3 className="font-bold">{c.totalTitle}</h3>
    {currency!=='USD'?<p>⚠️ {fillEditorText(c.currencyUnknown,{currency})}</p>:q.total!==null?
      <p className="mt-2 text-xl font-bold">{q.totalText} · {q.basis}</p>:
      <ul className="mt-2 space-y-1 text-amber-900">{q.reasons.map(r=><li key={r}>⚠️ {r}</li>)}</ul>}
    <ul className="mt-2 space-y-1">{[q.base,...q.fees].filter(Boolean).map((r,i)=><li key={i}>{r}</li>)}</ul>
    {q.optional.length>0&&<p className="mt-2 text-slate-600">{c.optional}: {q.optional.join('; ')}</p>}
  </section>;
}
export default function RefusalPricingEditor({category,details,onChange,currency='USD'}){
  const {i18n}=useTranslation();const c=editorText(i18n.language);
  const fees=Array.isArray(details.surcharges)?details.surcharges:[];
  const bases=Object.entries(c.units).filter(([key])=>category!=='refused_flight'||key!=='room');
  const patchFee=(i,patch)=>onChange({surcharges:fees.map((fee,n)=>n===i?{...fee,...patch}:fee)});
  const input='mt-1 block w-full rounded-lg border bg-white p-2 text-sm';
  return <div data-editor-field="surcharges" tabIndex={-1} className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm font-semibold">{c.basis}<select data-editor-field="priceBasis" className={input} value={details.priceBasis||''} onChange={e=>onChange({priceBasis:e.target.value,priceFor:({total:'за всё предложение',person:'за 1 человека',room:'за номер'})[e.target.value]||''})}>
        <option value="">{c.chooseBasis}</option>{bases.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label className="text-sm font-semibold">{c.period}<select className={input} value={details.pricePeriod||''} onChange={e=>onChange({pricePeriod:e.target.value})}>
        <option value="">{c.choosePeriod}</option><option value="full">{category==='refused_flight'?c.flights:c.full}</option>{category!=='refused_flight'&&<option value="night">{c.night}</option>}</select></label>
    </div>
    <label className="block text-sm font-semibold">{c.fees}<select className={input} value={details.surchargesStatus||'unknown'} onChange={e=>onChange({surchargesStatus:e.target.value})}>
      <option value="unknown">{c.unknown}</option><option value="none">{c.none}</option><option value="known">{c.known}</option></select></label>
    {details.surchargesStatus==='known'&&<>
      <p className="text-xs text-slate-500">{c.feesHint}</p>
      {fees.map((fee,i)=><fieldset key={i} className="rounded-xl border bg-slate-50 p-3">
        <legend className="px-1 font-bold">{c.fee} {i+1}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>{c.name}<input maxLength={80} aria-label={fillEditorText(c.feeNameLabel,{count:i+1})} className={input} value={fee.name||''} onChange={e=>patchFee(i,{name:e.target.value})}/></label>
          <label>{c.amount}<input inputMode="decimal" aria-label={fillEditorText(c.feeAmountLabel,{count:i+1})} className={input} value={fee.amount??''} onChange={e=>patchFee(i,{amount:e.target.value})}/></label>
          <label>{c.currency}<select className={input} value={fee.currency||''} onChange={e=>patchFee(i,{currency:e.target.value})}><option value="">—</option>{['USD','EUR','UZS'].map(value=><option key={value}>{value}</option>)}</select></label>
          <label>{c.forWhom}<select className={input} value={fee.basis||''} onChange={e=>patchFee(i,{basis:e.target.value})}><option value="">—</option>{bases.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
          <label>{c.frequency}<select className={input} value={fee.period||''} onChange={e=>patchFee(i,{period:e.target.value})}><option value="">—</option><option value="once">{c.once}</option>{category!=='refused_flight'&&<option value="night">{c.night}</option>}</select></label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={fee.required===true} onChange={e=>patchFee(i,{required:e.target.checked})}/>{c.required}</label>
        </div>
        <button type="button" className="mt-3 text-sm font-semibold text-rose-700" onClick={()=>onChange({surcharges:fees.filter((_,n)=>n!==i)})}>{c.remove} {i+1}</button>
      </fieldset>)}
      <button type="button" disabled={fees.length>=10} className="rounded-lg border px-3 py-2 font-semibold disabled:opacity-50" onClick={()=>onChange({surcharges:[...fees,{name:'',amount:'',currency,required:true,basis:details.priceBasis||'total',period:'once'}]})}>{c.add}</button>
      {pricingErrors(details,category,i18n.language).map(error=><p key={error} role="alert" className="text-sm text-rose-700">{error}</p>)}
    </>}
    <div data-editor-field="galaDinner" tabIndex={-1}><GalaDinnerEditor category={category} value={details.galaDinner} onChange={galaDinner=>onChange({galaDinner})}/></div>
    <PriceTotal category={category} details={details} currency={currency}/>
  </div>;
}
