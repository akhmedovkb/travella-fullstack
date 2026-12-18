import React,{useState,useEffect} from 'react';
import {useSearchParams} from 'react-router-dom';
import {apiGet,apiPost,getAuthHeaders} from '../api';

import { Programme, OfferPanel, dateText } from './TourCheckout';
import { MarketplaceTourOrders } from '../pages/AuthorTourSales';

const endpoint='/api/test-mode';
const cities={tashkent:'Ташкент',samarkand:'Самарканд'};
const roles={agent:'Турагент',guide:'Гид',transport:'Транспорт',activity:'Активности',media:'Фото и видео',hotel:'Отель',restaurant:'Питание',client:'Турист'};
const categories={city_tour_guide:'Экскурсия с гидом',hotel_room:'Проживание',airport_to_hotel_transfer:'Встреча в аэропорту',
  intercity_transfer:'Междугородний трансфер',driver_hire:'Аренда с водителем',hall_rent:'Аренда зала',
  author_040210776e17:'Обед',author_d6f4be3982b5:'Ужин',author_romantic_dinner:'Романтический ужин',
  author_0fae622d0642:'Полупансион',author_08ddf1cb4044:'Поезд',author_e85d19cf57f3:'Фотосессия',
  author_ec4ebda78557:'Видеосъёмка',author_ea5ad9be4392:'Прогулка',author_988b9016d80a:'Конная прогулка',author_4dae11d840ac:'Йога'};
const fmt=n=>Number(n).toLocaleString('ru-RU');
const field='w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900';
const action='rounded-lg bg-slate-950 text-white font-semibold text-sm px-4 py-2.5 disabled:opacity-40 hover:bg-slate-700';
const card='bg-white rounded-2xl border border-slate-200 p-4 sm:p-5';
const role=()=>localStorage.getItem('clientToken')?'client':'provider';
const session=()=>getAuthHeaders(role()).Authorization||'';
const post=(path,body)=>apiPost(endpoint+path,body,role());
function candidate(token){
  // Routing hint only. Authorization and every data read happen on the server.
  try{
    const payload=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
    return [756,1682,1683,1684,1685,1686,1708,1712,1713].includes(Number(payload.id??payload.sub));
  }catch{return false}
}

export default function TourTestMode({children,market=false}){
  const [params]=useSearchParams();
  const [token,setToken]=useState(session);
  useEffect(()=>{
    const sync=()=>setToken(session());
    const events=['storage','auth:changed','pageshow','focus'];
    events.forEach(k=>window.addEventListener(k,sync));
    return ()=>events.forEach(k=>window.removeEventListener(k,sync));
  },[]);
  const active=params.get('test')==='1'||(candidate(token)&&params.get('test')!=='0');
  if(!active)return children;
  return <Workspace key={token} market={market} fallback={params.get('test')!=='1'?children:null}/>;
}

