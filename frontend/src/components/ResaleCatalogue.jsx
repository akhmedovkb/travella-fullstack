import OfferStats from './OfferStats';
import { useOfferStats } from '../hooks/useOfferStats';
import { formatLeft } from '../utils/offerCountdown';
import {Actions,Compare,useSaved,tr,day} from './TripTools';
import {TourArt,HotelFacts} from './TourVisual';
import {PlaneTakeoff,Send,ArrowRight,ArrowUpRight,ArrowDownNarrowWide,ChevronDown,Bell,CalendarDays,MapPin,Flame,Check} from 'lucide-react';
import GuestAvailabilityRequest from './GuestAvailabilityRequest';
import OfferWishes from './OfferWishes';
import React,{useEffect,useRef,useState} from 'react';
import {Link,useLocation} from 'react-router-dom';
import {REFUSED_TOURS_PATH, refusedToursContent} from '../../../shared/refusedTours';
import {resaleCopy,resalePrice,filterResaleTours,shortcuts,visibleTours} from '../../../shared/refusedToursPresentation';
import {dateLabel,servicePath} from '../../../shared/seo';
import {displayValue,expiryText,destinationPages} from '../../../shared/offerPresentation';
import './ResaleCatalogue.css';

function cityLabel(city,lang) {
  const key=String(city||'').toLowerCase().split(',')[0].replace(/[ -]+/g,' ').trim();
  if (['sharm el sheikh','шарм эль шейх','sharm el sheyx'].includes(key))
    return {ru:'Шарм-эль-Шейх',uz:'Sharm el Sheyx',en:'Sharm El Sheikh'}[lang];
  if(key==='фукок')return destinationPages['phu-quoc'].names[lang];
  return Object.values(destinationPages).find(d=>d.tokens.includes(key)||Object.values(d.names).some(name=>name.toLowerCase()===key))?.names[lang]||city;
}

