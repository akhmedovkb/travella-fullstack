import React,{useState,useEffect,useRef} from "react";
import {useDelivery,DeliverySummary} from "./BroadcastReview";
import axios from "axios";
import {mc} from "./moderationText";

const btn="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-40";
const labels={queue:"Очередь",load:"Открытие",save:"Сохранение",publish:"Публикация",broadcast:"Рассылка",draft:"Черновик"};
const reason={delivery:"Ошибка доставки",network:"Нет соединения",timeout:"Время ожидания истекло",response:"Неожиданный ответ",401:"Войдите снова",403:"Нет доступа",409:"Версия изменилась",429:"Слишком много запросов",503:"Сервис недоступен"};
export function activity(base,config,operation,id,error){
  const code=!error?"ok":error.response?.status||({ERR_NETWORK:"network",ETIMEDOUT:"timeout",ECONNABORTED:"timeout"})[error.code]||"response";
  axios.post(base+"/api/admin/moderation/activity",{operation,id,code:String(code)},{...config,timeout:4500}).catch(()=>{});
}

export function useChecks(base,token,items,enabled){
  const [result,set]=useState({});
  const ids=enabled?items.filter(s=>s.category?.startsWith("refused_")).map(s=>s.id).join(","):"";
  useEffect(()=>{
    if(!ids)return;
    const controller=new AbortController();
    axios.get(base+"/api/admin/moderation/check",{headers:{Authorization:"Bearer "+token},params:{ids},signal:controller.signal,timeout:12000})
      .then(({data})=>{if(!controller.signal.aborted)set({items,data});})
      .catch(()=>{if(!controller.signal.aborted)set({items,error:true});});
    return ()=>controller.abort();
  },[base,token,ids,items]);
  return ids&&result.items===items?result:{};
}

export function DuplicateNotice({check}){
  if(!check?.duplicates?.length)return null;
  return <div className="my-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-950">
    <b>{mc("Возможные дубли")}</b> · {check.duplicates.map(x=><div key={x.id}>
      #{x.id} · {mc(x.sameProvider?"тот же поставщик":"другой поставщик")}
      {x.changes?.map(c=><div key={c.role} className="font-semibold">
        {mc(c.role==="net"?"Цена для коллег":"Цена для туристов")} · #{x.id} {c.previous} {c.currency} → {mc("Эта карточка")} {c.value} {c.currency}
      </div>)}
    </div>)}
  </div>;
}

