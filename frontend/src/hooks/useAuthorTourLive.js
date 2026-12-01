import {useEffect,useRef} from 'react';
// Serialize refreshes and ignore unmounted requests. Resume immediately on focus.
export default function useAuthorTourLive(key,refresh,enabled=true){
 const current=useRef(refresh);current.current=refresh;
 useEffect(()=>{if(!enabled||!key)return;let stopped=false,running=false;const tick=async()=>{if(stopped||running||document.visibilityState==='hidden')return;running=true;try{await current.current(()=>!stopped);}catch{/* Keep the last successful data during a connection interruption. */}finally{running=false;}};const timer=setInterval(tick,6000);window.addEventListener('focus',tick);window.addEventListener('author-tour-update',tick);document.addEventListener('visibilitychange',tick);return()=>{stopped=true;clearInterval(timer);window.removeEventListener('focus',tick);window.removeEventListener('author-tour-update',tick);document.removeEventListener('visibilitychange',tick);};},[key,enabled]);
}
