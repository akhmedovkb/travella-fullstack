import {useEffect,useState} from 'react';

export function useTikkaUpdate(){
  const [available,setAvailable]=useState(false);
  useEffect(()=>{
    if(!('serviceWorker' in navigator)||!window.isSecureContext)return;
    let disposed=false,registration,lastCheck=0;
    let controller=navigator.serviceWorker.controller;
    const changed=()=>{
      const next=navigator.serviceWorker.controller;
      if(controller&&next!==controller)setAvailable(true);
      controller=next;
    };
    const check=()=>{
      if(document.visibilityState!=='visible'||!navigator.onLine||!registration||Date.now()-lastCheck<30000)return;
      lastCheck=Date.now();registration.update().catch(()=>{});
    };
    navigator.serviceWorker.addEventListener('controllerchange',changed);
    navigator.serviceWorker.register('/tikka/sw.js',{scope:'/tikka/',updateViaCache:'none'}).then(value=>{
      if(disposed)return;registration=value;check();
    }).catch(()=>{});
    window.addEventListener('focus',check);
    window.addEventListener('pageshow',check);
    window.addEventListener('online',check);
    document.addEventListener('visibilitychange',check);
    const timer=setInterval(check,60000);
    return()=>{
      disposed=true;clearInterval(timer);
      navigator.serviceWorker.removeEventListener('controllerchange',changed);
      window.removeEventListener('focus',check);
      window.removeEventListener('pageshow',check);
      window.removeEventListener('online',check);
      document.removeEventListener('visibilitychange',check);
    };
  },[]);
  return {available,apply:()=>{
    if(window.confirm('Перед обновлением сохраните изменения в открытой форме. Обновить приложение сейчас?'))window.location.reload();
  }};
}
