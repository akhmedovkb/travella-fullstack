import React,{useState} from 'react';
import {Link} from 'react-router-dom';
import {refusedToursContent} from '../../../shared/refusedTours';
import {resaleCopy,resalePrice,filterResaleTours} from '../../../shared/refusedToursPresentation';
import {dateLabel,servicePath} from '../../../shared/seo';
import {displayValue,expiryText} from '../../../shared/offerPresentation';
import './ResaleCatalogue.css';

function OfferCard({item,lang}) {
  const c=resaleCopy(lang),p=resalePrice(item,lang);
  return <li className="resale-card">
    <div className="resale-card__image">{item.image?<img src={item.image} alt="" loading="lazy" decoding="async" width="480" height="270"/>:<span aria-hidden="true">✈️</span>}<span className="resale-card__badge">{p.complete?'✓':'ⓘ'} {p.complete?c.priceClear:c.priceCheck}</span></div>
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
export default function ResaleCatalogue({items:all,state,clock,lang}) {
  const c=refusedToursContent(lang),u=resaleCopy(lang);
  const [filters,setFilters]=useState({destination:'',days:'',completeOnly:false});
  const items=filterResaleTours(all,filters,clock),destinations=[...new Set(all.map(s=>s.destination).filter(Boolean))].sort((a,b)=>a.localeCompare(b,lang));
  return <div className="resale-page">
    <Link className="resale-back" to="/">← {c.back}</Link>
    <header className="resale-hero"><div><p className="resale-eyebrow">{u.eyebrow}</p><h1>{c.title}</h1><p className="resale-hero__intro">{u.summary}</p><div className="resale-hero__actions"><a className="resale-button" href="#resale-offers">{u.browse} ↓</a><a className="resale-text-link" href="#resale-trust">{u.how} →</a></div></div><div className="resale-hero__aside"><span aria-hidden="true">✈️</span><p>{u.nearest}</p><p>{c.intro}</p></div></header>
    <section id="resale-offers" className="resale-offers" aria-labelledby="resale-offers-title">
      <div className="resale-section-head"><div><p className="resale-eyebrow">{u.nearest}</p><h2 id="resale-offers-title">{c.offers}</h2></div><p role="status" aria-live="polite" className="resale-count">{u.count}: <strong>{items.length}</strong></p></div>
      <form className="resale-filters" onSubmit={e=>e.preventDefault()}><label>{u.destination}<select value={filters.destination} onChange={e=>setFilters(f=>({...f,destination:e.target.value}))}><option value="">{u.allDestinations}</option>{destinations.map(d=><option key={d}>{d}</option>)}</select></label><label>{u.departure}<select value={filters.days} onChange={e=>setFilters(f=>({...f,days:e.target.value}))}><option value="">{u.anytime}</option><option value="7">{u.week}</option><option value="30">{u.month}</option></select></label><label className="resale-filters__check"><input type="checkbox" checked={filters.completeOnly} onChange={e=>setFilters(f=>({...f,completeOnly:e.target.checked}))}/><span>{u.clearOnly}</span></label>{(filters.days||filters.destination||filters.completeOnly)&&<button type="button" className="resale-text-link" onClick={()=>setFilters({destination:'',days:'',completeOnly:false})}>{u.reset}</button>}</form>
      {state.refreshedAt&&<p className="resale-refresh">{u.refreshed}: {new Intl.DateTimeFormat(lang==='en'?'en-GB':lang==='uz'?'uz-UZ':'ru-RU',{timeZone:'Asia/Tashkent',hour:'2-digit',minute:'2-digit'}).format(new Date(state.refreshedAt))} · {u.refreshHint}</p>}
      {state.error&&<p role="status" className="resale-notice">{c.error}</p>}
      {items.length?<ul className="resale-grid">{items.map(item=><OfferCard key={item.id} item={item} lang={lang}/>)}</ul>:<p role="status" className="resale-empty">{state.loading?c.loading:state.error?c.error:all.length?u.noMatches:c.empty}</p>}
    </section>
    <section id="resale-trust" className="resale-trust" aria-labelledby="resale-trust-title"><p className="resale-eyebrow">TRAVELLA</p><h2 id="resale-trust-title">{u.trustTitle}</h2><p className="resale-muted">{u.trustIntro}</p><ol className="resale-trust__steps">{u.trust.map(([title,text],i)=><li key={title}><span className="resale-step" aria-hidden="true">0{i+1}</span><h3>{title}</h3><p>{text}</p></li>)}</ol><div className="resale-trust__footer"><p>{u.bookingHint}</p><div><Link to="/page/oferta">{u.terms} ↗</Link><Link to="/page/contacts">{u.contacts} ↗</Link></div></div></section>
    <section className="resale-faq"><h2>{c.faqTitle}</h2>{c.faq.map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}</section>
  </div>;
}