const reasonLabel=code=>mc(({NO_PROOF:"Нет подтверждения",BAD_PROOF:"Подтверждение нечитаемо",NO_DATES:"Даты",BAD_PRICE:"Цена",HOTEL_DETAILS:"Отель и размещение",NO_PHOTO:"Фото",MISSING_DETAILS:"Данные",WRONG_CATEGORY:"Категория",DUPLICATE:"Дубликат",OTHER:"Другое"})[code]||"—");
export function useQueueRatings(base,token,items,enabled){
 const [ratings,set]=useState({});
 useEffect(()=>{
   if(!enabled||!items.length)return;
   const c=new AbortController();
   axios.get(base+"/api/admin/moderation/report",{params:{days:30},headers:{Authorization:"Bearer "+token},signal:c.signal,timeout:15000})
    .then(({data})=>{if(!c.signal.aborted)set(Object.fromEntries(data.suppliers.map(s=>[s.provider_id,s])))})
    .catch(()=>{if(!c.signal.aborted)set({})});
   return ()=>c.abort();
 },[base,token,items,enabled]);
 return ratings;
}
export function SupplierBadge({s}){
 if(!s)return null;
 const advice={BAD_PRICE:"Сверьте обе цены и единицу расчёта",NO_DATES:"Сверьте даты поездки с бронью",NO_PROOF:"Приложите подтверждение брони",BAD_PROOF:"Пришлите чёткий скриншот брони",HOTEL_DETAILS:"Уточните отель, номер и питание",NO_PHOTO:"Добавьте фото отеля",DUPLICATE:"Проверьте ранее опубликованные услуги"};
 const top=s.recent?.find(r=>r.count>1)||s.recent?.[0];
 return <details className="my-2 rounded-lg bg-slate-50 p-2 text-xs">
  <summary className="cursor-pointer font-semibold">{mc("Без возвратов")} · {s.quality}% · {mc("Проверено")} {s.reviewed} · {mc("30 дней")}</summary>
  {s.recent?.map((r,i)=><div key={i} className="mt-1">#{r.id} · {new Date(r.date).toLocaleDateString()} · {reasonLabel(r.reason)}</div>)}
  {top&&<p className="mt-2 font-medium">{reasonLabel(top.reason)} × {top.count} · {mc(advice[top.reason]||"Проверьте данные вручную")}</p>}
 </details>;
}
export function SupplierHistory({base,token,providerId}){
  const [open,toggle]=useState(false);
  const [history,set]=useState(null);
  useEffect(()=>{
    if(!open||!providerId)return;
    const controller=new AbortController();
    set(null);
    axios.get(base+"/api/admin/moderation/report",{params:{days:30},headers:{Authorization:"Bearer "+token},signal:controller.signal,timeout:15000})
      .then(({data})=>{if(!controller.signal.aborted)set(data.suppliers?.find(s=>String(s.provider_id)===String(providerId))||{});})
      .catch(()=>{if(!controller.signal.aborted)set({error:true});});
    return ()=>controller.abort();
  },[open,base,token,providerId]);
  if(!providerId)return null;
  return <details onToggle={e=>toggle(e.currentTarget.open)} className="rounded-xl border bg-white p-3 text-sm">
    <summary className="cursor-pointer font-semibold">{mc("История поставщика")} · 30 {mc("дн.")}</summary>
    {!history?mc("Загрузка…"):history.error?mc("Отчёт недоступен"):!history.reviewed?mc("Нет решений за период"):
      <div className="mt-2 grid grid-cols-2 gap-2">
        <b className="col-span-2">{history.name} · #{providerId}</b>
        {Object.entries({"Без возвратов":history.quality+"%","Проверено":history.reviewed,"С замечаниями":history.affected,"Возвраты":history.returns,"Исправление, ч":history.hours??"—","Частая причина":reasonLabel(history.common_reason)}).map(([label,value])=>
          <div key={label} className="rounded-lg bg-slate-50 p-2">{mc(label)}<strong className="block">{value}</strong></div>)}
      </div>}
  </details>;
}

function Efficiency({data}){
  if(!data.daily?.length)return null;
  const expired=data.daily.reduce((n,d)=>n+Number(d.expired),0);
  const samples=data.stats.reduce((n,r)=>n+Number(r.samples||0),0);
  const seconds=data.stats.reduce((n,r)=>n+Number(r.duration||0),0);
  return <section className="space-y-3">
    <div className="grid gap-2 sm:grid-cols-3">
      {Object.entries({"Одобрено сегодня":data.daily[0].approved,"До решения, мин":samples?(seconds/samples/60).toFixed(1):"—","Срок истёк в очереди":expired}).map(([k,v])=>
        <div key={k} className="rounded-xl bg-slate-50 p-3 text-sm">{mc(k)}<strong className="block text-xl">{v}</strong></div>)}
    </div>
    <p className="text-xs text-slate-600">{mc("Время от открытия до решения по сеансам короче двух часов. Дни по Ташкенту.")}</p>
    <details className="rounded-xl border p-3">
      <summary className="cursor-pointer font-semibold">{mc("По дням и причинам возврата")}</summary>
      <ul className="my-2 flex flex-wrap gap-2">{data.reasons?.map(row=><li key={row.code} className="rounded bg-amber-50 px-2 py-1 text-sm">{reasonLabel(row.code)} · {row.n}</li>)}</ul>
      <div className="max-h-64 overflow-auto"><table className="w-full text-left text-sm">
        <thead><tr><th>{mc("Дата")}</th><th>{mc("Одобрено")}</th><th>{mc("Срок истёк в очереди")}</th></tr></thead>
        <tbody>{data.daily.map(day=><tr key={day.date} className="border-t"><td className="py-1">{day.date}</td><td>{day.approved}</td><td>{day.expired}</td></tr>)}</tbody>
      </table></div>
    </details>
  </section>;
}
function Report({base,token}){
  const [days,setDays]=useState(7),[data,set]=useState(null),[refresh,reload]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    set(null);
    axios.get(base+"/api/admin/moderation/report",{headers:{Authorization:"Bearer "+token},params:{days},signal:controller.signal,timeout:15000})
      .then(r=>{if(!controller.signal.aborted)set(r.data);}).catch(()=>{if(!controller.signal.aborted)set({error:true});});
    return ()=>controller.abort();
  },[base,token,days,refresh]);
  return <div className="space-y-3 border-t pt-3">
    <div className="flex flex-wrap gap-2">{[1,7,30].map(n=><button type="button" key={n} className={btn+" aria-pressed:bg-slate-900 aria-pressed:text-white"} aria-pressed={days===n} onClick={()=>setDays(n)}>{n} {mc("дн.")}</button>)}
      <button type="button" className={btn} onClick={()=>reload(n=>n+1)}>↻ {mc("Обновить")}</button></div>
    {!data?mc("Загрузка…"):data.error?mc("Отчёт недоступен"):<>
      <Efficiency data={data}/>
      <div className="overflow-auto"><table className="w-full whitespace-nowrap text-left text-sm"><thead><tr>{["Модератор","Открыто услуг","Опубликовано","Возвращено","До решения, мин"].map(k=><th className="p-2" key={k}>{mc(k)}</th>)}</tr></thead>
        <tbody>{data.stats?.map(r=><tr className="border-t" key={r.actor_id}>{["#"+r.actor_id,r.opened,r.approved,r.returned,r.seconds==null?"—":Math.round(r.seconds/6)/10].map((v,i)=><td key={i} className="p-2">{v}</td>)}</tr>)}</tbody></table></div>
      <p className="text-xs text-slate-500">{mc("Время от последнего открытия до решения в пределах двух часов. Прочерк означает, что замеров нет.")}</p>
      <details className="rounded-xl border p-3">
        <summary className="cursor-pointer font-bold">{mc("Качество поставщиков")} · {data.suppliers?.length||0}</summary>
        <p className="my-2 text-xs">{mc("Рейтинг — доля карточек без возврата за период. Время до повторной отправки указано в среднем.")}</p>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm">
          <thead><tr>{["Поставщик","Без возвратов","Проверено","С замечаниями","Возвраты","Частая причина","Исправление, ч"].map(h=><th className="px-2 py-2" key={h}>{mc(h)}</th>)}</tr></thead>
          <tbody>{data.suppliers?.map(s=><tr key={s.provider_id} className="border-t">
            <td className="p-2">{s.name} #{s.provider_id}</td><td className="p-2 font-bold">{s.quality}%</td>
            <td className="p-2">{s.reviewed}</td><td className="p-2">{s.affected}</td><td className="p-2">{s.returns}</td>
            <td className="p-2">{reasonLabel(s.common_reason)}</td>
            <td className="p-2">{s.hours??"—"}</td>
          </tr>)}</tbody>
        </table></div>
      </details>
      <h3 className="font-bold">{mc("Последние ошибки")} · {data.errors?.length||0}</h3>
      <div className="max-h-64 overflow-auto">{data.errors?.map((e,i)=><div className="border-t py-2 text-sm" key={i}>
        {new Date(e.created_at).toLocaleString()} · {mc("Модератор")} #{e.actor_id} · {mc(labels[e.operation])} {e.service_id?"#"+e.service_id:""} · <b>{mc(reason[e.code]||"Ошибка")} {/^\d+$/.test(e.code)&&e.code}</b>
      </div>)}</div>
    </>}
  </div>;
}