function Workspace({market,fallback}){
  const [params]=useSearchParams();
  const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{
    let current=true;
    apiGet(endpoint,role(),{cache:'no-store'}).then(x=>{if(current)setData(x)}).catch(e=>{if(current)setError(e.message)});
    return ()=>{current=false};
  },[]);
  async function perform(fn){
    setBusy(true);setError('');
    try{await fn()}catch(e){setError(e.message)}finally{setBusy(false)}
  }
  if(!data&&error&&fallback)return fallback;
  if(!data)return <div className="p-10 text-center">{error?'Войдите в тестовый аккаунт для доступа к этому разделу.':'Проверяем доступ…'}</div>;
  const {member,inbox}=data;
  const selected=market&&params.get('tour');
  const tours=data.tours||[];
  const tour=tours.find(t=>t.id===selected);
  const reload=async()=>setData(await apiGet(endpoint,role(),{cache:'no-store'}));
  const builder=!market&&member.role==='agent';
  return <main className="mx-auto max-w-6xl space-y-4 px-3 py-6 text-slate-900">
    <header className="rounded-2xl bg-slate-950 p-5 text-white sm:p-7">
      <div className="text-xs font-bold tracking-widest text-orange-300">TRAVELLA · ТЕСТОВЫЙ РЕЖИМ</div>
      <h1 className="mt-2 text-2xl font-bold sm:text-3xl">{market?'Marketplace':'Tour Builder'} · {roles[member.role]}</h1>
      <p className="mt-2 text-sm text-slate-300">Только для тестовых аккаунтов. Без оплаты, реального бронирования и внешних уведомлений.</p>
      <nav className="mt-5 flex flex-wrap items-center gap-4 text-sm">
        {['marketplace','tour-builder'].map((k,i)=><a key={k} className={(i===0)===market?'rounded-lg bg-white px-4 py-2 font-semibold text-slate-950':'text-white underline'} href={k+'?test=1'}>{i?'Tour Builder':'Marketplace'}</a>)}
        <a href="?test=0" className="ml-auto text-slate-300 underline">Обычный режим</a>
      </nav>
    </header>
    {error&&<div role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</div>}
    {selected&&<a className="inline-block font-semibold text-orange-800" href="?test=1">← К предложениям</a>}
    {selected&&!tour&&<p role="alert">Заезд недоступен для этого аккаунта.</p>}
    {tour&&<TourDetails key={tour.id} {...{tour,busy,perform,reload}} draft={tour.own&&data.draft?.revision===tour.revision?data.draft:null}/>}
    {!selected&&inbox.map(r=><section key={r.agent_id} className={card}>
      <h2 className="text-lg font-semibold">Тестовая заявка · агент №{r.agent_id} · {r.pax} чел.</h2>
      {r.items.map(x=><p key={x.day+x.id} className="my-2 text-sm">{x.date} · {x.title} · {quantityLabel(x)} × {fmt(x.price)} UZS</p>)}
      {r.confirmed?<b className="text-emerald-700">Подтверждено в тестовом режиме</b>:
        <button className={action} disabled={busy} onClick={()=>perform(async()=>{
          await post('/confirm',{agentId:r.agent_id,revision:r.revision});setData(await apiGet(endpoint,role()));
        })}>Подтвердить тестовую заявку</button>}
    </section>)}
    {!selected&&(builder?<Builder {...{data,setData,perform,busy}}/>:<Catalogue tours={market?tours:[]} offers={market?data.marketplace:data.builder}/>)}
    {!selected&&member.role!=='client'&&<p className="text-xs text-slate-600">Для нового тестового предложения добавьте в начало названия [TEST] и пробел. Сохраните черновик или отключённый тариф в своём кабинете.</p>}
  </main>;
}

function TourOverview({tour,link=false}){
  return <section data-tour={tour.id} data-remaining={tour.remaining} className={card+' flex flex-wrap items-center justify-between gap-4'}>
    <div>
      <p className="text-xs font-bold uppercase tracking-wide text-orange-700">Авторский тур · {tour.own?'Вы организатор':tour.organizer}</p>
      <h2 className="my-2 text-2xl font-bold">{tour.snapshot.title}</h2>
      <p className="text-sm">{dateText(tour.start_date,'ru')} — {dateText(tour.end_date,'ru')}</p>
      <p className="mt-1 text-sm font-medium text-emerald-800">Свободно мест · {tour.remaining} из {tour.capacity}{tour.pair_only?' · Бронирование парами':''}</p>
    </div>
    <div>
      <p className="text-xl font-bold">{fmt(tour.own?tour.retail_uzs:tour.unit_uzs)} UZS <span className="text-sm font-normal">{tour.own?'розница':tour.retail_uzs?'NET':''} за человека</span></p>
      {tour.commission_uzs>0&&<div className="mt-1 text-sm">
        <p>{tour.own?'NET для агента':'Розница'} · {fmt(tour.own?tour.unit_uzs:tour.retail_uzs)} UZS</p>
        <p className="font-semibold text-emerald-800">Комиссия агента · {fmt(tour.commission_uzs)} UZS ({fmt(100*tour.commission_uzs/tour.retail_uzs)}%)</p>
      </div>}
      {link&&<a className={action+' mt-2 inline-block'} href={'?test=1&tour='+tour.id}>{tour.own?'Программа и заявки':'Посмотреть тур'}</a>}
    </div>
  </section>;
}

