import React,{useState,useEffect,useCallback,useRef} from 'react';
import {BellRing,Radio,ChevronDown} from 'lucide-react';
import {apiGet,apiPost} from '../api';

const url='/api/requests/wishes';
const date=s=>s.split('-').reverse().join('.');
export default function OfferWishes({role,lang}){
 const t=(ru,uz,en)=>lang==='uz'?uz:lang==='en'?en:ru;
 const [tab,show]=useState(''),[data,set]=useState(),[busy,wait]=useState(false),[error,fail]=useState(''),[note,say]=useState('');
 const [category,pick]=useState('refused_tour');
 const seq=useRef(0);
 const types={refused_tour:t('Тур','Tur','Tour'),refused_hotel:t('Отель','Mehmonxona','Hotel'),refused_flight:t('Авиабилет','Aviachipta','Flight')};
 const load=useCallback(async()=>{
   const n=++seq.current;
   try{const result=await apiGet(url,role);if(n===seq.current){set(result);fail('')}}
   catch{if(n===seq.current)fail('load')}
 },[role]);
 useEffect(()=>{load();const timer=setInterval(()=>{if(!document.hidden)load()},60000);return ()=>{seq.current++;clearInterval(timer)}},[load]);
 async function save(body){
   wait(true);say('');
   try{
    await apiPost(url,body,role);
    if(!body.close){say(t('Заявка активна. Проверяем предложения каждую минуту.','So‘rov faol. Har daqiqada tekshiramiz.','Request active. Checking every minute.'));show('mine')}
    await load();
   }catch(e){fail(e.status===409?'duplicate':'save')}finally{wait(false)}
 }
 const count=new Set(data?.wishes.flatMap(w=>w.offers.filter(o=>!o.seen).map(o=>o.id))).size;
 const tabs={add:t('Сообщить о новых отказах','Yangi takliflardan xabar olish','Get offer alerts'),mine:t('Мои заявки','So‘rovlarim','My requests')+(count?' · '+count:''),...(role==='provider'?{market:t('Что ищут','Talab','Demand')}: {})};
 const field='block w-full mt-1 rounded-xl border border-slate-200 bg-white p-2.5 text-sm text-slate-950';
 return <div className="my-4 rounded-2xl bg-gradient-to-r from-slate-950 via-slate-900 to-cyan-950 p-2 text-sm text-white">
 <div className="flex flex-wrap gap-1">{Object.entries(tabs).map(([k,v])=>
 <button type="button" key={k} aria-expanded={tab===k} onClick={()=>{show(tab===k?'':k);say('');load()}}
 className={'flex items-center gap-2 rounded-xl px-3 py-2.5 font-bold '+(tab===k?'bg-white text-slate-950':'text-white hover:bg-white/10')}>
 {k==='add'?<BellRing size={17} className="text-orange-400"/>:k==='market'?<Radio size={17}/>:null}{v}<ChevronDown size={14}/></button>)}</div>
 {tab&&<div className="mt-2 rounded-xl bg-slate-50 p-4 text-slate-800">
 {error&&<div role="alert" className="mb-3 text-red-700">{error==='load'?t('Не удалось загрузить заявки','Yuklab bo‘lmadi','Could not load requests'):error==='duplicate'?t('Такая заявка уже есть или достигнут лимит в 10 заявок','Takroriy so‘rov yoki 10 ta so‘rov chegarasi','Duplicate or 10 request limit reached'):t('Проверьте города и даты в пределах года','Shahar va sanalarni tekshiring','Check cities and dates within a year')} <button type="button" onClick={load} className="underline">{t('Обновить','Yangilash','Refresh')}</button></div>}
 {note&&<p role="status" className="mb-3 text-emerald-700">{note}</p>}
 {!data?!error&&'…':tab==='add'?<form onSubmit={e=>{e.preventDefault();save({...Object.fromEntries(new FormData(e.currentTarget)),lang})}}>
 <p>{t('Проверим текущие и новые предложения. Поставщики увидят направление и даты без ваших контактов.','Hozirgi va yangi takliflarni tekshiramiz. Yetkazib beruvchilar faqat yo‘nalish va sanalarni ko‘radi.','We check current and future offers. Suppliers see the route and dates without contact details.')}</p>
 <div className="my-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
 <label>{t('Что ищете','Xizmat','Type')}<select name="category" value={category} onChange={e=>pick(e.target.value)} className={field}>{Object.entries(types).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 {category!=='refused_hotel'&&<label>{t('Откуда','Qayerdan','From')}<input name="origin" maxLength={50} placeholder={t('Любой город','Istalgan shahar','Any city')} className={field}/></label>}
 <label>{t('Город или страна','Shahar yoki davlat','City or country')}<input required minLength={2} maxLength={50} name="destination" placeholder={t('Фукуок','Phu Quoc','Phu Quoc')} className={field}/></label>
 {['start','end'].map((k,i)=><label key={k}>{i?t('Начало до','Boshlanishi gacha','Latest start'):t('Начало с','Boshlanishi dan','Earliest start')}<input required type="date" min={data.today} name={k} className={field}/></label>)}</div>
 <div className="flex flex-wrap items-center gap-3"><button disabled={busy} className="rounded-xl bg-orange-600 px-5 py-3 font-bold text-white">{busy?'…':t('Создать заявку','So‘rov yaratish','Create request')}</button>
 <small>{data.telegram?t('Уведомления на сайте и в Telegram','Sayt va Telegram orqali','Website and Telegram alerts'):t('Уведомления на сайте. Telegram не подключён.','Faqat saytda. Telegram ulanmagan.','Website only. Telegram not connected.')}</small></div>
 </form>:<>
 {tab==='market'&&<p className="mb-3">{t('Опубликуйте подходящий отказ. После одобрения авторы получат уведомление.','Mos taklifni joylang. Tasdiqlangach, mualliflarga xabar beriladi.','Publish a matching offer. Requesters will be alerted after approval.')}</p>}
 {(tab==='mine'?data.wishes:data.demand).length===0&&t('Активных заявок пока нет','Faol so‘rovlar yo‘q','No active requests')}
 {(tab==='mine'?data.wishes:data.demand).map((w,i)=><div key={w.id||i} className="flex flex-wrap items-center gap-3 border-t py-3">
 <b className="capitalize">{types[w.category]} · {w.origin&&w.origin+' → '}{w.destination}</b>
 <span>{date(w.start)} — {date(w.end)}</span>
 {w.amount?<strong className="rounded-full bg-cyan-100 px-3 py-1">{t('Заявок','So‘rovlar','Requests')} · {w.amount}</strong>:<>
 {w.offers.length===0&&<small>{t('Ищем совпадения','Qidirilmoqda','Watching')}</small>}
 {w.offers.map(o=><a key={o.id} className="font-semibold text-blue-700 underline" href={'/marketplace?opened='+o.id} target="_blank" rel="noreferrer" onClick={()=>apiPost(url,{seen:w.id,service:o.id},role).then(load).catch(()=>fail('load'))}>{!o.seen&&'🔔 '}{date(o.date)} · #{o.id}</a>)}
 <button disabled={busy} type="button" className="ml-auto text-red-700" onClick={()=>{if(window.confirm(t('Закрыть заявку и отключить уведомления?','So‘rov yopilsinmi?','Close request and stop alerts?')))save({close:w.id})}}>{t('Закрыть заявку','Yopish','Close request')}</button></>}
 </div>)}
 </>}
 </div>}
 </div>
}
