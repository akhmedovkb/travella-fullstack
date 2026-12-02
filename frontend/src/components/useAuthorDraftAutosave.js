import {hasAuthorDraftContent,authorDraftFingerprint} from '../utils/authorDraftState.mjs';

import {useEffect,useLayoutEffect,useRef,useState} from 'react';
const DB='travella-author-drafts';
function database(){return new Promise((resolve,reject)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore('drafts');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function read(key){const db=await database();try{return await new Promise((resolve,reject)=>{const r=db.transaction('drafts').objectStore('drafts').get(key);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}finally{db.close();}}
async function write(key,value){const db=await database();try{await new Promise((resolve,reject)=>{const t=db.transaction('drafts','readwrite');t.objectStore('drafts').put(value,key);t.oncomplete=resolve;t.onerror=()=>reject(t.error);});}finally{db.close();}}
export async function clearAuthorDraft(accountId,serviceKey='new'){
 const key='travella:author-draft:'+accountId+':'+serviceKey;try{localStorage.removeItem(key);}catch{}
 const db=await database();try{await new Promise((resolve,reject)=>{const t=db.transaction('drafts','readwrite');t.objectStore('drafts').delete(key);t.oncomplete=resolve;t.onerror=()=>reject(t.error);});}finally{db.close();}
}
export default function useAuthorDraftAutosave({enabled,accountId,serviceKey,value,restore,serverUpdatedAt}){
 const [status,setStatus]=useState('idle'),[ready,setReady]=useState(false);
 const callbacks=useRef({restore});callbacks.current={restore};
 const key=accountId?'travella:author-draft:'+accountId+':'+serviceKey:null;
 const current=useRef(null),saved=useRef(''),generation=useRef(0);
 const fingerprint=authorDraftFingerprint(value),hasContent=serviceKey!=='new'||hasAuthorDraftContent(value);
 useEffect(()=>{setReady(false);saved.current='';const g=++generation.current;if(!enabled||!key)return;let alive=true;(async()=>{
  let emergency=null,stored=null;try{emergency=JSON.parse(localStorage.getItem(key)||'null');}catch{}try{stored=await read(key);}catch{}
  const recovered=emergency&&(!stored||emergency.at>stored.at)?{...emergency,value:{...emergency.value,images:stored?.value?.images||value.images}}:stored;
  if(!alive||g!==generation.current)return;
  if(recovered&&(serviceKey!=='new'||hasAuthorDraftContent(recovered.value))&&(recovered.dirty||recovered.at>Number(new Date(serverUpdatedAt||0)))){callbacks.current.restore(recovered.value);setStatus('restored');}else saved.current=fingerprint;
  setReady(true);
 })();return()=>{alive=false;};},[enabled,key]);
 useLayoutEffect(()=>{if(!enabled||!key||!ready)return;if(!hasContent){current.current=null;setStatus('empty');return;}const entry={at:Date.now(),dirty:saved.current!==fingerprint,value};current.current={key,entry,fingerprint};
  // Synchronous text checkpoint protects the final keystroke during a close. Images use IndexedDB.
  try{localStorage.setItem(key,JSON.stringify({...entry,value:{...value,images:undefined}}));}catch{}
  let alive=true;write(key,entry).then(()=>{if(alive)setStatus(s=>s==='saving'?'saving':entry.dirty?'local':'saved');}).catch(()=>{if(alive)setStatus('local-error');});
  return()=>{alive=false;};
 },[enabled,key,ready,fingerprint,hasContent]);
 // Server drafts are saved only by explicit editor actions. Local recovery stays automatic.
 useEffect(()=>{const flush=()=>{const c=current.current;if(c)try{localStorage.setItem(c.key,JSON.stringify({...c.entry,value:{...c.entry.value,images:undefined}}));}catch{}};window.addEventListener('pagehide',flush);window.addEventListener('travella:before-language-change',flush);return()=>{window.removeEventListener('pagehide',flush);window.removeEventListener('travella:before-language-change',flush);};},[]);
 const markSaved=()=>{saved.current=fingerprint;const c=current.current;if(c?.fingerprint===fingerprint){c.entry.dirty=false;try{localStorage.setItem(c.key,JSON.stringify({...c.entry,value:{...c.entry.value,images:undefined}}));}catch{}write(c.key,c.entry).catch(()=>{});}setStatus(c?.fingerprint===fingerprint?'saved':'local');};
 return {status:!hasContent?'empty':status,canSave:ready&&hasContent&&saved.current!==fingerprint&&status!=='saving',markSaved};
}
