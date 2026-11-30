
import {useEffect,useRef,useState} from 'react';
import {apiPost} from '../api';
import {translatedTourText} from '../utils/authorTourContent';
export default function useAuthorTourTranslations({enabled,identity,language,fields,meta,setDetails}){
 const lang=String(language).slice(0,2),[status,setStatus]=useState('idle'),[retry,setRetry]=useState(0);
 const latest=useRef({fields,meta,identity});latest.current={fields,meta,identity};
 const failed=useRef(''),busy=useRef(false),mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{const online=()=>{failed.current='';setRetry(x=>x+1);};window.addEventListener('online',online);return()=>window.removeEventListener('online',online);},[]);
 const serialized=JSON.stringify(fields),metadata=JSON.stringify(meta);
 const text=(key,original)=>enabled?translatedTourText(meta,key,original,lang):original;
 const edit=(key,value)=>{if(!enabled)return;setDetails(previous=>{const old=previous.authorTranslations||{},before=old.fields?.[key]||{};return {...previous,authorTranslations:{...old,fields:{...old.fields,[key]:{sourceText:value,editedLanguage:lang,sourceLanguage:lang,originals:{...before.originals,[lang]:value},manual:{...before.manual,[lang]:{text:value,sourceText:value}},translations:{...Object.fromEntries(Object.entries(before.manual||{}).map(([l,v])=>[l,v.text])),[lang]:value}}}}};});};
 useEffect(()=>{if(!enabled)return;const missing=Object.entries(fields).filter(([key,value])=>value.trim()&&value.length<=5000&&(!meta?.fields?.[key]||meta.fields[key].sourceText!==value||!['ru','en','uz'].every(l=>typeof meta.fields[key].translations?.[l]==='string')));
  if(!missing.length){setStatus('done');return;}
  const signature=JSON.stringify([identity,missing]);if(failed.current===signature)return;
  let cancelled=false;const timer=setTimeout(async()=>{
   if(busy.current){setRetry(x=>x+1);return;}busy.current=true;setStatus('translating');
   let length=0;const batch=[];for(const [key,value] of missing){if(batch.length===8||length+value.length>6500)break;length+=value.length;batch.push({key,text:value,language:meta?.fields?.[key]?.sourceLanguage||lang});}
   try{const result=await apiPost('/api/author-tour-projects/translate',{fields:batch},'provider');if(!mounted.current||latest.current.identity!==identity)return;
    setDetails(previous=>{const old=previous.authorTranslations||{},next={...old.fields};for(const row of result.fields||[]){if(latest.current.fields[row.key]!==row.sourceText)continue;const before=next[row.key]||{},translations={...row.translations};if(before.editedLanguage)translations[before.editedLanguage]=row.sourceText;for(const [l,v] of Object.entries(before.manual||{}))translations[l]=v.text;next[row.key]={...before,sourceText:row.sourceText,sourceLanguage:row.sourceLanguage,translations};}return {...previous,authorTranslations:{...old,fields:next}};});setStatus('done');
   }catch{if(mounted.current&&latest.current.identity===identity){failed.current=signature;setStatus('error');}}
   finally{busy.current=false;if(!cancelled&&mounted.current)setRetry(x=>x+1);}
  },1200);return()=>{cancelled=true;clearTimeout(timer);};
 },[enabled,identity,lang,serialized,metadata,retry]);
 const manualEdit=(key,target,value)=>setDetails(previous=>{const old=previous.authorTranslations||{},before=old.fields?.[key]||{},sourceText=latest.current.fields[key]||'';return {...previous,authorTranslations:{...old,fields:{...old.fields,[key]:{...before,sourceText,originals:{...before.originals,[target]:value},manual:{...before.manual,[target]:{text:value,sourceText}},translations:{...before.translations,[target]:value}}}}};});
 const unlock=(key,target)=>{failed.current='';setDetails(previous=>{const old=previous.authorTranslations||{},before=old.fields?.[key]||{},manual={...before.manual},translations={...before.translations};delete manual[target];delete translations[target];return {...previous,authorTranslations:{...old,fields:{...old.fields,[key]:{...before,manual,translations}}}};});setRetry(x=>x+1);};
 const markReviewed=(key,target)=>setDetails(previous=>{const old=previous.authorTranslations||{},before=old.fields?.[key],manual=before?.manual?.[target];if(!manual)return previous;return {...previous,authorTranslations:{...old,fields:{...old.fields,[key]:{...before,manual:{...before.manual,[target]:{...manual,sourceText:latest.current.fields[key]||''}}}}}};});
 return {text,edit,status,manualEdit,unlock,markReviewed,retry:()=>{failed.current='';setRetry(x=>x+1);}};
}