function OfferCard({item,lang,saved,compare,clock,extra,role}) {
  const c=resaleCopy(lang),p=resalePrice(item,lang);
  const [failedImage, setFailedImage] = useState(null);
  const cardRef = useRef(null);
  const stats = useOfferStats(item.id, cardRef);
  const saleTime = Date.parse(item.saleEnds) - clock;
  const to=servicePath(item);
  const title=item.hotel||item.title;
  const t=tr(lang),delta=(Date.parse(item.start)-Date.parse(day(clock)))/86400000;
  const soon=delta===0?t('Вылет сегодня','Bugun','Today'):delta===1?t('Вылет завтра','Ertaga','Tomorrow'):delta>1&&delta<=7?t('Через '+delta+' дн.',delta+' kundan so‘ng','In '+delta+' days'):'';
  const contacts=t('Наличие и контакты','Mavjudlik va kontaktlar','Availability and contacts');
  const image = item.image && item.image !== failedImage ? item.image : null;
  const included = [
    item.transferIncluded && t('Трансфер включён', 'Transfer kiritilgan', 'Transfer included'),
    item.insuranceIncluded && t('Страховка включена', 'Sug‘urta kiritilgan', 'Insurance included'),
  ].filter(Boolean);
  const hasFeeDetails = p.base || p.optional || p.supplements.length > 0;
  const cardId=`tour-${item.id}`;
  return <li className="resale-card rt-trip" id={cardId} ref={cardRef} tabIndex={-1}>
    <Link className="trip-cover" to={to} aria-label={title}>
      {image ? <img src={image} alt="" loading="lazy" onError={() => setFailedImage(image)}/> : <TourArt item={item}/>}
      {soon && <span>{soon}</span>}
      {!image && <small>{t('Иллюстрация направления', 'Yo‘nalish illyustratsiyasi', 'Destination illustration')}</small>}
    </Link>
    <div className="trip-info">
      <p className="trip-route"><PlaneTakeoff size={16}/>{[item.origin,item.destination].filter(Boolean).join(' → ')}</p>
      <h3><Link to={to}>{title}</Link></h3>
      <p className="trip-when"><CalendarDays size={16}/>{item.start?[dateLabel(item.start,lang),dateLabel(item.end,lang)].filter(Boolean).join(' — '):c.datesUnknown}</p>
      <HotelFacts item={item} lang={lang}/>
      <OfferStats stats={stats} lang={lang}/>
      {p.party&&<p>{p.party}</p>}
      {included.length > 0 && <ul className="trip-included" aria-label={t('Включено','Kiritilgan','Included')}>
        {included.map(label => <li key={label}><Check size={15} aria-hidden="true"/>{label}</li>)}
      </ul>}
      <div className="trip-foot">{item.providerName&&<span>{c.supplier} · {item.providerId?<Link to={'/profile/provider/'+item.providerId}>{item.providerName}</Link>:item.providerName}</span>}
      {item.saleEnds&&<span>{c.sale} {expiryText(item.saleEnds,lang)}</span>}
      {saleTime > 0 && <span className="rounded-full bg-[#FFEAD2] px-2 py-0.5 font-bold tabular-nums text-[#882d16]">⏳ {formatLeft(saleTime, t("д", "k", "d"))}</span>}</div>
      <Actions {...{item,lang,saved,compare}}/>
    </div>
    <div className="trip-buy">
      <small>{p.label}</small>
      <strong>{p.amount}</strong>
      <p>{p.terms}</p>
      {item.priceBasis==='total'&&item.price>0&&item.adults>1&&item.children===0&&<small>{new Intl.NumberFormat(lang,{maximumFractionDigits:2}).format((p.base?item.total:item.price)/item.adults)} {item.currency} · {t('на человека','kishi uchun','per person')}</small>}
      {hasFeeDetails && <details><summary>{t('Разбивка цены','Narx tafsilotlari','Price breakdown')}</summary>
        {p.base&&<p>{c.baseLine} · {p.base}</p>}{p.optional&&<p>{c.optional}</p>}
        {p.supplements.map(([k,v],i)=><p key={i}>{k} · {v}</p>)}

      </details>}
      {item.surchargesStatus === 'none' && <small>{c.noFees}</small>}
      {item.surchargesStatus === 'unknown' && (item.priceBasis || item.pricePeriod) && <small>{c.unknownFees}</small>}
      {role ? <Link data-track="seo_offer_open" data-service-id={item.id} to={`/?opened=${item.id}&view=contacts`} state={{returnTo:`${REFUSED_TOURS_PATH}#${cardId}`}}>{contacts}<ArrowRight size={17} aria-hidden="true"/></Link> : <GuestAvailabilityRequest serviceId={item.id} paidPath={`/?opened=${item.id}&view=contacts`} paidState={{returnTo:`${REFUSED_TOURS_PATH}#${cardId}`}}/>}
    </div>
    {extra}
  </li>;
}
export default function ResaleCatalogue({items:raw,state,clock,lang}) {
  const {hash}=useLocation();
  const restoredCard=useRef('');
  useEffect(()=>{
    if (!/^#tour-\d+$/.test(hash) || restoredCard.current===hash) return;
    const card=document.getElementById(hash.slice(1));
    if (!card) return;
    restoredCard.current=hash;
    card.focus({preventScroll:true});
    card.scrollIntoView({block:'center'});
  },[hash,raw]);
  const c=refusedToursContent(lang),u=resaleCopy(lang);
  const all=raw.map(s=>({...s,destination:cityLabel(s.destination,lang)}));
  const labels=shortcuts[lang]||shortcuts.ru;
  const role=localStorage.getItem('clientToken')?'client':(localStorage.getItem('token')||localStorage.getItem('providerToken'))?'provider':null;
  const defaults={destination:'',days:'',completeOnly:false,day:'',low:false};
  const [filters,setFilters]=useState(defaults),[panel,setPanel]=useState(''),[alerts,setAlerts]=useState(false);
  const change=values=>setFilters(f=>({...f,...values}));
  const toggle=name=>setPanel(p=>p===name?'':name);
  const dates=[...new Set(all.map(s=>s.start).filter(Boolean))].sort();
  const saved=useSaved(),compare=useState([]),[only,onlySet]=useState(false),t=tr(lang);
  const items=visibleTours(filterResaleTours(all,filters,clock),filters).filter(i=>!only||saved[0].includes(i.id)),destinations=[...new Set(all.map(s=>s.destination).filter(Boolean))].sort((a,b)=>a.localeCompare(b,lang));
  const groups=new Map();
  for(const item of items){
    const key=!filters.low&&item.hotel&&item.start&&item.end?JSON.stringify([item.hotel.trim().toLowerCase(),item.start,item.end,item.destination,item.origin,item.currency]):item.id;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(item);
  }
  const card=(item,extra)=> <OfferCard key={item.id} {...{item,lang,saved,compare,clock,extra,role}}/>;
  const start=filters.day||day(clock);
  return <div className="resale-page">
    <Compare list={all.filter(x=>compare[0].includes(x.id))} lang={lang} clear={()=>compare[1]([])}/>
    <Link className="resale-back" to="/">← {c.back}</Link>
    <header className="rt-banner">
      <div className="rt-copy">
        <p className="rt-kicker"><PlaneTakeoff size={16}/> {u.eyebrow}</p>
        <h1>{c.title}</h1>
        <div className="rt-actions">
          <button type="button" aria-expanded={alerts} onClick={()=>setAlerts(!alerts)}><Bell size={17}/>{labels[4]}</button>
          <a href="https://t.me/OTKAZNYX_TUROV_UZB_BOT?start=refused_tashkent" target="_blank" rel="noopener noreferrer"><Send size={16}/>{labels[5]}</a>
        </div>
      </div>
      <nav aria-label={labels[11]} className="rt-links">
        {Object.entries(destinationPages).map(([slug,d])=><Link key={slug} to={'/destinations/'+slug}><span>{d.names[lang]}</span><ArrowUpRight size={16}/></Link>)}
      </nav>
    </header>
    {alerts&&(role?<OfferWishes role={role} lang={lang} key={start+filters.destination+filters.days} initialTab="add" preset={{origin:t("Ташкент","Toshkent","Tashkent"),destination:filters.destination,any:!filters.destination,start,end:filters.day||day(clock,Number(filters.days||30)-1)}}/>:<div className="rt-login"><p>{labels[6]}</p><Link to="/client/login">{labels[7]}</Link><Link to="/login">{labels[8]}</Link></div>)}
    <div className="tx-sticky"><div className="rt-tools">
      <button aria-pressed={filters.days==='7'} onClick={()=>change({days:filters.days==='7'?'':'7',day:'',low:false})}><Flame size={17}/>{{ru:'Ближайшие 7 дней',uz:'Yaqin 7 kun',en:'Next 7 days'}[lang]}</button>
      <button aria-pressed={filters.low} onClick={()=>change({low:!filters.low})}><ArrowDownNarrowWide size={17}/>{labels[1]}</button>
      <button aria-expanded={panel==='place'} onClick={()=>toggle('place')}><MapPin size={17}/>{filters.destination||labels[2]}<ChevronDown size={14}/></button>
      <button aria-expanded={panel==='date'} onClick={()=>toggle('date')}><CalendarDays size={17}/>{filters.day?dateLabel(filters.day,lang):labels[3]}<ChevronDown size={14}/></button>
    </div>
    {panel&&<div className="rt-options">{(panel==='place'?['',...destinations]:['',...dates]).map(value=><button key={value} aria-pressed={panel==='place'?filters.destination===value:filters.day===value&&!filters.days} onClick={()=>{change(panel==='place'?{destination:value}:{day:value,days:''});setPanel('')}}>{panel==='place'?value||u.allDestinations:value?dateLabel(value,lang):labels[10]}</button>)}</div>}
    </div><section id="resale-offers" className="resale-offers" aria-labelledby="resale-offers-title">
      <div className="resale-section-head"><div><h2 id="resale-offers-title">{{ru:'Туры в продаже',uz:'Sotuvdagi turlar',en:'Available tours'}[lang]}</h2></div><p role="status" aria-live="polite" className="resale-count">{u.count}: <strong>{items.length}</strong></p></div>
      <div className="rt-meta">
        <button aria-pressed={only} onClick={()=>onlySet(!only)}>♡ {t('Избранное','Saralangan','Favorites')} · {all.filter(i=>saved[0].includes(i.id)).length}</button>
        <button aria-pressed={filters.days==='30'} onClick={()=>change({days:filters.days==='30'?'':'30',day:''})}>{u.month}</button>
        <label><input type="checkbox" checked={filters.completeOnly} onChange={e=>change({completeOnly:e.target.checked})}/>{u.clearOnly}</label>
        {Object.values(filters).some(Boolean)&&<button onClick={()=>{setFilters(defaults);setPanel('')}}>{u.reset}</button>}
        <a href="#resale-trust">{u.how} ↓</a>
      </div>
      {filters.low&&<p className="resale-refresh">{labels[13]}</p>}
      {state.refreshedAt&&<p className="resale-refresh">{u.refreshed}: {new Intl.DateTimeFormat(lang==='en'?'en-GB':lang==='uz'?'uz-UZ':'ru-RU',{timeZone:'Asia/Tashkent',hour:'2-digit',minute:'2-digit'}).format(new Date(state.refreshedAt))} · {u.refreshHint}</p>}
      {state.error&&<p role="status" className="resale-notice">{c.error}</p>}
      {items.length?<ul className="resale-grid">{[...groups.values()].map(([item,...rest])=>card(item,rest.length?<details className="tx-more"><summary>{t('Ещё варианты в этом отеле','Boshqa variantlar','More at this hotel')} · {rest.length} · {rest.slice(0,2).map(x=>resalePrice(x,lang).amount).join(' / ')}</summary><ul>{rest.map(i=>card(i))}</ul></details>:null))}</ul>:<p role="status" className={state.loading?"resale-empty tx-loading":"resale-empty"}>{state.loading?c.loading:state.error?c.error:only?t('Нет избранных туров по этим условиям','Saralangan tur yo‘q','No matching favorites'):all.length?u.noMatches:c.empty}</p>}
    </section>
    <section id="resale-trust" className="resale-trust" aria-labelledby="resale-trust-title"><h2 id="resale-trust-title">{u.trustTitle}</h2><ol className="resale-trust__steps">{u.trust.map(([title,text],i)=><li key={title}><span className="resale-step" aria-hidden="true">0{i+1}</span><h3>{title}</h3><p>{text}</p></li>)}</ol><div className="resale-trust__footer"><div><Link to="/page/oferta">{u.terms} ↗</Link><Link to="/page/contacts">{u.contacts} ↗</Link></div></div></section>
    <section className="resale-faq"><h2>{c.faqTitle}</h2>{c.faq.map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}</section>
  </div>;
}
