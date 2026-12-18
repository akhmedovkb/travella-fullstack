import {PlaneTakeoff,Send,ArrowUpRight,ArrowDownNarrowWide,ChevronDown,Bell,CalendarDays,MapPin,Flame} from 'lucide-react';
import OfferWishes from './OfferWishes';
import React,{useState} from 'react';
import {Link} from 'react-router-dom';
import {refusedToursContent} from '../../../shared/refusedTours';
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

function OfferCard({item,lang}) {
  const c=resaleCopy(lang),p=resalePrice(item,lang);
  return <li className="resale-card">
    <div className="resale-card__image">{item.image?<img src={item.image} alt="" loading="lazy" decoding="async" width="480" height="270"/>:<div className="rt-fallback"><PlaneTakeoff size={25}/>{item.destination}</div>}<span className="resale-card__badge">{p.complete?'✓':'ⓘ'} {p.complete?c.priceClear:c.priceCheck}</span></div>
    <div className="resale-card__body">
      <p className="resale-card__route">✈️ {[item.origin,item.destination].filter(Boolean).join(' → ')}</p>
      <h3><Link to={servicePath(item)}>{item.hotel||item.title}</Link></h3>
      <p className="resale-card__dates">📅 {item.start?[dateLabel(item.start,lang),dateLabel(item.end,lang)].filter(Boolean).join(' — '):c.datesUnknown}{p.nights?' · '+p.nights+' '+c.nights:''}</p>
      <p className="resale-card__facts">{[p.party,item.room,item.food&&displayValue(item.food,lang,'food')].filter(Boolean).join(' · ')}</p>
      <div className={'resale-price'+(p.complete?' is-complete':'')}><p className="resale-price__label">{p.label}</p><p className="resale-price__amount">{p.amount}</p><p className="resale-price__terms">{p.terms}</p>{p.base&&<p className="resale-price__base">{c.baseLine}: {p.base}</p>}<p className="resale-price__fees">{p.complete?'✓':'ⓘ'} {p.feeLabel}</p>{p.optional&&<p className="resale-price__base">{c.optional}</p>}</div>
      {!!p.supplements.length&&<details className="resale-card__extras"><summary>{c.details}</summary><dl>{p.supplements.map(([k,v],i)=><div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></details>}
      <p className="resale-card__deadline">⏳ {item.saleEnds?c.sale+': '+expiryText(item.saleEnds,lang):c.noDeadline}</p>
      {item.providerName&&<p className="resale-card__supplier">{c.supplier}: {item.providerId?<Link to={'/profile/provider/'+item.providerId}>{item.providerName}</Link>:item.providerName}</p>}
      <Link className="resale-button resale-card__action" data-track="seo_related_open" data-service-id={item.id} to={servicePath(item)}>{c.confirm} <span aria-hidden="true">↗</span></Link>
    </div>
  </li>;
}
export default function ResaleCatalogue({items:raw,state,clock,lang}) {
  const c=refusedToursContent(lang),u=resaleCopy(lang);
  const all=raw.map(s=>({...s,destination:cityLabel(s.destination,lang)}));
  const labels=shortcuts[lang]||shortcuts.ru;
  const role=localStorage.getItem('clientToken')?'client':(localStorage.getItem('token')||localStorage.getItem('providerToken'))?'provider':null;
  const defaults={destination:'',days:'',completeOnly:false,day:'',low:false};
  const [filters,setFilters]=useState(defaults),[panel,setPanel]=useState(''),[alerts,setAlerts]=useState(false);
  const change=values=>setFilters(f=>({...f,...values}));
  const toggle=name=>setPanel(p=>p===name?'':name);
  const dates=[...new Set(all.map(s=>s.start).filter(Boolean))].sort();
  const items=visibleTours(filterResaleTours(all,filters,clock),filters),destinations=[...new Set(all.map(s=>s.destination).filter(Boolean))].sort((a,b)=>a.localeCompare(b,lang));
  return <div className="resale-page">
    <Link className="resale-back" to="/">← {c.back}</Link>
    <header className="rt-banner">
      <div className="rt-copy">
        <p className="rt-kicker"><PlaneTakeoff size={16}/> {u.eyebrow}</p>
        <h1>{c.title}</h1><p>{labels[9]}</p>
        <div className="rt-actions">
          <button type="button" aria-expanded={alerts} onClick={()=>setAlerts(!alerts)}><Bell size={17}/>{labels[4]}</button>
          <a href="https://t.me/OTKAZNYX_TUROV_UZB_BOT?text=%F0%9F%94%8D%20%D0%9D%D0%B0%D0%B9%D1%82%D0%B8%20%D1%83%D1%81%D0%BB%D1%83%D0%B3%D1%83" target="_blank" rel="noopener noreferrer"><Send size={16}/>{labels[5]}</a>
        </div>
      </div>
      <nav aria-label={labels[11]} className="rt-links">
        {Object.entries(destinationPages).map(([slug,d])=><Link key={slug} to={'/destinations/'+slug}><span>{d.names[lang]}</span><ArrowUpRight size={16}/></Link>)}
      </nav>
    </header>
    {alerts&&(role?<OfferWishes role={role} lang={lang} initialTab="add"/>:<div className="rt-login"><p>{labels[6]}</p><Link to="/client/login">{labels[7]}</Link><Link to="/login">{labels[8]}</Link></div>)}
    <div className="rt-tools">
      <button aria-pressed={filters.days==='7'} onClick={()=>change({days:filters.days==='7'?'':'7',day:'',low:false})}><Flame size={17}/>{labels[0]}</button>
      <button aria-pressed={filters.low} onClick={()=>change({low:!filters.low})}><ArrowDownNarrowWide size={17}/>{labels[1]}</button>
      <button aria-expanded={panel==='place'} onClick={()=>toggle('place')}><MapPin size={17}/>{filters.destination||labels[2]}<ChevronDown size={14}/></button>
      <button aria-expanded={panel==='date'} onClick={()=>toggle('date')}><CalendarDays size={17}/>{filters.day?dateLabel(filters.day,lang):labels[3]}<ChevronDown size={14}/></button>
    </div>
    {panel&&<div className="rt-options">{(panel==='place'?['',...destinations]:['',...dates]).map(value=><button key={value} aria-pressed={panel==='place'?filters.destination===value:filters.day===value&&!filters.days} onClick={()=>{change(panel==='place'?{destination:value}:{day:value,days:''});setPanel('')}}>{panel==='place'?value||u.allDestinations:value?dateLabel(value,lang):labels[10]}</button>)}</div>}
    <section id="resale-offers" className="resale-offers" aria-labelledby="resale-offers-title">
      <div className="resale-section-head"><div><p className="resale-eyebrow">{filters.low?labels[1]:u.nearest}</p><h2 id="resale-offers-title">{c.offers}</h2></div><p role="status" aria-live="polite" className="resale-count">{u.count}: <strong>{items.length}</strong></p></div>
      <div className="rt-meta">
        <button aria-pressed={filters.days==='30'} onClick={()=>change({days:filters.days==='30'?'':'30',day:''})}>{u.month}</button>
        <label><input type="checkbox" checked={filters.completeOnly} onChange={e=>change({completeOnly:e.target.checked})}/>{u.clearOnly}</label>
        {Object.values(filters).some(Boolean)&&<button onClick={()=>{setFilters(defaults);setPanel('')}}>{u.reset}</button>}
        <a href="#resale-trust">{u.how} ↓</a>
      </div>
      {filters.low&&<p className="resale-refresh">{labels[13]}</p>}
      {state.refreshedAt&&<p className="resale-refresh">{u.refreshed}: {new Intl.DateTimeFormat(lang==='en'?'en-GB':lang==='uz'?'uz-UZ':'ru-RU',{timeZone:'Asia/Tashkent',hour:'2-digit',minute:'2-digit'}).format(new Date(state.refreshedAt))} · {u.refreshHint}</p>}
      {state.error&&<p role="status" className="resale-notice">{c.error}</p>}
      {items.length?<ul className="resale-grid">{items.map(item=><OfferCard key={item.id} item={item} lang={lang}/>)}</ul>:<p role="status" className="resale-empty">{state.loading?c.loading:state.error?c.error:all.length?u.noMatches:c.empty}</p>}
    </section>
    <section id="resale-trust" className="resale-trust" aria-labelledby="resale-trust-title"><p className="resale-eyebrow">TRAVELLA</p><h2 id="resale-trust-title">{u.trustTitle}</h2><p className="resale-muted">{u.trustIntro}</p><ol className="resale-trust__steps">{u.trust.map(([title,text],i)=><li key={title}><span className="resale-step" aria-hidden="true">0{i+1}</span><h3>{title}</h3><p>{text}</p></li>)}</ol><div className="resale-trust__footer"><p>{u.bookingHint}</p><div><Link to="/page/oferta">{u.terms} ↗</Link><Link to="/page/contacts">{u.contacts} ↗</Link></div></div></section>
    <section className="resale-faq"><h2>{c.faqTitle}</h2>{c.faq.map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}</section>
  </div>;
}