export function QueueTools({base,token,rows,checks,selected,setSelected,inspect,refresh,enabled}){
  const [report,toggle]=useState(false),[review,show]=useState(false),[busy,run]=useState(false),[results,setResults]=useState([]);
  const lock=useRef(false);
  useEffect(()=>show(false),[selected,checks.data,enabled]);
  const eligible=rows.filter(s=>s.category?.startsWith("refused_"));
  const list=eligible.filter(s=>selected.includes(s.id)).map(s=>{
    const check=checks.data?.[s.id],issues=inspect(s);
    if(!check?.checked||!s.edit_version||!s.provider_edit_version||check.version!==s.edit_version)issues.push(mc("Проверьте данные вручную"));
    if(check?.broadcasted)issues.push(mc("Уже отправлено в Telegram"));
    if(check?.busy)issues.push(mc("Есть редактор или черновик"));
    if(check?.duplicates?.length)issues.push(mc("Возможные дубли"));
    return {s,issues};
  });
  const ready=list.filter(x=>!x.issues.length);
  const delivery=useDelivery(review&&ready.length?0:null);
  const canSend=delivery.data&&!delivery.data.error;
  async function submit(){
    if(!canSend)return;
    if(!enabled||lock.current||!ready.length)return;
    lock.current=true;run(true);setResults([]);
    const config={headers:{Authorization:"Bearer "+token}};
    try{
      for(const {s} of ready){
        try{
          const {data}=await axios.post(base+"/api/admin/services/"+s.id+"/approve",
            {batch:true,version:s.edit_version,providerVersion:s.provider_edit_version},config);
          if(!data?.ok)throw Error();
          setResults(old=>[...old,"#"+s.id+" · "+mc("Опубликовано")+" · Telegram "+(data.broadcast?.ok?"✓":mc("Проверьте рассылку"))]);
        }catch(e){
          activity(base,config,"publish",s.id,e);
          setResults(old=>[...old,"#"+s.id+" · "+mc(e.response?.status===409?"Требуется повторная проверка":"Остановлено. Проверьте статус перед повтором.")]);
          if(e.response?.status!==409)break;
        }
      }
    }finally{setSelected([]);show(false);await refresh();run(false);lock.current=false;}
  }
  return <section className="mb-3 space-y-3 rounded-xl border bg-white p-3 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      {enabled&&eligible.length>0&&<>
        <button type="button" className={btn} onClick={()=>{show(false);setSelected(selected.length?[]:eligible.map(s=>s.id));}}>{mc(selected.length?"Снять выбор":"Выбрать отказы на странице")}</button>
        <button type="button" className={btn} disabled={!list.length} onClick={()=>show(!review)}>{mc("Проверить выбранные")} · {list.length}</button>
      </>}
      <button type="button" className={btn+" ml-auto"} aria-expanded={report} onClick={()=>toggle(!report)}>📊 {mc("Статистика и ошибки")}</button>
    </div>
    {checks.error&&<p role="alert">{mc("Не удалось проверить дубли")}</p>}
    {report&&<Report base={base} token={token}/>}
    {review&&enabled&&!!list.length&&<div className="space-y-2">
      {list.map(({s,issues})=><div className="border-t pt-2" key={s.id}>#{s.id} · {s.title} <span className={issues.length?"text-amber-800":"text-emerald-700"}>{issues.length?issues.join(" · "):"✓ "+mc("Готово")}</span></div>)}
      {!!ready.length&&<DeliverySummary state={delivery}/>}
      {!!ready.length&&<p className="font-bold">{mc("Будут опубликованы на сайте и отправлены в Telegram")} · {ready.map(x=>"#"+x.s.id).join(", ")}</p>}
      <button type="button" disabled={busy||!ready.length||!enabled||!canSend} className="rounded-lg bg-emerald-700 px-4 py-2 font-bold text-white disabled:opacity-40" onClick={submit}>{mc("Опубликовать и разослать")} · {ready.length}</button>
      <button type="button" className={btn} disabled={busy} onClick={()=>show(false)}>{mc("Отмена")}</button>
    </div>}
    {busy&&<div role="status" className="fixed inset-0 z-[6000] grid place-items-center bg-slate-900/80 text-lg text-white">{mc("Публикуем…")} {results.length} / {ready.length}</div>}
    {!!results.length&&<div role="status">{results.map(r=><p key={r}>{r}</p>)}</div>}
  </section>;
}
