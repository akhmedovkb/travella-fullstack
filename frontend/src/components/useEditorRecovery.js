import {useEffect,useRef,useState} from 'react';
import {readEditorBackup} from '../utils/moderationEditor';
export default function useEditorRecovery({storageKey,baseline,snapshot,enabled,onRestore}){
 const [offer,setOffer]=useState(null),[failed,setFailed]=useState(false);const ready=useRef(''),blocked=useRef(false);
 useEffect(()=>{ready.current='';setFailed(false);setOffer(null);blocked.current=false;if(!enabled||!storageKey||!baseline)return;try{const raw=sessionStorage.getItem(storageKey);if(raw){const saved=readEditorBackup(raw);if(saved&&saved.snapshot!==baseline){setOffer({...saved,compatible:saved.baseline===baseline});blocked.current=true;}else sessionStorage.removeItem(storageKey);}}catch{setFailed(true);}ready.current=storageKey;},[storageKey,baseline,enabled]);
 useEffect(()=>{if(!enabled||!storageKey||!baseline||ready.current!==storageKey||blocked.current)return;if(snapshot===baseline){try{sessionStorage.removeItem(storageKey);}catch{}return;}const save=()=>{try{sessionStorage.setItem(storageKey,JSON.stringify({baseline,snapshot,at:Date.now()}));setFailed(false);}catch{setFailed(true);}};save();},[storageKey,snapshot,baseline,enabled]);
 const clear=()=>{try{if(storageKey)sessionStorage.removeItem(storageKey);}catch{}blocked.current=false;setOffer(null);};
 return {offer,failed,clear,restore:()=>{if(!offer?.compatible)return;onRestore(JSON.parse(offer.snapshot));clear();}};
}
