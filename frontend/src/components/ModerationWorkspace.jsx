import React,{useEffect,useRef,useState} from "react";
import {mc} from "./moderationText";

function sorted(_,value){
  if(!value||typeof value!=="object"||Array.isArray(value))return value;
  return Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]]));
}

export default function ModerationWorkspace({api,url,token,version,providerVersion,snapshot,baseline,localOffer,onApply,onPrevious,control}) {
  const [state,set]=useState({});
  const [retry,reconnect]=useState(0);
  const session=useRef(null);
  const [deleting,setDeleting]=useState(false);
  const [confirm,setConfirm]=useState(false);
  useEffect(()=>{
    const s={id:crypto.randomUUID(),alive:true,chain:Promise.resolve(),revision:null};
    session.current=s;
    const patch=values=>{if(s.alive)set(old=>({...old,...values}));};
    const send=async(action,extra={})=>(await api.post(url,{action,version,providerVersion,session:s.id,...extra},
      {headers:{Authorization:"Bearer "+token},timeout:10000})).data;
    const failed=e=>patch(e.response?.status===409?{conflict:true}:{error:true});
    s.write=value=>{
      s.chain=s.chain.then(async()=>{
        if(value===null && !s.revision)return;
        const result=await send(value===null?"discard":"save",{revision:s.revision,snapshot:value});
        s.revision=result.revision||null;
        patch({saved:value?JSON.stringify(value):null,draft:null,error:false});
        return true;
      }).catch(e=>{failed(e);return false;});
      return s.chain;
    };
    control.current={discard:()=>s.write(null)};
    let busy=false;
    async function poll(action){
      if(busy)return;
      busy=true;
      try {
        const data=await send(action);
        if(!s.alive)return;
        if(action==="open"){
          s.revision=data.draft?.revision||null;
          patch({ready:true,draft:data.draft,previous:data.previous});
        }
        patch({editors:data.editors,offline:false});
      }catch(e){if(action==="open"||e.response?.status===409)failed(e);else patch({offline:true});}
      finally{busy=false;}
    }
    set({});
    poll("open");
    const timer=setInterval(()=>poll("pulse"),25000);
    return ()=>{s.alive=false;control.current=null;clearInterval(timer);send("leave").catch(()=>{});};
  },[url,version,providerVersion,token,retry,api,control]);

  const dirty=snapshot!==baseline;
  const {draft,previous,ready,conflict,error,saved}=state;
  useEffect(()=>{
    if(draft&&dirty&&draft.payload.providerVersion===providerVersion&&
      JSON.stringify(draft.payload.snapshot,sorted)===JSON.stringify(JSON.parse(snapshot),sorted)){
      set(old=>({...old,draft:null,saved:snapshot}));
    }
  },[draft,dirty,providerVersion,snapshot]);
  const blocked=!ready||conflict||error||draft||localOffer;
  useEffect(()=>{
    if(blocked||snapshot===saved||(!dirty&&!saved))return;
    const timer=setTimeout(()=>session.current.write(dirty?JSON.parse(snapshot):null),900);
    return ()=>clearTimeout(timer);
  },[snapshot,dirty,blocked,saved,retry]);

  useEffect(()=>{
    const s=session.current;
    if(blocked||!dirty||!s)return;
    control.current.keep=()=>s.write(JSON.parse(snapshot));
    return ()=>{if(control.current)delete control.current.keep;};
  },[blocked,dirty,snapshot,control,retry]);
  const button="rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold disabled:opacity-50";
  const time=item=>new Date(item.touched).toLocaleString(undefined,{dateStyle:"short",timeStyle:"short"});
  return <section className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">
    <div role="status">
      {conflict?mc("⚠️ Версия изменилась. Скопируйте правки и откройте карточку заново."):
       error?mc("⚠️ Серверная копия недоступна. Сохраните услугу вручную."):
       !ready?mc("Проверяем черновики…"):
       draft?mc(dirty?"Серверная копия отличается. Выберите версию перед правкой.":"☁️ Есть черновик на сервере"):
       localOffer?mc("Выберите, что делать с локальной копией."):
       dirty?(saved===snapshot?mc("☁️ Черновик сохранён на 24 часа. Карточка без изменений."):mc("Сохраняем черновик…")):
       mc("☁️ Автосохранение включено · 24 часа")}
    </div>
    {error&&<button type="button" className={button} onClick={()=>reconnect(n=>n+1)}>{mc("Повторить")}</button>}
    {state.offline?<p>{mc("Нет данных о других редакторах")}</p>:!!state.editors?.length&&
      <p className="font-semibold text-amber-800">{mc("Сейчас редактируют")} · {state.editors.map(id=>"#"+id).join(", ")}</p>}
    {draft&&!conflict&&<div className="flex flex-wrap items-center gap-2">
      <span>{time(draft)}</span>
      {draft.payload.providerVersion===providerVersion?
        <button type="button" className={button} disabled={dirty} onClick={()=>{
          onApply(draft.payload.snapshot);set(old=>({...old,draft:null,saved:JSON.stringify(draft.payload.snapshot)}));
        }}>{mc("Открыть серверную копию")}</button>:<span>{mc("Данные поставщика изменились")}</span>}
      {dirty&&<button type="button" className={button} onClick={()=>session.current.write(JSON.parse(snapshot))}>{mc("Оставить правки из формы")}</button>}
      <button type="button" className={button} onClick={()=>deleting?session.current.write(null):setDeleting(true)}>{deleting?mc("Удалить копию?"):mc("Удалить серверную копию")}</button>
    </div>}
    {previous&&!blocked&&!dirty&&<div className="flex flex-wrap items-center gap-2">
      <button type="button" className={button} onClick={()=>setConfirm(!confirm)}>{mc("↩ Предыдущая версия")} · {time(previous)}</button>
      {confirm&&<><p>{mc("Вернуть поля и фото в форму? Контакты и подтверждения останутся текущими. Проверьте изменения перед сохранением.")}</p>
      <button type="button" className={button} onClick={()=>{onPrevious(previous.payload);setConfirm(false);}}>{mc("Вернуть в форму")}</button></>}
    </div>}
  </section>;
}
