import React,{useState,useEffect} from 'react';
import {apiPost} from '../api';
import {TrendingDown,Send,MousePointerClick,ClipboardCheck,Users,TrendingUp,Calendar,Wallet,Search} from 'lucide-react';

export function BuyerCount({category,details,lang}){
 const [count,set]=useState(null);
 const t=(ru,uz,en)=>lang==='uz'?uz:lang==='en'?en:ru;
 const payload=JSON.stringify({category,details:Object.fromEntries('directionTo toCity city directionCountry country directionFrom fromCity checkInDate checkIn startFlightDate departureFlightDate departureDate startDate start_date currency grossPrice gross_price adt adults accommodationADT passengersCount chd children inf infants hotel food hotelStars stars accommodation'.split(' ').map(k=>[k,details[k]]))});
 useEffect(()=>{
  set(null);
  if(!['refused_tour','refused_flight','refused_hotel'].includes(category))return;
  let alive=true;
  const timer=setTimeout(()=>apiPost('/api/requests/wishes',{preview:JSON.parse(payload)},'provider').then(r=>{if(alive)set(r.count)}).catch(()=>{if(alive)set(null)}),600);
  return ()=>{alive=false;clearTimeout(timer)};
 },[payload,category]);
 if(count===null)return null;
 return <div role="status" className="mt-3 rounded-2xl bg-teal-50 p-4 text-sm text-teal-900">
 <b className="flex items-center gap-2"><Users size={18}/>{t('Подходящих аккаунтов','Mos hisoblar','Matching accounts')} · {count}</b>
 {t('Предварительно по данным формы. После одобрения проверим совпадения и уведомим авторов.','Dastlabki hisob. Tasdiqlangach, qayta tekshiramiz va xabar beramiz.','Estimate based on this form. We check again after approval and notify matching users.')}</div>;
}
export function DemandStats({rows,t}){
 if(!rows.length)return null;
 const areas=new Map(),dates=new Map();
 let sum=0,n=0;
 for(const w of rows){
  const key=w.destination==='*'?t('Любое','Istalgan','Anywhere'):w.destination;
  areas.set(key,(areas.get(key)||0)+w.amount);
  const period=[w.start,w.end].map(d=>d.split('-').reverse().join('.')).join(' – ');
  dates.set(period,(dates.get(period)||0)+w.amount);
  if(w.prefs?.budget){sum+=w.prefs.budget*w.amount;n+=w.amount}
 }
 const top=m=>Array.from(m).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([k,v])=>k+' · '+v);
 const gap=rows.filter(w=>!w.supply).reduce((a,w)=>a+w.amount,0);
 return <div className="ow-stats">{[
 [TrendingUp,t('Топ направлений','Yo‘nalishlar','Top destinations'),top(areas)],
 [Calendar,t('Популярные даты','Tanlangan sanalar','Popular dates'),top(dates)],
 [Wallet,t('Средний лимит','O‘rtacha limit','Average cap'),[n?Math.round(sum/n)+' USD':'—',t('С бюджетом','Byudjet bilan','With budget')+' · '+n]],
 [Search,t('Без предложений','Taklifsiz','Unmatched'),[String(gap),t('активных заявок','faol so‘rovlar','active requests')]]
 ].map(([Icon,label,values])=><div key={label}><b><Icon size={16}/>{label}</b>{values.map(v=><span key={v}>{v}</span>)}</div>)}</div>
}
export function Criteria({p={},t}){
 return <div className="ow-tags">{[p.budget&&'≤ '+p.budget+' USD',p.guests&&'👤 '+p.guests,p.stars&&p.stars+'★+',p.meal,p.flex&&t('±3 дня','±3 kun','±3 days'),p.drops&&t('Снижение цены','Narx pasayishi','Price drops')].filter(Boolean).map(v=><span key={v}>{v}</span>)}</div>
}
export function Funnel({load,days,lang,revision}){
 const [data,set]=useState(null);
 const t=(ru,uz,en)=>lang==='uz'?uz:lang==='en'?en:ru;
 useEffect(()=>{let active=true;set(null);load('/api/telegram-search/wishes?days='+days,'admin').then(r=>{if(active)set(r)}).catch(()=>{if(active)set(false)});return ()=>{active=false}},[load,days,revision]);
 return <section className="rounded-2xl bg-slate-950 p-5 text-white"><h3 className="font-bold">{t('Подписки на отказы · все группы','Obunalar · barcha guruhlar','Offer alerts · all groups')}</h3>
 {data?<div className="my-3 grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">{Object.entries({created:t('Заявки','So‘rovlar','Requests'),board:t('Открытия «Что ищут»','Talab bo‘limi ochilishi','Demand opens'),proposed:t('Заявки с предложением','Taklif olgan so‘rovlar','Requests with offers'),match:t('Совпадения','Mos taklif','Matches'),sent:'Telegram',view:t('Просмотры','Ko‘rish','Views'),contact:t('Контакты','Aloqa','Contacts'),booking:t('Запросы брони','Bron','Booking requests')}).map(([k,v])=><div key={k} className="rounded-xl bg-white/10 p-3 text-xs">{v}<strong className="block text-2xl text-teal-200">{data[k]||0}</strong></div>)}</div>:data===false?t('Ошибка загрузки','Xatolik','Load failed'):'…'}
 <p className="text-xs text-slate-300">{t('Открытия «Что ищут» считаем за период на сайте и в боте. Остальные показатели — уникальные заявки, созданные за период. Предложение — ручной отклик поставщика. Telegram — успешные отправки. Действия на сайте учитываются при входе из подписки под тем же профилем.','Sayt va botda bo‘lim ochilishlari. Qolganlari — davrdagi noyob so‘rovlar. Taklifni yetkazib beruvchi yuboradi. Telegram — yuborilgan xabarlar. Sayt harakatlari bir xil profil uchun.','Demand opens count website and bot visits during the period. Other metrics count unique requests created in the period. Offers are manual supplier replies. Telegram counts successful sends. Site actions require the same signed-in profile and an alert link.')}</p>
 {data?.drops!=null&&<div className="mt-5 border-t border-white/20 pt-4" data-price-funnel="">
  <h3 className="font-bold">{t('Снижение цены','Narx pasayishi','Price drops')}</h3>
  <div className="my-3 grid grid-cols-2 gap-2 md:grid-cols-4">
   {[
    ['drops',TrendingDown,t('Снижений цены','Narx pasayishlari','Price drops')],
    ['drop_sent',Send,t('Отправлено в Telegram','Telegramga yuborildi','Sent to Telegram')],
    ['drop_opened',MousePointerClick,t('Перешли по ссылке','Havola ochildi','Links opened')],
    ['drop_leads',ClipboardCheck,t('Оставили заявку','Ariza yuborildi','Requests submitted')]
   ].map(([key,Icon,label])=><div key={key} className="rounded-xl bg-white/10 p-3">
    <div className="flex items-center gap-2 text-xs"><Icon size={16} className="shrink-0 text-orange-300"/>{label}</div>
    <strong data-metric={key} className="mt-2 block text-2xl text-teal-200">{data[key]??'—'}</strong>
   </div>)}
  </div>
  <p className="text-xs text-slate-300">{t('Считаем новые сниженные цены по услугам из подписок. Для отправленных за период уведомлений учитываем один переход и одну заявку или запрос брони на сообщение. Нужен вход в профиль подписки.','Obunalardagi yangi pasaygan narxlar hisoblanadi. Davrda yuborilgan har bir xabar uchun obuna profilidan bitta o‘tish va bitta ariza yoki bron so‘rovi hisoblanadi.','New lower prices for subscribed offers. Each alert sent in the period counts once for opens and once for enquiries or booking requests from the subscribed account.')}</p>
 </div>}
 </section>
}