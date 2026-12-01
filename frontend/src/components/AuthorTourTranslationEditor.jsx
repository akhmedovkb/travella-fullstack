import AuthorTourContentHistory from './AuthorTourContentHistory';
import {textChanges} from '../utils/textChanges.mjs';
import React,{useState,useMemo} from 'react';
import {useTranslation} from 'react-i18next';
import {translatedTourText} from '../utils/authorTourContent';

function SourceChanges({previous,current,label,t}){
 const changes=useMemo(()=>textChanges(previous,current),[previous,current]);
 return <div className="mt-2 space-y-2">
  <div role="document" aria-label={t('author_manual.changes')+': '+label} className="min-h-[122px] whitespace-pre-wrap break-words rounded-lg border border-amber-300 bg-amber-50/50 p-3 text-sm font-normal leading-6 text-slate-700">{changes.map((part,i)=>part.kind==='added'?<ins key={i} className="rounded-sm bg-emerald-100 text-emerald-950 no-underline">{part.text}</ins>:part.kind==='removed'?<del key={i} className="rounded-sm bg-rose-100 text-rose-900">{part.text}</del>:<span key={i}>{part.text}</span>)}</div>
  <div className="flex flex-wrap gap-3 text-xs font-normal"><span className="rounded bg-emerald-100 px-2 py-1 text-emerald-900">+ {t('author_manual.added')}</span><span className="rounded bg-rose-100 px-2 py-1 text-rose-900">− {t('author_manual.removed')}</span></div>
  <details className="text-xs font-normal"><summary className="cursor-pointer text-slate-500">{t('author_manual.current_source')}</summary><textarea readOnly aria-label={t('author_manual.original')+': '+label} className="mt-2 block w-full rounded-lg border bg-slate-50 p-3 text-sm leading-6" rows={4} value={current}/></details>
 </div>;
}