function AgencyTerms({tour,busy,perform,reload,cost}){
  const retail=tour.retail_uzs;
  const [rate,setRate]=useState(()=>String(Number((100*tour.commission_uzs/retail).toFixed(2))));
  const commission=Math.round(retail*Math.round(Number(rate)*100)/10000);
  const net=retail-commission;
  const valid=rate!==''&&Number(rate)>=0&&Number(rate)<100&&net>0;
  const profit=cost==null?null:net*tour.capacity-cost;
  return <section className={card} data-commission={tour.commission_uzs}>
    <h2 className="font-bold text-lg">Комиссия агента · B2B</h2>
    <p className="mt-1 text-sm text-slate-600">Процент от розничной цены. Округляем до сума на человека. Изменения касаются только новых заявок.</p>
    <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={e=>{
      e.preventDefault();
      if(!valid||busy||commission===tour.commission_uzs)return;
      perform(async()=>{
        await post('/commission',{departure:tour.id,previous:tour.unit_uzs,commission});
        await reload();
      });
    }}>
      <label className="text-sm font-semibold">Ставка, %
        <input type="number" min="0" step="0.01" max="99.99" required className={field+' mt-1 block max-w-36'} value={rate} onChange={e=>setRate(e.target.value)}/>
      </label>
      <button className={action} disabled={busy||!valid||commission===tour.commission_uzs}>Сохранить комиссию</button>
      {valid&&commission===tour.commission_uzs&&<span className="text-sm text-emerald-800" role="status">Ставка сохранена</span>}
    </form>
    {valid&&<div aria-live="polite" className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
      <p>Агенту за человека<strong className="block text-lg">{fmt(commission)} UZS</strong></p>
      <p>Организатору за человека<strong className="block text-lg">{fmt(net)} UZS</strong></p>
      {profit!==null&&<p className={profit<0?'text-red-700':'text-emerald-800'}>Валовая прибыль организатора при продаже всех {tour.capacity} мест через агентов<strong className="block text-lg">{fmt(profit)} UZS</strong></p>}
    </div>}
  </section>;
}

function TourDetails({tour,busy,perform,reload,draft}){
  const [receipt,setReceipt]=useState('');
  const [refresh,setRefresh]=useState(0);
  const submit=({departure,tourInput})=>perform(async()=>{
    if(departure.id!==tour.id||tour.own)throw Error('Проверьте выбранный заезд');
    const b=await apiPost('/api/author-tour-sales/departures/'+tour.id+'/bookings',{...tourInput,expected_unit_uzs:tour.unit_uzs},role());
    setReceipt(b.id);
    setRefresh(x=>x+1);
    await reload();
  });
  return <>
    <TourOverview tour={tour}/>
    {tour.own&&(draft?.plan.commissionPercent!=null?
      <section className={card} data-commission={tour.commission_uzs}>
        <h2 className="font-bold text-lg">Авторасчёт розничной цены</h2>
        <p className="mt-1 text-sm">Цель · {fmt(draft.plan.markupPercent)}% от себестоимости после комиссии {fmt(draft.plan.commissionPercent)}%</p>
        <p className="mt-3 text-sm">Валовая прибыль при продаже всех {tour.capacity} мест</p>
        <div className="my-2 flex flex-wrap gap-4 font-semibold text-emerald-800">
          <span>Через агентов · {fmt(draft.quote.grossProfit)} UZS</span>
          <span>Напрямую · {fmt(draft.quote.directProfit)} UZS</span>
        </div>
        <a className="text-sm underline" href="tour-builder?test=1#pricing">Изменить расчёт в Tour Builder</a>
      </section>:<AgencyTerms key={tour.unit_uzs} {...{tour,busy,perform,reload}} cost={draft?.quote.total}/> )}
    <section id="orders" className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{tour.own?'Заявки на тур':'Мои заявки'}</h2>
        <button className="text-sm underline" disabled={busy} onClick={()=>perform(async()=>{await reload();setRefresh(x=>x+1)})}>Обновить заявки</button>
      </div>
      {receipt&&<p role="status" className="mt-3 rounded-xl bg-emerald-50 p-3 text-emerald-900">Заявка отправлена организатору. Оплата отключена.</p>}
      <MarketplaceTourOrders key={refresh} role={role()} mode={tour.own?'incoming':'outgoing'} testDeparture={tour.id} onChanged={reload}/>
    </section>
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Programme snapshot={tour.snapshot}/>
      <section className={card}>
        {tour.own||receipt||!tour.remaining?<><h2 className="mb-3 text-lg font-bold">Условия заезда</h2>
          <p>{tour.terms}</p>
          {receipt&&tour.remaining>0&&<button className={action+' mt-3'} onClick={()=>setReceipt('')}>Новая заявка</button>}</>:
          <><h2 className="mb-3 text-lg font-bold">Тестовое бронирование · {role()==='client'?'B2C':'B2B'}</h2>
          <OfferPanel offers={{d:{...tour,rehearsal:true},rows:[tour],choose:()=>{},role:role()}} busy={busy} onSubmit={submit}/></>}
      </section>
    </div>
  </>;
}

