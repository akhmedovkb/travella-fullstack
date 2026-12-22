import { useRegisterOfferView } from '../hooks/useOfferStats';
import {resalePrice} from "../../../shared/refusedToursPresentation";
import {TourExtras,SegmentList,tr} from '../components/TripTools';
import {TourArt,HotelFacts} from '../components/TourVisual';
import {ArrowRight, ArrowUpRight, CalendarDays, Check, Expand, X, PlaneTakeoff, Building2, Clock3, MapPin} from 'lucide-react';
import {dateLabel} from '../../../shared/seo';
import './ServiceDetails.css';
import {searchContext} from '../utils/marketplaceBookingDates.mjs';
import GuestAvailabilityRequest from '../components/GuestAvailabilityRequest';
import PreliminaryTourPrice from '../components/PreliminaryTourPrice';
import React, { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import PublicOfferLinks from '../components/PublicOfferLinks';
import usePublicOffers from '../hooks/usePublicOffers';
import {trackActivity} from '../utils/activityTracker';
import {offerCopy} from '../../../shared/offerPresentation';
import {supplementLines,money,expiryText,destinationKey,destinationContent,relatedOffers} from '../../../shared/offerPresentation';
import { serviceFailureState } from '../utils/serviceSeoState';
import { copy, metadata, headTags, structuredData, languagePath, servicePath, serviceFacts, priceText, categoryName, staticPages, publicShell, providerMetadata } from '../../../shared/seo';

function applyHead(meta, lang, path, item = null) {
  document.title = meta.title;
  document.documentElement.lang = lang;
  document.head.querySelectorAll('[data-travella-seo], meta[name="description"], meta[name="robots"], link[rel="canonical"], link[rel="alternate"][hreflang], meta[property^="og:"], meta[name^="twitter:"], script[type="application/ld+json"]:not([data-resale])').forEach(node => node.remove());
  const holder = document.createElement('template');
  holder.innerHTML = headTags(meta, lang, path);
  [...holder.content.children].filter(node => node.tagName !== 'TITLE').forEach(node => { node.dataset.travellaSeo = 'true'; document.head.appendChild(node); });
  const schema = document.createElement('script');
  schema.type = 'application/ld+json'; schema.dataset.travellaSeo = 'true';
  schema.textContent = JSON.stringify(meta.url ? structuredData(meta, lang, item).filter(x=>x['@type']!=='ItemList') : []);
  document.head.appendChild(schema);
}
export function SeoHead() {
  const location = useLocation(); const { i18n } = useTranslation();
  const lang = String(i18n.resolvedLanguage || 'ru').split('-')[0];
  useEffect(() => {
    if (/^\/(?:services\/\d+|tikka(?:\/|$))/.test(location.pathname)) return;
    const providerMatch = location.pathname.match(/^\/profile\/provider\/(\d+)$/);
    if (providerMatch) {
      const controller = new AbortController();
      fetch('/api/seo/providers/' + providerMatch[1], { signal: controller.signal }).then(async response => {
        if (!response.ok) return null;
        return (await response.json()).item;
      }).then(provider => { if (provider && !controller.signal.aborted) { const meta = providerMetadata(provider, lang); meta.indexable = !location.search; applyHead(meta, lang, location.pathname); } }).catch(() => {});
      return () => controller.abort();
    }
    const meta = metadata(location.pathname, lang);
    meta.indexable = meta.indexable && (staticPages.includes(location.pathname) || publicShell(location.pathname)) && ![...new URLSearchParams(location.search).keys()].some(key => !/^utm_|^(gclid|fbclid)$/.test(key));
    if (!meta.indexable) meta.languages = [];
    applyHead(meta, lang, location.pathname);
  }, [location.pathname, location.search, lang]);
  return null;
}
export function SeoNotFound() {
  const { i18n } = useTranslation(); const c = copy[i18n.resolvedLanguage] || copy.ru;
  return <main className="max-w-3xl mx-auto p-8"><h1 className="text-2xl font-bold">{c.notFound}</h1><p className="my-4">{c.notFoundHint}</p><Link to="/" className="text-orange-600 underline">{c.back}</Link></main>;
}
function OfferPhoto({item,lang}){
 const dialog=React.useRef(null);
 const [bad,reject]=useState([]),[index,select]=useState(0),touch=React.useRef(null);
 const photos=[...new Set([item.image,...(item.photos||[])])].filter(url=>url&&!bad.includes(url));
 const src=photos[index]||photos[0],failed=!src;
 const move=n=>select((index+n+photos.length)%photos.length);
 const controls=photos.length>1&&<div className="tx-thumbs">{photos.map((url,i)=><button key={url} aria-label={item.title+' '+(i+1)} aria-pressed={src===url} onClick={()=>select(i)}><img src={url} alt=""/></button>)}</div>;
 if(failed)return item.category==='refused_tour'?<div className="sv-photo"><TourArt item={item}/></div>:null;
 return <div className="sv-photo" onTouchStart={e=>touch.current=e.touches[0].clientX} onTouchEnd={e=>{const dx=e.changedTouches[0].clientX-touch.current;if(Math.abs(dx)>45)move(dx<0?1:-1)}} onKeyDown={e=>{if(e.key==='ArrowRight')move(1);if(e.key==='ArrowLeft')move(-1)}}>
  <button type="button" onClick={()=>dialog.current.showModal()} aria-label={({ru:'Увеличить фото',uz:'Rasmni kattalashtirish',en:'Enlarge photo'})[lang]}>
   <img src={src} alt="" aria-hidden="true" className="sv-blur"/>
   <img src={src} alt={item.title} fetchPriority="high" onError={()=>{reject([...bad,src]);select(0)}}/>
   <span><Expand size={18}/></span>
  </button>
  {controls}<dialog ref={dialog} onClick={e=>{if(e.target===dialog.current)dialog.current.close()}}>
   <button type="button" aria-label={({ru:'Закрыть',uz:'Yopish',en:'Close'})[lang]} onClick={()=>dialog.current.close()}><X/></button>
   <img src={src} alt={item.title}/>
  {controls}</dialog>
 </div>;
}

export default function ServiceDetails() {
  const { idSlug } = useParams(); const id = Number(idSlug.split('-')[0]);
  const { i18n } = useTranslation(); const lang = String(i18n.resolvedLanguage || 'ru').split('-')[0]; const c = copy[lang];
  const items=usePublicOffers();
  const u=offerCopy(lang);
  useEffect(() => { window.scrollTo(0, 0); }, [id]);
  const [state, setState] = useState(() => {
    try { const item = JSON.parse(document.getElementById('travella-seo-data')?.textContent || '{}').service; if (item?.id === id) return { item }; } catch { /* Fall back to the public endpoint. */ }
    return { loading: true };
  });
  useEffect(()=>{if(state.item?.id===id)trackActivity('seo_service_view',{serviceId:id,providerId:state.item.providerId,meta:{language:lang}});},[id,lang,state.item?.id]);
  useEffect(() => {
    const controller = new AbortController(); setState(current => current.item?.id === id ? current : { loading: true });
    fetch('/api/seo/services/' + id, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw Object.assign(new Error('unavailable'), { status: response.status });
      return response.json();
    }).then(data => setState({ item: data.item })).catch(error => { if (error.name !== 'AbortError') setState(current => serviceFailureState(current, error.status)); });
    return () => controller.abort();
  }, [id]);
  useEffect(() => {
    if (state.item) applyHead(metadata(servicePath(state.item), lang, state.item), lang, servicePath(state.item), state.item);
    else if (state.error === 'notFound') { const meta = metadata('/services/' + id, lang); meta.title = c[state.error] + ' | Travella'; meta.indexable = false; meta.languages = []; meta.url = null; applyHead(meta, lang, '/services/' + id); }
  }, [state, lang, id, c]);
  useRegisterOfferView(id, state.item?.id === id && !state.error);
  if (state.loading) return <main className="max-w-3xl mx-auto p-8 tx-loading" aria-busy="true">{u.loading}</main>;
  if (state.error) return <main className="max-w-3xl mx-auto p-8"><h1 className="text-2xl font-bold">{c[state.error]}</h1><p className="my-4">{c[state.error === 'notFound' ? 'notFoundHint' : 'retry']}</p><Link to="/">{c.back}</Link></main>;
  const item = state.item;
  const destination=destinationKey(item);
  const facts=serviceFacts(item,lang);
  const dates=facts.find(([k])=>k===c.dates)?.[1];
  const tour=item.category==='refused_tour';
  const guestTour = tour && !['clientToken', 'providerToken', 'token'].some(key => localStorage.getItem(key));
  const quote=tour?resalePrice(item,lang):null;
  const fromTashkent=tour&&/^(ташкент|tashkent|toshkent|tas)(?:$|[ ,(/-])/i.test(item.origin||'');
  const shown=tour?[{ru:'Отель',uz:'Mehmonxona',en:'Hotel'}[lang],c.room,c.accommodation,c.food,u.nights]:[];
  const details=facts.filter(([k])=>!shown.includes(k)).filter(([k,v])=>![c.origin,c.destination,c.country,c.dates].includes(k)&&v!==u.included);
  const included=facts.filter(([,v])=>v===u.included).map(([k])=>k);
  const gala=item.gala;
  if(gala?.status==='included') included.push([u.gala,dateLabel(gala.date,lang)].filter(Boolean).join(' · '));
  const fees=supplementLines({...item,gala:['mandatory','optional'].includes(gala?.status)?gala:null},lang);
  if(gala?.date&&fees.length&&['mandatory','optional'].includes(gala.status)){
    const row=fees[fees.length-1];
    row[1]=row[1].replace(gala.date,dateLabel(gala.date,lang)||gala.date);
  }
  const route=[item.destination,item.country].filter((x,i,a)=>x&&a.indexOf(x)===i).join(', ');
  const title=item.title;
  const refused=item.category.startsWith('refused_');
  const basis=item.price!=null?priceText(item,lang).split(' · ').slice(1).join(' · '):'';
  const contactsLabel=tour?tr(lang)('Наличие и контакты','Mavjudlik va kontaktlar','Availability and contacts'):u.availability;
  const offerParams=searchContext(window.location.search);
  offerParams.set('opened',String(item.id));
  offerParams.set('view',tour?'contacts':'details');
  const offerPath='/?'+offerParams.toString();
  const offerState=tour?{returnTo:servicePath(item)}:undefined;
  return <main className={tour?"sv-page sv-tour":"sv-page"} data-service-id={item.id} data-provider-id={item.providerId||undefined}>
   <nav aria-label={c.marketplace}><Link to={fromTashkent?'/otkaznye-tury-iz-tashkenta':'/'}>{fromTashkent?{ru:'Туры из Ташкента',en:'Tours from Tashkent',uz:'Toshkentdan turlar'}[lang]:c.back}</Link>{destination&&<> / <Link to={'/destinations/'+destination}>{destinationContent(destination,lang).name}</Link></>}</nav>
   <article>
    <div className="sv-hero">
     <OfferPhoto key={item.id} item={item} lang={lang}/>
     <div className="sv-summary">
      <div className="sv-tag"><span>{categoryName(item,lang)}</span> #{item.id}</div>
      <h1>{tour&&item.hotel?item.hotel:title}</h1>
      {tour&&item.hotel&&item.title!==item.hotel&&<p className="sv-original">{title}</p>}
      {(item.origin||route)&&<div className="sv-route">{item.origin?<PlaneTakeoff size={19}/>:<MapPin size={19}/>}{item.origin}{item.origin&&route&&<ArrowRight size={16}/>}{route}</div>}
      {dates&&<div className="sv-route sv-trip-dates"><CalendarDays size={19} aria-hidden="true"/><span>{dates}</span></div>}
      {tour&&<HotelFacts item={item} lang={lang}/>}
      <section className="sv-price">
       <h2>{c.price}</h2>
       <PreliminaryTourPrice details={item} category={item.category}/>
       <strong>{item.price!=null?money(item.price,item.currency,lang):c.unknown}</strong>
       {item.roomPackageGuests > 1 && item.price > 0 ? <><p>{tr(lang)(`за пакет на ${item.roomPackageGuests} туристов`,`${item.roomPackageGuests} sayohatchi uchun paket`,`package for ${item.roomPackageGuests} travellers`)}</p><p>{money(item.price / item.roomPackageGuests,item.currency,lang)} · {tr(lang)("в среднем на человека","bir kishi uchun o‘rtacha","average per person")}</p></> : <>{basis&&<p>{basis}</p>}{quote?.party&&<p>{quote.party}</p>}</>}
       {tour&&!item.roomPackageGuests&&item.priceBasis==='total'&&item.price>0&&item.adults>1&&item.children===0&&<p>{money((quote.base?item.total:item.price)/item.adults,item.currency,lang)} · {c.perPerson}</p>}
       {item.total!=null&&<p>{u.total} · <b>{priceText({...item,price:item.total,pricePeriod:'full'},lang)}</b></p>}
       {guestTour ? <div id="tour-availability"><GuestAvailabilityRequest key={item.id} serviceId={item.id} paidPath={offerPath} paidState={offerState}/></div> : <Link data-track="seo_offer_open" to={offerPath} state={offerState}>{contactsLabel}<ArrowRight size={19} aria-hidden="true"/></Link>}
      </section>
      {item.saleEnds&&<div className="sv-expiry"><Clock3 size={16}/>{u.validUntil} · {expiryText(item.saleEnds,lang)}</div>}
     </div>
    </div>
    {tour&&<TourExtras key={item.id} item={item} lang={lang} label={guestTour ? tr(lang)('Уточнить наличие','Mavjudligini so‘rash','Check availability') : contactsLabel} price={quote.amount} to={offerPath} state={offerState} onAvailability={guestTour ? () => {
      const section = document.getElementById('tour-availability');
      section.scrollIntoView({ block: 'center' });
      const input = section.querySelector('input');
      if (input) input.focus({ preventScroll: true });
      else section.querySelector('button')?.click();
    } : undefined}/>}
    <div className={tour&&!item.segments?.length&&!details.length&&!item.program?"sv-body sv-compact":"sv-body"}>
     <div>
      {tour&&<SegmentList item={item} lang={lang}/>}{!!details.length&&<section><h2>{u.details}</h2><dl>{details.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>}
      {included.length>0&&<section><h2>{u.included}</h2><ul>{included.map(v=><li key={v}><Check size={16}/>{v}</li>)}</ul></section>}
      {item.program&&<section><h2>{u.program}</h2><p className="whitespace-pre-line">{item.program}</p></section>}
     </div>
     <aside>
      {item.providerId&&<Link className="sv-supplier" data-track="seo_supplier_open" to={'/profile/provider/'+item.providerId}><Building2/><span><small>{u.supplier}</small>{item.providerName||u.supplierProfile}{item.verified&&<small>✓ {tr(lang)('Проверен','Tasdiqlangan','Verified')}</small>}{item.reviews>0&&item.rating>0&&<small>★ {item.rating} · {tr(lang)('Отзывы','Sharhlar','Reviews')} ({item.reviews})</small>}</span><ArrowUpRight size={18}/></Link>}
      {refused && (fees.length > 0 || item.surchargesStatus === 'none') && <section><h2>{u.fees}</h2>{fees.length?<dl>{fees.map(([name,value],index)=><div key={index}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>:<p>{item.surchargesStatus==='none'?u.noFees:u.unknownFees}</p>}</section>}
      <section><h2>{u.terms}</h2><p>{u.termsHint}</p>{!refused && item.total == null && <p>{c.contactHint}</p>}</section>
     </aside>
    </div>
   </article>
   <PublicOfferLinks items={relatedOffers(item,items).map(i=>({...i,title:i.hotel||i.title}))} title={u.related} lang={lang}/>
  </main>;
}
