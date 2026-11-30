import React,{useState} from 'react';
import {useTranslation} from 'react-i18next';
import {translatedTourText} from '../utils/authorTourContent';

export default function AuthorTourTranslationEditor({fields,meta,controller}){
 const {t,i18n}=useTranslation(),[language,setLanguage]=useState(i18n.language.slice(0,2));
 const label=key=>{
  const match=/^program\.(\d+)\.(location|item\.(\d+))$/.exec(key);
  if(match)return t('author_manual.day')+' '+(Number(match[1])+1)+' · '+(match[2]==='location'?t('author_manual.location'):t('author_manual.item')+' '+(Number(match[3])+1));
  return t('author_manual.fields.'+key.replace('detail.',''));
 };
 const rows=Object.entries(fields).filter(([key,value])=>value.trim()||meta?.fields?.[key]?.manual);
 return <details className="rounded-xl border border-slate-200 bg-white p-4">
  <summary className="cursor-pointer font-bold">{t('author_manual.title')}</summary>
  <section aria-label={t('author_manual.title')} className="mt-4 space-y-4">
   <p className="text-sm text-slate-500">{t('author_manual.hint')}</p>
   <div className="flex gap-2" role="group" aria-label={t('author_manual.language')}>
    {['ru','en','uz'].map(l=><button type="button" key={l} aria-pressed={l===language} onClick={()=>setLanguage(l)} className={'rounded-lg px-4 py-2 text-sm font-bold '+(l===language?'bg-[#FF5722] text-white':'border bg-white text-slate-600')}>{l.toUpperCase()}</button>)}
   </div>
   {!rows.length&&<p>{t('author_manual.empty')}</p>}
   <div className="space-y-4">
    {rows.map(([key,source])=>{
     const entry=meta?.fields?.[key],manual=entry?.manual?.[language];
     const sourceLanguage=entry?.sourceText===source?(entry.sourceLanguage||entry.editedLanguage):null;
     const sourceLabel=t('author_manual.original')+(sourceLanguage?' · '+sourceLanguage.toUpperCase():'');
     return <article className="min-w-0 space-y-3 rounded-xl border border-slate-200 p-4" key={key} aria-label={label(key)}>
      <h3 className="text-sm font-bold text-slate-900">{label(key)}</h3>
      <div className="grid min-w-0 gap-4 md:grid-cols-2" data-translation-pair>
       <label className="block min-w-0 text-sm font-semibold text-slate-500">
        {sourceLabel}
        <textarea readOnly aria-label={t('author_manual.original')+': '+label(key)} className="mt-2 block w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm font-normal leading-6 text-slate-700" rows={4} value={source}/>
       </label>
       <div className="min-w-0 space-y-2">
        <label className="block text-sm font-semibold text-slate-700">
         {t('author_manual.translation')} · {language.toUpperCase()}
         <textarea aria-label={label(key)+' · '+language.toUpperCase()} className="mt-2 block w-full rounded-lg border border-slate-300 p-3 text-sm font-normal leading-6 focus:border-[#FF5722] focus:outline-none focus:ring-2 focus:ring-orange-100" rows={4} value={translatedTourText(meta,key,source,language)||''} onChange={e=>controller.manualEdit(key,language,e.target.value)}/>
        </label>
        {manual&&<>
         <p className="text-xs font-semibold text-emerald-700">{t('author_manual.protected')}</p>
         {manual.sourceText!==source&&<p className="text-xs text-amber-800">{t('author_manual.stale')}</p>}
         <button type="button" className="text-xs font-bold text-[#FF5722] underline" onClick={()=>controller.unlock(key,language)}>{t('author_manual.reset')}</button>
        </>}
       </div>
      </div>
     </article>;
    })}
   </div>
  </section>
 </details>;
}