export default function AuthorTourTranslationEditor({fields,meta,controller}){
 const {t,i18n}=useTranslation(),[language,setLanguage]=useState(i18n.language.slice(0,2)),[onlyStale,setOnlyStale]=useState(false);
 const label=key=>{
  const match=/^program\.(\d+)\.(location|item\.(\d+))$/.exec(key);
  if(match)return t('author_manual.day')+' '+(Number(match[1])+1)+' · '+(match[2]==='location'?t('author_manual.location'):t('author_manual.item')+' '+(Number(match[3])+1));
  return key==='description'?t('author_history.card_description'):t('author_manual.fields.'+key.replace('detail.',''));
 };
 const rows=Object.entries(fields).filter(([key,value])=>value.trim()||meta?.fields?.[key]?.manual);
 const stale=(key,l)=>{const manual=meta?.fields?.[key]?.manual?.[l];return !!manual&&manual.sourceText!==fields[key];};
 const counts=Object.fromEntries(['ru','en','uz'].map(l=>[l,rows.filter(([key])=>stale(key,l)).length]));
 const total=Object.values(counts).reduce((a,b)=>a+b,0);
 const visible=onlyStale?rows.filter(([key])=>stale(key,language)):rows;
 return <details className="rounded-xl border border-slate-200 bg-white p-4">
  <summary className="cursor-pointer font-bold">{t('author_manual.title')}{total>0&&<span className="ml-3 inline-flex rounded-full bg-amber-100 px-2 py-1 text-xs text-amber-900">{t('author_manual.review_count',{count:total})}</span>}</summary>
  <section aria-label={t('author_manual.title')} className="mt-4 space-y-4">
   <p className="text-sm text-slate-500">{t('author_manual.hint')}</p>
   <div className="flex gap-2" role="group" aria-label={t('author_manual.language')}>
    {['ru','en','uz'].map(l=><button type="button" key={l} aria-label={l.toUpperCase()} aria-pressed={l===language} onClick={()=>setLanguage(l)} className={'rounded-lg px-4 py-2 text-sm font-bold '+(l===language?'bg-[#FF5722] text-white':'border bg-white text-slate-600')}>{l.toUpperCase()}{counts[l]>0&&<span aria-hidden="true" className="ml-2 rounded-full bg-amber-100 px-1.5 py-0.5 text-xs text-amber-950">{counts[l]}</span>}</button>)}
   </div>
   <AuthorTourContentHistory language={language} controller={controller} labelForKey={label}/>
   <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyStale} onChange={e=>setOnlyStale(e.target.checked)} className="accent-[#FF5722]"/>{t('author_manual.only_review')}</label>
   {!visible.length&&<p className="text-sm text-slate-500">{t(onlyStale?'author_manual.all_reviewed':'author_manual.empty')}</p>}
   <div className="space-y-4">
    {visible.map(([key,source])=>{
     const entry=meta?.fields?.[key],manual=entry?.manual?.[language];
     const needsReview=stale(key,language);
     const sourceLanguage=entry?.sourceText===source?(entry.sourceLanguage||entry.editedLanguage):null;
     const sourceLabel=t('author_manual.original')+(sourceLanguage?' · '+sourceLanguage.toUpperCase():'');
     return <article className={"min-w-0 space-y-3 rounded-xl border p-4 "+(needsReview?"border-amber-300 bg-amber-50/20":"border-slate-200")} key={key} aria-label={label(key)}>
      <h3 className="text-sm font-bold text-slate-900">{label(key)}</h3>
      <div className="grid min-w-0 gap-4 md:grid-cols-2" data-translation-pair>
       <div className="block min-w-0 text-sm font-semibold text-slate-500">
        {sourceLabel}
        {needsReview?<SourceChanges previous={manual.sourceText||''} current={source} label={label(key)} t={t}/>:<textarea readOnly aria-label={t('author_manual.original')+': '+label(key)} className="mt-2 block w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm font-normal leading-6 text-slate-700" rows={4} value={source}/>}
       </div>
       <div className="min-w-0 space-y-2">
        <label className="block text-sm font-semibold text-slate-700">
         {t('author_manual.translation')} · {language.toUpperCase()}
         <textarea aria-label={label(key)+' · '+language.toUpperCase()} className="mt-2 block w-full rounded-lg border border-slate-300 p-3 text-sm font-normal leading-6 focus:border-[#FF5722] focus:outline-none focus:ring-2 focus:ring-orange-100" rows={4} value={translatedTourText(meta,key,source,language)||''} onChange={e=>controller.manualEdit(key,language,e.target.value)}/>
        </label>
        {manual&&<>
         <p className="text-xs font-semibold text-emerald-700">{t('author_manual.protected')}</p>
         {entry.automaticTranslations?.[language]&&entry.automaticTranslations[language]!==manual.text&&<details className="rounded-lg border bg-slate-50 p-3"><summary className="cursor-pointer text-xs font-semibold">{i18n.language.startsWith('ru')?'Автоперевод для сравнения — ручная версия сохранена':i18n.language.startsWith('uz')?'Taqqoslash uchun avtomatik tarjima — qoʻlda tahrir saqlandi':'Automatic translation for comparison — manual version preserved'}</summary><textarea readOnly aria-label={label(key)+' · '+language.toUpperCase()+' · auto'} className="mt-2 w-full rounded border bg-white p-2 text-sm" rows={4} value={entry.automaticTranslations[language]}/></details>}
         {needsReview&&<div className="space-y-2"><p className="text-xs font-semibold text-amber-800">{t('author_manual.stale')}</p><button type="button" className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-900" onClick={()=>controller.markReviewed(key,language)}>{t('author_manual.mark_reviewed')}</button></div>}
         <button type="button" className="text-xs font-bold text-[#FF5722] underline" onClick={()=>controller.unlock(key,language)}>{t('author_manual.reset')}</button>
        </>}
       </div>
      </div>
      <AuthorTourContentHistory fieldKey={key} language={language} controller={controller} labelForKey={label}/>
     </article>;
    })}
   </div>
  </section>
 </details>;
}
