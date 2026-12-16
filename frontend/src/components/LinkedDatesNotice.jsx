import {useTranslation} from 'react-i18next';
import {editorServiceDate,parseEditorDate} from '../utils/moderationEditor';
import {editorText,fillEditorText} from '../utils/refusalEditorCopy';
export default function LinkedDatesNotice({category,details,expiration,onChange,onFlight,onExpiration}){
  const {i18n}=useTranslation();const c=editorText(i18n.language);
  if(!category?.startsWith('refused_'))return null;
  const a=String(editorServiceDate(details,category,'start')).slice(0,10),b=String(editorServiceDate(details,category,'end')).slice(0,10);
  const days=(parseEditorDate(b)-parseEditorDate(a))/86400000,valid=Number.isInteger(days)&&days>0;
  const expired=expiration&&Number.isFinite(Date.parse(expiration))&&Date.parse(expiration)<Date.now();
  return <section className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm">
    <h3 className="font-bold">{c.dates}</h3>
    {valid&&category!=='refused_flight'&&<p className="mt-1">{fillEditorText(c.between,{count:days})} {String(details.nights??'')!==String(days)&&<button type="button" className="font-semibold underline" onClick={()=>onChange({nights:days})}>{fillEditorText(c.setNights,{count:days})}</button>}</p>}
    <p className="mt-1">{category==='refused_hotel'?c.stayHint:c.flightHint}</p>
    {onFlight&&category!=='refused_hotel'&&<button type="button" onClick={onFlight} className="mt-2 mr-3 underline">{c.checkFlight}</button>}
    {onExpiration&&<button type="button" onClick={onExpiration} className="mt-2 underline">{c.checkExpiry}</button>}
    {expired&&<p role="status" className="mt-2 font-semibold text-amber-900">{c.expired}</p>}
  </section>;
}
