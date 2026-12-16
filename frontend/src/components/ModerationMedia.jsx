import React,{useState,useEffect,useRef} from 'react';
import axios from 'axios';
import ServiceImageViewer from './ServiceImageViewer';
import {mc} from './moderationText';

const base=(import.meta.env.VITE_API_BASE_URL||'').replace(/\/+$/,'');
function useQueueImage(src,thumb,visible){
  const [loaded,set]=useState(null);
  const match=/^queue-image:(\d+):([a-f0-9]{64})$/.exec(src||"");
  useEffect(()=>{
    if(!match||!visible)return;
    const controller=new AbortController();
    let url;
    axios.get(base+'/api/admin/services/'+match[1]+'/queue-image/'+match[2],{
      headers:{Authorization:'Bearer '+localStorage.getItem('token')},params:{size:thumb?'thumb':'full'},
      responseType:'blob',signal:controller.signal,timeout:45000
    }).then(({data})=>{
      if(controller.signal.aborted)return;
      url=URL.createObjectURL(data);
      set({src,url});
    }).catch(()=>{if(!controller.signal.aborted)set({src,url:false});});
    return ()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
  },[src,thumb,visible]);
  return !match?src:loaded?.src===src?loaded.url:null;
}

export function QueueImage({src,...props}){
  const ref=useRef(null),[visible,set]=useState(false);
  const url=useQueueImage(src,true,visible);
  useEffect(()=>{
    if(!ref.current)return;
    if(!window.IntersectionObserver){set(true);return;}
    const watch=new IntersectionObserver(entries=>{
      if(entries.some(e=>e.isIntersecting)){set(true);watch.disconnect();}
    },{rootMargin:"160px"});
    watch.observe(ref.current);
    return ()=>watch.disconnect();
  },[src]);
  if(!url)return <span ref={ref} className={"inline-grid place-items-center "+props.className}>{url===false?"📎":"…"}</span>;
  return <img {...props} src={url} loading="lazy"/>;
}

export function QueueViewer({image,onClose}){
  const url=useQueueImage(image,false,true);
  useEffect(()=>{
    if(!image||url)return;
    const key=e=>{if(e.key==="Escape")onClose();};
    window.addEventListener("keydown",key);
    return ()=>window.removeEventListener("keydown",key);
  },[image,url,onClose]);
  if(!image)return null;
  if(url)return <ServiceImageViewer image={url} onClose={onClose}/>;
  return <div className="fixed inset-0 z-[8000] grid place-items-center bg-slate-950/90 text-white">
    <button type="button" className="rounded-xl border p-4" onClick={onClose}>
      {mc(url===false?"⚠️ Не удалось загрузить изображение. Закройте просмотр и попробуйте ещё раз.":"Загрузка…")} · {mc("Закрыть")}
    </button>
  </div>;
}
