import React,{useState,useEffect} from 'react';

export const leadTitle=lang=>({uz:'Murojaatlar va konversiya',en:'Leads & conversion'}[lang]||'Лиды и конверсии');
const channels=['all','organic_google','organic_yandex','paid_google','paid_yandex'];
const empty={visits:0,views:0,contacts:0,phone:0,telegram:0,leads:0,bookings:0,converted:0};
const rate=r=>r.visits?(100*r.converted/r.visits).toFixed(1)+'%':'—';

export default function SearchLeads({lang,load,data}){
 const t=(ru,uz,en)=>lang==='uz'?uz:lang==='en'?en:ru;
 const [days,period]=useState(30),[source,select]=useState('all'),[kind,group]=useState('service');
 const [report,set]=useState(null),[error,fail]=useState(false),[retry,reload]=useState(0);
 useEffect(()=>{
   let active=true;
   fail(false);
   load('/api/admin/seo/leads?days='+days,'admin').then(r=>{
     if(!Array.isArray(r.rows)||r.days!==days)throw Error();
     if(active)set(r);
   }).catch(()=>{if(active)fail(true)});
   return ()=>{active=false};
 },[load,days,retry,data]);
 const rows=report?.days===days?report.rows:null;
 const total=(channel,previous=false)=>rows?.find(r=>r.kind==='total'&&r.channel===channel&&r.previous===previous)||empty;
 const now=total(source),before=total(source,true);
 const y=t('Яндекс','Yandex','Yandex'),organic=t('Поиск','Qidiruv','Organic'),paid=t('Реклама','Reklama','Ads');
 const names=[t('Все источники поиска','Barcha qidiruv manbalari','All search traffic'),'Google · '+organic,y+' · '+organic,'Google · '+paid,y+' · '+paid];
 const metrics={visits:t('Визиты','Tashriflar','Visits'),views:t('С просмотром услуги','Xizmatni ko‘rgan','Viewed offer'),contacts:t('С кликом по контакту','Aloqani bosgan','Clicked contact'),converted:t('С заявкой или бронью','So‘rov yoki bron bilan','Submitted request')};
 const labels={service:t('Услуги','Xizmatlar','Offers'),destination:t('Направления','Yo‘nalishlar','Destinations'),provider:t('Поставщики','Yetkazib beruvchilar','Suppliers'),landing:t('Страницы входа','Kirish sahifalari','Landing pages')};
 const columns={visits:metrics.visits,phone:t('Телефон','Telefon','Phone'),telegram:'Telegram',leads:t('Заявки','So‘rovlar','Leads'),bookings:t('Запросы на бронь','Bron so‘rovlari','Booking requests'),rate:t('Конверсия','Konversiya','Conversion')};
 const list=rows?.filter(r=>!r.previous&&r.kind===kind&&r.channel===source)||[];
 const button='rounded-lg px-3 py-2 text-sm font-semibold ';
 const table=(heading,items)=><div className="overflow-x-auto rounded-xl border"><table className="w-full text-right text-sm tabular-nums">
  <thead className="bg-slate-50 text-xs text-slate-600"><tr><th className="p-3 text-left">{heading}</th>{Object.values(columns).map(x=><th className="p-3" key={x}>{x}</th>)}</tr></thead>
  <tbody>{items.map(({id,title,r})=><tr key={id} className={'border-t '+(id===source?'bg-orange-50':'')}>
   <th scope="row" className="min-w-40 max-w-xs break-words p-3 text-left">{title}</th>
   {Object.keys(columns).map(k=><td key={k} className="p-3">{k==='rate'?rate(r):r[k]}</td>)}</tr>)}</tbody>
 </table></div>;
 return <section className="min-w-0 space-y-5 rounded-2xl border bg-white p-4 md:p-6">
  <header className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold">{leadTitle(lang)}</h2>
    <p className="text-xs text-slate-500">{t('Время Ташкента · обновление каждую минуту','Toshkent vaqti · har daqiqada yangilanadi','Tashkent time · refreshes every minute')} {rows&&new Date(report.asOf).toLocaleString(lang,{timeZone:'Asia/Tashkent'})}</p></div>
    <div className="flex flex-wrap gap-2"><select className="max-w-full rounded-xl border p-2 text-sm" aria-label={t('Источник','Manba','Source')} value={source} onChange={e=>select(e.target.value)}>{names.map((name,i)=><option key={name} value={channels[i]}>{name}</option>)}</select>
    <div className="rounded-xl bg-slate-100 p-1">{[7,30,90].map(n=><button key={n} aria-pressed={days===n} className={button+(days===n?'bg-slate-950 text-white':'')} onClick={()=>period(n)}>{n} {t('дн.','kun','d')}</button>)}</div></div>
  </header>
  {error?<div role="alert" className="rounded-xl bg-amber-50 p-3">{t('Не удалось обновить отчёт','Hisobot yangilanmadi','Report update failed')} <button className="underline" onClick={()=>reload(n=>n+1)}>{t('Повторить','Qayta urinish','Retry')}</button></div>:!rows?<p role="status">{t('Загружаем данные…','Yuklanmoqda…','Loading…')}</p>:<>
    {!now.visits&&<p className="rounded-xl bg-sky-50 p-3 text-sm">{t('За этот период пока нет визитов с подтверждённым источником. Сбор начинается после запуска отчёта.','Tanlangan davrda manbasi ma’lum tashriflar yo‘q. Hisob ishga tushgandan boshlanadi.','No attributed visits yet. Tracking starts when this report launches.')}</p>}
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Object.entries(metrics).map(([key,title])=>{
     const diff=now[key]-before[key];
     return <div className="rounded-xl bg-slate-50 p-3" key={key}><div className="text-xs font-semibold text-slate-600">{title}</div>
       <strong className="text-2xl">{now[key]}</strong> {key==='converted'&&<span className="text-sm font-bold text-emerald-700">{rate(now)}</span>}
       <div className="my-2 h-1 rounded bg-slate-200"><div className="h-full rounded bg-orange-500" style={{width:(now.visits?100*now[key]/now.visits:0)+'%'}}/></div>
       <span className="text-xs text-slate-500">{t('Ранее','Avval','Previous')} {before.visits?before[key]+' ('+(diff>0?'+':'')+diff+')':'—'}</span></div>
    })}</div>
    <p className="text-xs text-slate-600">{t('Сравнение с предыдущим периодом той же длины. Доли считаются от визитов. Этапы могут идти в разном порядке.','Oldingi teng davr bilan taqqoslash. Ulushlar tashriflardan hisoblanadi. Bosqichlar tartibi farq qilishi mumkin.','Compared with the preceding equal period. Shares use visits as the denominator. Steps can occur in any order.')}</p>
    {table(t('Источник','Manba','Source'),channels.slice(1).map((id,i)=>({id,title:names[i+1],r:total(id)})))}
    <p className="text-xs leading-relaxed text-slate-600">{t('Телефон и Telegram — нажатия. Конверсия — доля визитов с отправленной заявкой или запросом на бронь. Оплата не учитывается. Визит заканчивается после 30 минут бездействия.','Telefon va Telegram — bosishlar. Konversiya — so‘rov yoki bron so‘rovi yuborilgan tashriflar ulushi. To‘lov hisoblanmaydi. Tashrif 30 daqiqa harakatsizlikdan so‘ng tugaydi.','Phone and Telegram count clicks. Conversion is the share of visits with a lead or booking request, regardless of payment. Visits expire after 30 idle minutes.')}</p>
    <div className="flex flex-wrap gap-1">{Object.entries(labels).map(([k,v])=><button className={button+(kind===k?'bg-slate-900 text-white':'bg-slate-50')} key={k} aria-pressed={kind===k} onClick={()=>group(k)}>{v}</button>)}</div>
    {list.length?table(labels[kind]+' · '+names[channels.indexOf(source)],list.map(r=>({id:r.key,title:(['service','provider'].includes(kind)?'#'+r.key+' · ':'')+r.label,r}))):<p className="text-sm text-slate-500">{t('Нет данных для этой группы','Bu guruhda ma’lumot yo‘q','No data for this group')}</p>}
  </>}
  <div className="border-t pt-4"><h3 className="font-bold">{t('Из поисковых кабинетов · отдельный период','Qidiruv tizimlari · alohida davr','Search consoles · separate period')}</h3>
   {['google','yandex'].map(engine=>{const snap=data.connections?.[engine]?.snapshot,p=snap?.performance;return <p key={engine} className="mt-2 text-sm">{engine==='google'?'Google':y} · {p?[snap.period?.start+' — '+snap.period?.end,t('Показы','Ko‘rsatishlar','Impressions')+' '+p.impressions,t('Клики','Bosishlar','Clicks')+' '+p.clicks].join(' · '):'—'}</p>})}</div>
 </section>;
}
