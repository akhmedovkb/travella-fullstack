
import React,{useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
export default function AuthorTourContentHistory({fieldKey,language,controller,labelForKey}){
 const {t,i18n}=useTranslation(),[open,setOpen]=useState(false),[field,setField]=useState(fieldKey||'title'),[keys,setKeys]=useState([]),[versions,setVersions]=useState([]),[next,setNext]=useState(null),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const generation=useRef(0),latest=useRef(controller),view=useRef('');latest.current=controller;view.current=field+'|'+language+'|'+controller.projectId;
 const load=async(append=false)=>{const id=++generation.current;setLoading(true);setError('');try{const result=await latest.current.history(field,language,append?next:null);if(id!==generation.current)return;setVersions(previous=>append?[...previous,...result.versions]:result.versions);setNext(result.next);}catch{if(id===generation.current)setError(t('author_history.error'));}finally{if(id===generation.current)setLoading(false);}};
 useEffect(()=>{if(!open)return;setVersions([]);setNotice('');load();if(!fieldKey)latest.current.historyFields().then(setKeys).catch(()=>{});return()=>{generation.current++;};},[open,field,language,controller.projectId]);
 const restore=async(version,kind)=>{if(busy)return;setBusy(true);setError('');setNotice('');const selectedView=view.current;try{await latest.current.restoreVersion(field,language,version,kind);if(view.current===selectedView){await load();setNotice(t('author_history.restored'));}}catch(e){setError(t(e.message==='EDITOR_CHANGED'?'author_history.changed':'author_history.error'));}finally{setBusy(false);}};
 const heading=fieldKey?t('author_history.field_title'):t('author_history.title');
 return <details className="rounded-lg border border-slate-200 bg-slate-50/60 p-3" onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary className="cursor-pointer text-sm font-semibold text-slate-600">{heading}</summary>
  {open&&<section aria-label={heading} className="mt-3 space-y-3">
   <p className="text-xs text-slate-500">{t('author_history.hint')}</p>
   {!fieldKey&&<label className="block text-sm font-semibold">{t('author_history.field')}<select className="mt-1 block w-full rounded-lg border bg-white p-2 text-sm" value={field} onChange={e=>setField(e.target.value)}>{Array.from(new Set([field,...keys])).map(key=><option key={key} value={key}>{labelForKey(key)}</option>)}</select></label>}
   <div className="flex flex-wrap items-center gap-3"><span className="text-xs font-semibold">{t('author_manual.translation')} · {language.toUpperCase()}</span><button type="button" disabled={loading||busy} className="text-xs font-bold text-[#FF5722] disabled:opacity-50" onClick={()=>load()}>{t('author_history.refresh')}</button></div>
   {!controller.projectId&&<p className="text-sm">{t('author_history.first_save')}</p>}
   {error&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}{notice&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
   {loading&&<p className="text-sm">{t('author_history.loading')}</p>}
   {!loading&&!versions.length&&controller.projectId&&<p className="text-sm text-slate-500">{t('author_history.empty')}</p>}
   {versions.map(version=><article key={version.id} aria-label={t('author_history.version',{id:version.id})} className="space-y-3 rounded-xl border border-slate-200 bg-white p-3">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500"><strong>{t('author_history.version',{id:version.id})}</strong><time dateTime={version.created_at}>{new Date(version.created_at).toLocaleString(i18n.language,{dateStyle:'medium',timeStyle:'medium'})}</time><span>{version.actor}</span><span>{t('author_history.kind.'+version.kind)}</span></div>
    <div className="grid gap-3 md:grid-cols-2"><div className="min-w-0 space-y-2"><h4 className="text-xs font-bold">{t('author_manual.original')}{version.source_language?' · '+version.source_language.toUpperCase():''}</h4><p data-history-source className="max-h-64 min-h-16 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-sm">{version.source||t('author_history.blank')}</p><button type="button" disabled={busy} className="rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-50" onClick={()=>restore(version,'source')}>{t('author_history.restore_source')}</button></div>
    <div className="min-w-0 space-y-2"><h4 className="text-xs font-bold">{t('author_manual.translation')} · {language.toUpperCase()} · {t(version.manual?'author_history.manual':'author_history.automatic')}</h4><p data-history-translation className="max-h-64 min-h-16 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-sm">{version.translation===null?t('author_history.unavailable'):version.translation||t('author_history.blank')}</p><button type="button" disabled={busy||version.translation===null} className="rounded-lg bg-[#FF5722] px-3 py-2 text-xs font-bold text-white disabled:opacity-50" onClick={()=>restore(version,'translation')}>{t('author_history.restore_translation',{language:language.toUpperCase()})}</button></div></div>
   </article>)}
   {next&&<button type="button" disabled={loading||busy} className="rounded-lg border bg-white px-3 py-2 text-sm font-semibold disabled:opacity-50" onClick={()=>load(true)}>{t('author_history.more')}</button>}
  </section>}
 </details>;
}