function Catalogue({offers,tours}){
  const [q,setQ]=useState(''),[city,setCity]=useState(''),[type,setType]=useState('');
  const trips=tours.filter(t=>(!type||type==='author_tour'||type==='agent')&&
    (!city||t.snapshot.days.some(d=>d.city.includes(cities[city])))&&
    q.toLowerCase().trim().split(/\s+/).every(term=>[t.snapshot.title,t.organizer,t.snapshot.country].join(' ').toLowerCase().includes(term)));
  const matches=offers.filter(o=>(!city||o.city===city)&&(!type||o.role===type)&&
    [o.title,o.supplier,o.terms].join(' ').toLowerCase().includes(q.toLowerCase().trim()));
  return <>
    <section className={card+' grid gap-3 sm:grid-cols-3'}>
      <input className={field} value={q} placeholder="Услуга или поставщик" onChange={e=>setQ(e.target.value)}/>
      <select className={field} aria-label="Город" value={city} onChange={e=>setCity(e.target.value)}><option value="">Все города</option>
        {Object.entries(cities).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select>
      <select className={field} aria-label="Поставщик" value={type} onChange={e=>setType(e.target.value)}><option value="">Все поставщики</option>{!!tours.length&&<option value="author_tour">Авторские туры</option>}
        {[...new Set(offers.map(o=>o.role))].map(r=><option key={r} value={r}>{roles[r]}</option>)}</select>
    </section>
    <h2 className="font-semibold">Предложения · {matches.length+trips.length}</h2>
    {trips.map(t=><TourOverview key={t.id} tour={t} link/>)}
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{matches.map(o=>
      <article key={o.id} data-offer={o.id} className={card}>
        <small className="text-slate-600">{o.supplier}</small><h3 className="mt-1 font-semibold">{o.title}</h3>
        <div className="my-2 font-bold">{fmt(o.price)} {o.currency} · {capacityLabel(o)}</div>
        <details className="text-sm"><summary className="cursor-pointer text-orange-800">Тарифы и условия</summary>
          {o.seasons.map(s=><div key={s.from}>{s.from} — {s.to} · {fmt(s.price)}</div>)}<p>{o.terms}</p></details>
      </article>)}</div>
  </>;
}

function quantityLabel(x){
  if(x.unit==='стол на двоих')return x.qty+' '+(x.qty===1?'стол':x.qty>=2&&x.qty<=4?'стола':'столов');
  return x.qty+(x.unit==='чел.'?' чел.':'');
}
function capacityLabel(o){
  return o.pairTables?'за стол на двоих · до '+o.pairTables+' столов':(o.unit==='person'?'за человека · ':'')+'до '+o.capacity+' чел.';
}
function limitReason(o,pax,date){
  const multiple=['driver_hire','airport_to_hotel_transfer','intercity_transfer'].includes(o.category);
  if(o.pairTables){
    if(pax%2)return 'нужны полные пары';
    if(pax>2*o.pairTables)return 'недостаточно столов';
  }else if(o.category==='hotel_room'){
    if(Math.ceil(pax/o.capacity)>o.quota)return 'мало номеров';
  }else if(!multiple&&pax>o.capacity)return 'недостаточно мест';
  if(o.seasons.length&&!o.seasons.some(s=>(!s.from||s.from<=date)&&(!s.to||s.to>=date)))return 'нет тарифа на дату';
  return '';
}
function Picker({offers,add,pax,date}){
  const [cat,setCat]=useState(''),[supplier,setSupplier]=useState('');
  const all=offers.filter(x=>x.category===cat);
  const suppliers=new Map(all.map(x=>[String(x.supplierId),x.supplier]));
  return <div className="mt-3 grid gap-2 sm:grid-cols-2">
    <select aria-label="Услуга" className={field} value={cat} onChange={e=>{setCat(e.target.value);setSupplier('')}}>
      <option value="">+ Выберите услугу</option>
      {[...new Set(offers.map(o=>o.category))].map(c=><option key={c} value={c}>{categories[c]||offers.find(o=>o.category===c).title}</option>)}</select>
    <select aria-label="Поставщик" className={field} value={supplier} disabled={!cat} onChange={e=>setSupplier(e.target.value)}>
      <option value="">Поставщик</option>{[...suppliers].map(([v,t])=><option key={v} value={v}>{t}</option>)}</select>
    {supplier&&<select aria-label="Тариф" className={field+' sm:col-span-2'} value="" onChange={e=>{if(e.target.value)add(e.target.value)}}>
      <option value="">Выберите тариф</option>{all.filter(x=>String(x.supplierId)===supplier).map(o=><option key={o.id} value={o.id} disabled={!!limitReason(o,pax,date)}>{o.title} · {capacityLabel(o)} {limitReason(o,pax,date)}</option>)}</select>}
  </div>;
}

function AdmissionPicker({sites,day,plan,date,quote,onChange,index,visited}){
  const ids=day.siteIds||[];
  const rates=[0,6].includes(date.getUTCDay())?'we':'wk';
  const priceKey=rates+'_'+(plan.residentType||'nrs')+'_adult';
  const options=sites.filter(s=>visited.has(s.city)&&!ids.includes(s.id));
  return <div className="mt-4 border-t pt-3">
    {ids.map(id=>{
      const site=sites.find(s=>s.id===id);
      const x=quote?.admissions?.find(x=>x.siteId===id&&x.day===index+1);
      return <div key={id} data-site={id} className="mb-2 flex items-center justify-between gap-2 text-sm">
        <div><b>{site?.title||'Билет недоступен'}</b><p className="text-slate-600">Входной билет · {cities[site?.city]}</p>
          {x?.price>0&&<p>{x.qty} чел. × {fmt(x.price)} · <b>{fmt(x.amount)} UZS</b></p>}</div>
        <button className="p-2 text-slate-600" aria-label="Убрать билет" onClick={()=>onChange(ids.filter(v=>v!==id))}>✕</button>
      </div>;
    })}
    <select aria-label="Входные билеты" className={field} value="" onChange={e=>{if(e.target.value)onChange([...ids,Number(e.target.value)])}}>
      <option value="">+ Входные билеты</option>
      {options.map(s=><option key={s.id} value={s.id} disabled={!(s[priceKey]>0)}>
        {cities[s.city]} · {s.title} · {s[priceKey]>0?fmt(s[priceKey])+' UZS':'нет цены'}
      </option>)}
    </select>
  </div>;
}

const empty=()=>({markupPercent:10,residentType:'nrs',start:'2027-02-11',language:'ru',pax:14,days:['tashkent','tashkent','tashkent','samarkand','samarkand'].map(city=>({city,ids:[]}))});
// PostgreSQL JSONB may reorder object keys. Preserve the order of days and services only.
function routeKey(p){
  return p&&JSON.stringify([p.start,p.language,p.pax,p.markupPercent,p.commissionPercent,p.residentType,p.days.map(d=>[d.city,d.ids,d.siteIds||[]])]);
}
function Builder({data,setData,perform,busy}){
  const {draft,builder,replies}=data;
  const [plan,setPlan]=useState(()=>draft?.plan||empty());
  const [result,setResult]=useState(null),[problem,setProblem]=useState('');
  const byId=new Map(builder.map(o=>[o.id,o]));
  useEffect(()=>{
    let live=true;setProblem('');
    const timer=setTimeout(()=>post('/quote',plan).then(quote=>{if(live)setResult({plan,quote})}).catch(e=>{if(live)setProblem(e.message)}),240);
    return ()=>{live=false;clearTimeout(timer)};
  },[plan]);
  const quote=result?.plan===plan?result.quote:null;
  const dirty=routeKey(plan)!==routeKey(draft?.plan);
  const prices=q=>JSON.stringify([q.items.map(x=>[x.amount,x.terms]),q.admissions?.map(x=>[x.siteId,x.amount,x.title]),q.saleTotal]);
  const changed=draft&&!dirty&&quote&&prices(quote)!==prices(draft.quote);
  const edit=(i,values)=>setPlan({...plan,days:plan.days.map((d,j)=>i===j?{...d,...values}:d)});
  const available=quote?.total!=null;
  const published=data.tours?.find(t=>t.own&&t.revision===draft?.revision);
  const auto=plan.commissionPercent!==undefined;
  const reprice=published&&auto&&dirty&&routeKey({...plan,markupPercent:draft.plan.markupPercent,
    commissionPercent:draft.plan.commissionPercent})===routeKey(draft.plan);
  return <fieldset disabled={busy} className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_330px]">
    <div className="min-w-0 space-y-4">
      <section className={card}>
        <h2 className="text-xl font-bold">{[...new Set(plan.days.map(d=>cities[d.city]))].join(' → ')}</h2>
        <div className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
          <label>Начало<input className={field} type="date" value={plan.start} onChange={e=>setPlan({...plan,start:e.target.value})}/></label>
          <label>Взрослые<input className={field} type="number" min="1" max="50" value={plan.pax||''} onChange={e=>setPlan({...plan,pax:Number(e.target.value)})}/></label>
          <label>Язык гида<select className={field} value={plan.language} onChange={e=>setPlan({...plan,language:e.target.value})}>
            <option value="ru">Русский</option><option value="uz">O‘zbekcha</option><option value="en">English</option></select></label>
        </div>
        <label className="mt-3 block text-sm">Тариф входных билетов
          <select className={field} value={plan.residentType||'nrs'} onChange={e=>setPlan({...plan,residentType:e.target.value})}>
            <option value="nrs">Взрослые · нерезиденты</option>
            <option value="res">Взрослые · резиденты</option>
          </select>
        </label>
      </section>
      {plan.days.map((d,i)=>{
        const date=new Date(plan.start+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+i);
        const stop=d.ids.reduce((s,id)=>byId.get(id)?.to||s,d.city);
        const meals=new Set(d.ids.map(id=>byId.get(id)?.mealSlot).filter(Boolean));
        const offers=builder.filter(o=>!meals.has(o.mealSlot)&&o.city===stop&&o.inRegion&&!d.ids.includes(o.id)&&(o.role!=='guide'||o.languages.includes(plan.language)));
        return <section className={card} key={i} data-day={i+1}>
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">День {i+1} · {isNaN(+date)?'—':date.toLocaleDateString('ru-RU',{timeZone:'UTC'})}</h3>
            <select aria-label="Город начала дня" className={field+' sm:w-auto'} value={d.city} onChange={e=>edit(i,{city:e.target.value})}>
              {Object.entries(cities).map(([k,t])=><option key={k} value={k}>{t}</option>)}</select></div>
          {d.ids.map(id=>{
            const x=quote?.items.find(x=>x.day===i+1&&x.id===id),o=byId.get(id);
            return <div key={id} data-line={id} className="mt-3 flex items-start justify-between gap-2 border-t pt-3 text-sm">
              <div><b>{o?.title||'Тариф снят'}</b><p className="text-slate-600">{o?.supplier}</p>
                {x&&available&&<p>{quantityLabel(x)} × {fmt(x.price)} · <b>{fmt(x.amount)} UZS</b></p>}
                <details><summary className="cursor-pointer text-xs text-orange-800">Условия</summary>{o?.terms}</details>
              </div>
              <button className="p-2 text-slate-600" aria-label="Убрать услугу" onClick={()=>edit(i,{ids:d.ids.filter(v=>v!==id)})}>✕</button>
            </div>})}
          <p className="mt-4 text-xs font-semibold text-slate-500">Добавить в городе · {cities[stop]}</p>
          <Picker key={stop+':'+d.ids.join()+plan.language} pax={plan.pax} date={isNaN(+date)?'':date.toISOString().slice(0,10)} offers={offers} add={id=>edit(i,{ids:[...d.ids,id]})}/>
          <AdmissionPicker sites={data.sites||[]} day={d} plan={plan} quote={quote} index={i} date={date}
            visited={new Set([d.city,...d.ids.map(id=>byId.get(id)?.to).filter(Boolean)])}
            onChange={siteIds=>edit(i,{siteIds})}/>
        </section>
      })}
      <button className={action} disabled={plan.days.length>=20} onClick={()=>setPlan({...plan,days:[...plan.days,{city:plan.days.at(-1).city,ids:[]}]})}>+ Ещё день</button>
      {plan.days.length>1&&<button className="ml-4 text-sm" onClick={()=>setPlan({...plan,days:plan.days.slice(0,-1)})}>Убрать последний день</button>}
    </div>
    <aside id="pricing" className={card+' scroll-mt-24 space-y-3 text-sm lg:sticky lg:top-24'} aria-live="polite">
      <b>Тестовый расчёт · {plan.pax} чел.</b>
      <label className="flex items-start gap-2 text-sm font-semibold">
        <input className="mt-1" type="checkbox" checked={auto} disabled={!!published&&draft.plan.commissionPercent!=null}
          onChange={e=>setPlan({...plan,commissionPercent:e.target.checked?
            (published?Number((100*published.commission_uzs/published.retail_uzs).toFixed(2)):7):undefined})}/>
        Учитывать комиссию в розничной цене
      </label>
      <label className="block">{auto?'Прибыль от себестоимости, %':'Наценка, %'}
        <input className={field} type="number" min="0" max="1000" step="0.01" value={plan.markupPercent??0}
          onChange={e=>setPlan({...plan,markupPercent:e.target.value===''?'':Number(e.target.value)})}/>
      </label>
      {auto&&<label className="block">Комиссия от розницы, %
        <input className={field} type="number" min="0" max="99.99" step="0.01" value={plan.commissionPercent}
          onChange={e=>setPlan({...plan,commissionPercent:e.target.value===''?'':Number(e.target.value)})}/>
        <span className="text-xs text-slate-600">Одна розничная цена для обоих каналов. Расчёт на полную группу с округлением до сума.</span>
      </label>}
      {available?<><div className="rounded-xl bg-slate-950 p-4 text-white">
          <div className="text-xs text-orange-200">Цена продажи на человека</div>
          <div data-sale={quote.salePerPerson??quote.perPerson} className="text-2xl font-bold">{fmt(quote.salePerPerson??quote.perPerson)} UZS</div>
          <div className="text-xs">Группа · {fmt(quote.saleTotal??quote.total)} UZS</div>
        </div>
        <div className="flex justify-between"><span>Себестоимость</span><b data-total={quote.total}>{fmt(quote.total)}</b></div>
        <div className="flex justify-between text-slate-600"><span>Из неё билеты</span><b data-fees={quote.admissionTotal||0}>{fmt(quote.admissionTotal||0)}</b></div>
        <div className="flex justify-between"><span>Затраты на человека</span><b>{fmt(quote.perPerson)}</b></div>
        {auto&&<>
          <div className="flex justify-between"><span>Комиссия за человека</span><b>{fmt(quote.commissionPerPerson)}</b></div>
          <div className="flex justify-between"><span>Организатору за человека</span><b>{fmt(quote.agentPerPerson)}</b></div>
          <div className="flex justify-between"><span>Прибыль группы B2C</span><b>{fmt(quote.directProfit)}</b></div>
        </>}
        <div className="flex justify-between font-bold text-emerald-800"><span>{auto?'Прибыль группы B2B':'Валовая прибыль'}</span><span data-profit={quote.grossProfit||0}>{fmt(quote.grossProfit||0)}</span></div>
        <details><summary className="cursor-pointer text-slate-600">Себестоимость по дням · UZS</summary>
          {plan.days.map((d,i)=><div key={i} className="mt-1 flex justify-between"><span>День {i+1}</span><b>{fmt([...quote.items,...(quote.admissions||[])].filter(x=>x.day===i+1).reduce((s,x)=>s+x.amount,0))}</b></div>)}
        </details></>:
        <div className="text-amber-900">{problem||quote?.errors.map(e=><p key={e}>{e}</p>)||'Пересчитываем…'}</div>}
      <p className="text-xs text-slate-600">Только выбранные услуги. Квота номеров учебная. Наличие машин и мест поставщики подтверждают отдельно.</p>
      {changed&&<p>Условия изменились. Сохранено ранее · {fmt(draft.quote.total)} UZS</p>}
      {reprice&&<p className="text-xs text-orange-800">Новая цена действует только для новых заявок. Подтверждения и прежние брони сохранятся.</p>}
      <button className={action+' w-full'} disabled={!available||(!dirty&&!changed)} onClick={()=>perform(async()=>{
        if(reprice){
          await post('/reprice',{revision:draft.revision,departure:published.id,previous:published.unit_uzs,
            markupPercent:plan.markupPercent,commissionPercent:plan.commissionPercent,quote});
          const updated=await apiGet(endpoint,role(),{cache:'no-store'});
          setPlan(updated.draft.plan);setData(updated);return;
        }
        const next=await post('/draft',{plan,quote,revision:draft?.revision||0});setPlan(next.plan);setData({...data,draft:next,replies:next.sent?replies:[]});
      })}>{reprice?'Обновить цену в Marketplace':dirty||changed?'Сохранить маршрут':'Маршрут сохранён'}</button>
      {draft&&!dirty&&!changed&&available&&(!draft.sent?
        <button className="w-full rounded-lg bg-orange-600 p-3 font-semibold text-white" onClick={()=>perform(async()=>{
          await post('/send',{revision:draft.revision});setData(await apiGet(endpoint,role()));
        })}>Создать тестовые заявки</button>:
        <div className="space-y-2 border-t pt-3"><b>Подтверждено · {replies.filter(r=>r.confirmed).length} из {replies.length}</b>
          {replies.map(r=><p key={r.supplier_id}>{r.confirmed?'✓':'○'} {quote.items.find(x=>x.supplierId===Number(r.supplier_id))?.supplier}</p>)}
          <button className="underline" onClick={()=>perform(async()=>setData(await apiGet(endpoint,role())))}>Обновить статусы</button>
          {published?<a className={action+' block text-center'} href={'marketplace?test=1&tour='+published.id}>Открыть тур в Marketplace</a>:
            !!replies.length&&replies.every(r=>r.confirmed)&&<button className={action+' w-full'} onClick={()=>perform(async()=>{
              const publication=await post('/publish',{revision:draft.revision});
              window.location.assign('marketplace?test=1&tour='+publication.departure_id);
            })}>Опубликовать в тестовом Marketplace</button>}
        </div>)}
      {draft&&dirty&&<button onClick={()=>setPlan(draft.plan)} className="underline">Вернуть сохранённый маршрут</button>}
    </aside>
  </fieldset>;
}
