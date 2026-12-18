import {trackActivity} from '../utils/activityTracker';
import {DemandStats,Criteria} from './WishTools';
import './WishTools.css';
import {ArrowUpRight,CalendarDays,ClipboardList,Plane,Hotel,Palmtree,BellOff,Check} from 'lucide-react';
import './OfferWishes.css';
import React,{useState,useEffect,useCallback,useRef} from 'react';
import {BellRing,Radio,ChevronDown} from 'lucide-react';
import {apiGet,apiPost} from '../api';

const url='/api/requests/wishes';

export default function OfferWishes({role,lang,initialTab='',preset={}}){
 const t=(ru,uz,en)=>lang==='uz'?uz:lang==='en'?en:ru;
 const [tab,show]=useState(initialTab),[data,set]=useState(),[busy,wait]=useState(false),[error,fail]=useState(''),[note,say]=useState('');
 const [category,pick]=useState('refused_tour');
 const seq=useRef(0);
 const types={refused_tour:t('Тур','Tur','Tour'),refused_hotel:t('Отель','Mehmonxona','Hotel'),refused_flight:t('Авиабилет','Aviachipta','Flight')};
 const load=useCallback(async(openBoard=false)=>{
   const n=++seq.current;
   try{const result=await apiGet(url,role);if(n===seq.current){set(result);fail('');
    if(openBoard===true&&role==='provider'&&crypto.randomUUID)apiPost(url,{action:'board',key:'web:'+crypto.randomUUID()},role).catch(()=>{})}}
   catch{if(n===seq.current)fail('load')}
 },[role]);
 useEffect(()=>{load();const timer=setInterval(()=>{if(!document.hidden)load()},60000);return ()=>{seq.current++;clearInterval(timer)}},[load]);
 async function save(body){
   wait(true);say('');
   try{
    await apiPost(url,body,role); if(body.drops)trackActivity('tour_price_alert',{serviceId:preset.id});
    if(body.propose)say(t('Предложение отмечено в подборке. Повторное уведомление не отправляем.','Taklif belgilandi. Qayta xabar yuborilmaydi.','Offer highlighted. No duplicate alert will be sent.'));
    else if(!body.close){say(t('Заявка активна. Проверяем предложения каждую минуту.','So‘rov faol. Har daqiqada tekshiramiz.','Request active. Checking every minute.'));show('mine')}
    await load();
   }catch(e){fail(body.propose?'proposal':e.status===409?'duplicate':'save')}finally{wait(false)}
 }
 const [any,setAny]=useState(!!preset.any);
 const [closing,confirmClose]=useState(null);
 const date=(s,year=true)=>new Date(s+'T12:00:00Z').toLocaleDateString(lang,{day:'numeric',month:'short',...(year?{year:'numeric'}:{}),timeZone:'UTC'});
 const count=new Set(data?.wishes.flatMap(w=>w.offers.filter(o=>!o.seen).map(o=>o.id))).size;
 const tabs={add:t('Сообщить о новых отказах','Yangi takliflardan xabar olish','Get offer alerts'),mine:t('Мои заявки','So‘rovlarim','My requests'),...(role==='provider'?{market:t('Что ищут','Talab','Demand')}: {})};
 const field='block w-full mt-1 rounded-xl border border-slate-200 bg-white p-2.5 text-sm text-slate-950';
 return <div className="ow-panel my-4 rounded-2xl bg-gradient-to-r from-slate-950 via-slate-900 to-cyan-950 p-2 text-sm text-white">
 <div className="ow-tabs">{Object.entries(tabs).map(([k,v])=>
 <button type="button" key={k} aria-expanded={tab===k} onClick={()=>{confirmClose(null);show(tab===k?'':k);say('');load(k==='market'&&tab!==k)}}
 className={'flex items-center gap-2 rounded-xl px-3 py-2.5 font-bold '+(tab===k?'bg-white text-slate-950':'text-white hover:bg-white/10')}>
 {k==='add'?<BellRing size={17} className="text-orange-400"/>:k==='market'?<Radio size={17}/>:<ClipboardList size={17}/>}{v}{k==='mine'&&count>0&&<span aria-label={t('Новые варианты','Yangi takliflar','New matches')+' '+count}>{count}</span>}<ChevronDown size={14}/></button>)}</div>
 {tab&&<div className="mt-2 rounded-xl bg-slate-50 p-2 sm:p-4 text-slate-800">
 {error&&<div role="alert" className="mb-3 text-red-700">{error==='proposal'?t('Проверьте, что заявка и услуга ещё актуальны.','Taklif va so‘rovni tekshiring.','Check request and offer availability.'):error==='load'?t('Не удалось загрузить заявки','Yuklab bo‘lmadi','Could not load requests'):error==='duplicate'?t('Такая заявка уже есть или достигнут лимит в 10 заявок','Takroriy so‘rov yoki 10 ta so‘rov chegarasi','Duplicate or 10 request limit reached'):t('Проверьте города и даты в пределах года','Shahar va sanalarni tekshiring','Check cities and dates within a year')} <button type="button" onClick={load} className="underline">{t('Обновить','Yangilash','Refresh')}</button></div>}
 {note&&<p role="status" className="mb-3 text-emerald-700">{note}</p>}
 {!data?!error&&'…':tab==='add'?<form onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);save({...Object.fromEntries(form),lang,any,flex:form.has('flex'),drops:form.has('drops')})}}>
 <p>{t('Проверим текущие и новые предложения. Поставщики увидят условия поиска без контактов. Лимит относится к цене в объявлении, которая может быть за одного туриста или за пакет.','Hozirgi va yangi takliflarni tekshiramiz. Yetkazib beruvchilar qidiruv shartlarini ko‘radi.','We check current and future offers. Suppliers see search criteria without contact details.')}</p>
 <div className="my-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
 <label>{t('Что ищете','Xizmat','Type')}<select name="category" value={category} onChange={e=>pick(e.target.value)} className={field}>{Object.entries(types).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 {category!=='refused_hotel'&&<label>{t('Откуда','Qayerdan','From')}<input name="origin" defaultValue={preset.origin} maxLength={50} placeholder={t('Любой город','Istalgan shahar','Any city')} className={field}/></label>}
 <label>{t('Город или страна','Shahar yoki davlat','City or country')}<input disabled={any} required minLength={2} maxLength={50} name="destination" defaultValue={preset.destination} placeholder={t('Фукуок','Phu Quoc','Phu Quoc')} className={field}/><span className="block mt-2"><input type="checkbox" checked={any} onChange={e=>setAny(e.target.checked)}/> {t('Любое направление','Istalgan yo‘nalish','Anywhere')}</span></label>
 {['start','end'].map((k,i)=><label key={k}>{i?t('Начало до','Boshlanishi gacha','Latest start'):t('Начало с','Boshlanishi dan','Earliest start')}<input required type="date" min={data.today} name={k} defaultValue={preset[k]} className={field}/></label>)}</div>
 <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
 <label>{t('Цена в объявлении до, USD','E’lon narxi, USD gacha','Max advertised price, USD')}<input type="number" min="1" max="1000000" name="budget" placeholder="—" className={field}/></label>
 <label>{t('Всего туристов','Sayyohlar soni','Total travelers')}<input type="number" min="1" max="50" name="guests" className={field} placeholder="—"/></label>
 {category!=='refused_flight'&&<>{[['stars',t('Отель от','Mehmonxona','Minimum stars'),[1,2,3,4,5]],['meal',t('Питание','Ovqatlanish','Meals'),['RO','BB','HB','FB','AI','UAI']]].map(([name,title,opts])=><label key={name}>{title}<select className={field} name={name}><option value="">—</option>{opts.map(v=><option key={v} value={v}>{v}{name==='stars'?'★':''}</option>)}</select></label>)}</>}
 </div>
 <div className="mb-4 flex flex-wrap gap-4">
 <label><input type="checkbox" name="flex"/> {t('Гибкие даты ±3 дня','Sanalar ±3 kun','Flexible dates ±3 days')}</label>
 <label><input type="checkbox" name="drops" defaultChecked={!!preset.drops}/> {t('Сообщать о снижении цены','Narx pasaysa xabar berish','Notify on price drops')}</label>
 </div>
 <div className="flex flex-wrap items-center gap-3"><button disabled={busy} className="rounded-xl bg-orange-600 px-5 py-3 font-bold text-white">{busy?'…':t('Создать заявку','So‘rov yaratish','Create request')}</button>
 <small>{data.telegram?t('Уведомления на сайте и в Telegram','Sayt va Telegram orqali','Website and Telegram alerts'):t('Уведомления на сайте. Telegram не подключён.','Faqat saytda. Telegram ulanmagan.','Website only. Telegram not connected.')}</small></div>
 </form>:<>
 {tab==='market'&&<DemandStats t={t} rows={data.demand}/>}
 {tab==='market'&&<p className="mb-3">{t('Опубликуйте подходящий отказ. После одобрения авторы получат уведомление.','Mos taklifni joylang. Tasdiqlangach, mualliflarga xabar beriladi.','Publish a matching offer. Requesters will be alerted after approval.')}</p>}
 {(tab==='mine'?data.wishes:data.demand).length===0&&<div className="ow-empty">{t('Активных заявок пока нет','Faol so‘rovlar yo‘q','No active requests')}
 {tab==='mine'&&<button type="button" onClick={()=>show('add')}>＋ {t('Создать заявку','So‘rov yaratish','Create request')}</button>}</div>}
 {(tab==='mine'?data.wishes:data.demand).map((w,i)=>{
 const Icon=w.category==='refused_hotel'?Hotel:w.category==='refused_flight'?Plane:Palmtree;
 const fresh=w.offers?.filter(o=>!o.seen).length;
 return <article className="ow-request" key={w.id||i}>
  <div className="ow-head">
   <span className="ow-icon"><Icon size={23}/></span>
   <div><small>{types[w.category]}</small>
    <h3>{w.origin&&w.origin+' → '}{w.destination==='*'?t('Любое направление','Istalgan yo‘nalish','Anywhere'):w.destination}</h3>
   </div>
   <div className="ow-dates"><CalendarDays size={16}/>{w.start===w.end?date(w.start):date(w.start,w.start.slice(0,4)!==w.end.slice(0,4))+' — '+date(w.end)}</div>
   {w.amount?<b className="ow-amount">{t('Заявок','So‘rovlar','Requests')} · {w.amount}</b>:
   <button type="button" className="ow-close" aria-expanded={closing===w.id} onClick={()=>confirmClose(closing===w.id?null:w.id)}><BellOff size={15}/>{t('Закрыть заявку','Yopish','Close request')}</button>}
  </div>
  <Criteria p={w.prefs} t={t}/>
  {w.amount&&<div className="ow-match-tools">
   <span>{t('Подходящих предложений','Mos takliflar','Matching offers')} · {w.supply}{w.supply<w.amount&&<b className="ml-2 text-orange-700">{t('Спрос выше предложения','Talab yuqori','Demand exceeds supply')}</b>}</span>
   {w.own?.length?<details><summary>{t('Предложить свой отказ','Taklif yuborish','Suggest my offer')}</summary>
    {w.own.map(o=><button type="button" key={o.id} disabled={busy} onClick={()=>save({propose:w.key,service:o.id})}>{date(o.date)} · {o.name} #{o.id} →</button>)}
   </details>:<a href="/dashboard/services/my">{t('Мои услуги','Xizmatlarim','My offers')} →</a>}
  </div>}
  {w.id&&closing===w.id&&<div className="ow-confirm" role="group">
   {t('Закрыть заявку и отключить уведомления?','So‘rov yopilsinmi?','Close request and stop alerts?')}
   <button type="button" onClick={()=>confirmClose(null)}>{t('Оставить','Qoldirish','Keep')}</button>
   <button type="button" disabled={busy} onClick={()=>{confirmClose(null);save({close:w.id})}}>{t('Да, закрыть','Ha, yopish','Yes, close')}</button>
  </div>}
  {w.offers&&<div className="ow-matches">
   {!w.offers.length?<span>{t('Ищем варианты. Сообщим, когда появится подходящий.','Mos taklif topilganda xabar beramiz.','We’ll notify you when an offer matches.')}</span>:
   <><div className="ow-summary">{t('Найдено вариантов','Topilgan takliflar','Matching offers')} · {w.offers.length}
    {fresh>0&&<span>{t('Новых','Yangi','New')} · {fresh}</span>}</div>
    <div className="ow-grid">{[...w.offers].sort((a,b)=>a.date.localeCompare(b.date)).map(o=>
     <a key={o.id} data-new={!o.seen} href={'/marketplace?opened='+o.id+'&wish='+w.id} target="_blank" rel="noreferrer" onClick={()=>apiPost(url,{seen:w.id,service:o.id},role).then(load).catch(()=>fail('load'))}>
      <span>{o.seen?<><Check size={14}/>{t('Открыто','Ko‘rilgan','Viewed')}</>:t('Новое','Yangi','New')}<ArrowUpRight size={17}/></span>
      {o.image&&<img loading="lazy" referrerPolicy="no-referrer" alt="" src={o.image} onError={e=>e.target.hidden=true}/>}
      {o.proposed&&<b>{t('Выбор поставщика','Yetkazib beruvchi taklifi','Supplier pick')}</b>}
      <strong>{date(o.date)}</strong>
      {o.name&&<b title={o.name}>{o.name}</b>}
      {o.price&&<strong>{o.price.toLocaleString(lang)} {o.currency} {o.basis==='person'?' / 👤':''}{o.period==='night'?' / 🌙':''}</strong>}
      <small>{o.meal&&'🍽 '+o.meal+' · '}#{o.id}</small>
     </a>)}</div></>}
  </div>}
 </article>})}
 </>}
 </div>}
 </div>
}
