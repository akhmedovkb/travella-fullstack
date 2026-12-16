import React,{useEffect,useState} from "react";
import axios from "axios";
import {mc} from "./moderationText";

export function useDelivery(id){
 const [data,set]=useState(null);
 const [tick,reload]=useState(0);
 useEffect(()=>{
   if(id==null)return;
   const controller=new AbortController();
   const base=(import.meta.env.VITE_API_BASE_URL||"").replace(/\/+$/,"");
   axios.get(base+"/api/admin/moderation/broadcasts",{params:{id},headers:{Authorization:"Bearer "+localStorage.getItem("token")},signal:controller.signal,timeout:15000})
     .then(r=>{if(!controller.signal.aborted)set({...r.data,id,tick})})
     .catch(()=>{if(!controller.signal.aborted)set({error:true,id,tick})});
   return ()=>controller.abort();
 },[id,tick]);
 return {data:data?.id===id&&data?.tick===tick?data:null,reload:()=>reload(n=>n+1)};
}
export function DeliverySummary({state,expanded=false}){
 const {data,reload}=state;
 if(!data)return <p role="status">{mc("Загрузка…")}</p>;
 if(data.error)return <button type="button" onClick={reload}>{mc("Отчёт недоступен")} · ↻ {mc("Обновить")}</button>;
 const rows=[...(data.history||[]),...(data.previous||[])];
 return <div className="rounded-xl bg-sky-50 p-3 text-sm text-slate-900">
   <b>Telegram · {mc("Получатели")} ≈ {data.total}</b>
   <div>{mc("👤 Турист")} · {data.clients}　{mc("🤝 Коллега")} · {data.providers}</div>
   {!!rows.length&&<details open={expanded}>
    <summary className="mt-2 cursor-pointer font-bold text-amber-900">⚠ {mc("Ранее уже запускали рассылку")} · {rows.length}</summary>
    <div className="max-h-44 overflow-auto">
      {rows.map((r,i)=><div key={i} className="border-t py-2">
        {new Date(r.started_at).toLocaleString('ru-RU',{timeZone:'Asia/Tashkent'})} · {r.retry_of?mc("Повтор"):mc("Рассылка")}
        <div>{r.id&&!r.finished_at?mc("Нет итогов"):mc("Доставлено")+" "+(r.delivered??"—")+" / "+(r.recipients??"—")+" · "+mc("Ошибки")+" "+(r.failed??"—")}</div>
      </div>)}
    </div>
   </details>}
 </div>;
}
export function BroadcastDialog({service,onClose,onSend,busy}){
 const state=useDelivery(service.id);
 const latest=state.data?.history?.[0];
 const count=latest?.finished_at?latest.eligible:0;
 return <div className="fixed inset-0 z-[6500] grid place-items-center bg-black/60 p-3">
  <section role="dialog" aria-modal="true" className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-5">
   <h2 className="font-bold">{mc("История рассылок")} · #{service.id}</h2>
   <DeliverySummary state={state} expanded/>
   {state.data&&!state.data.error&&!count&&<p>{mc("Нет подтверждённого списка недоставленных сообщений")}</p>}
   <div className="flex flex-wrap justify-end gap-3">
    <button type="button" disabled={busy} onClick={onClose}>{mc("Закрыть")}</button>
    {count>0&&<button type="button" className="rounded-xl bg-blue-700 p-3 text-white" disabled={busy} onClick={()=>onSend(service,latest.id)}>{mc("Повторить только недоставленные")} · {count}</button>}
   </div>
  </section>
 </div>;
}
