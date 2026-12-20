import React,{useState,useRef,useEffect} from 'react';
import {Heart,Columns2,Share2,Bell,Plane,ArrowRight,X,Check} from 'lucide-react';
import {Link} from 'react-router-dom';
import {servicePath,dateLabel} from '../../../shared/seo';
import {resalePrice} from '../../../shared/refusedToursPresentation';
import {trackActivity} from '../utils/activityTracker';
import {HotelFacts} from './TourVisual';
import OfferWishes from './OfferWishes';
import './TripTools.css';

export const tr=lang=>(ru,uz,en)=>({ru,uz,en}[lang]||ru);
export function day(now=Date.now(),offset=0){
 return new Date(+new Date(now)+(5+offset*24)*3600000).toISOString().slice(0,10);
}
export function useSaved(){
 const key='travella.savedTours.v1';
 const read=()=>{try{const list=JSON.parse(localStorage.getItem(key));return Array.isArray(list)?list:[]}catch{return []}};
 const [ids,set]=useState(read);
 useEffect(()=>{const sync=()=>set(read());window.addEventListener('storage',sync);return ()=>window.removeEventListener('storage',sync)},[]);
 return [ids,id=>{
 const next=ids.includes(id)?ids.filter(x=>x!==id):[...ids,id];
 if(next.length>ids.length)trackActivity('tour_favorite',{serviceId:id});
 set(next);try{localStorage.setItem(key,JSON.stringify(next))}catch{}
 }];
}
export function Actions({item,lang,saved,compare}){
 const t=tr(lang),[ids,toggle]=saved,liked=ids.includes(item.id),selected=compare?.[0].includes(item.id);
 return <div className="tx-actions">
 <button aria-label={t('Избранное','Saralangan','Favorites')} aria-pressed={liked} onClick={()=>toggle(item.id)}><Heart size={18} fill={liked?'currentColor':'none'}/></button>
 {compare&&<button disabled={!selected&&compare[0].length>=3} aria-pressed={selected} onClick={()=>compare[1](selected?compare[0].filter(id=>id!==item.id):[...compare[0],item.id])}><Columns2 size={16}/>{selected?t('В сравнении','Tanlandi','Selected'):t('Сравнить','Taqqoslash','Compare')}</button>}
 </div>
}
export function Compare({list,lang,clear}){
 const ref=useRef(),t=tr(lang),label=t('Сравнение','Taqqoslash','Compare');
 if(!list.length)return null;
 return <div className="tx-bar"><button disabled={list.length<2} onClick={()=>{ref.current.showModal();trackActivity('tour_compare',{serviceId:list[0].id,meta:{ids:list.map(x=>x.id)}})}}>{list.length===1?t('Выберите ещё тур','Yana tur tanlang','Select another tour'):label} · {list.length}/3</button>
 <button aria-label={t('Очистить','Tozalash','Clear')} onClick={clear}><X size={18}/></button>
 <dialog ref={ref} aria-label={label}><button onClick={()=>ref.current.close()} aria-label={t('Закрыть','Yopish','Close')}><X/></button>
 <div>{list.map(i=>{const price=resalePrice(i,lang);return <Link key={i.id} to={servicePath(i)}>
 <b>{i.hotel||i.title}</b><span>{i.origin} → {i.destination}</span><span>{dateLabel(i.start,lang)} – {dateLabel(i.end,lang)}</span><HotelFacts item={i} lang={lang}/><strong>{price.amount}</strong>{price.terms}<small>{price.feeLabel}</small></Link>})}</div></dialog></div>
}
export function SegmentList({item,lang}){
 const t=tr(lang);
 return item.segments?.length?<section className="tx-legs"><h2>{t('Перелёт','Parvoz','Flights')}</h2>{item.segments.map((l,i)=><div key={i}><b>{l.from} {l.depart}</b><span><Plane size={17}/>{l.number}</span><b>{l.to} {l.arrive}</b>{!!l.kg&&<small>{t('Багаж','Yuk','Baggage')} · {l.kg} kg</small>}</div>)}</section>:null
}
export function TourExtras({item,lang,price,label,to,state,onAvailability}){
 const t=tr(lang),saved=useSaved(),[mode,set]=useState(''),[copied,copy]=useState('');
 const role=localStorage.getItem('clientToken')?'client':localStorage.getItem('token')||localStorage.getItem('providerToken')?'provider':null;
 const url=location.origin+location.pathname,encoded=encodeURIComponent(url);
 const toggle=k=>set(mode===k?'':k);
 const [visible,show]=useState(false);
 useEffect(()=>{const el=document.querySelector('.sv-price');const observer=new IntersectionObserver(([e])=>show(e.boundingClientRect.bottom<65),{rootMargin:'-65px 0px 0px'});observer.observe(el);return ()=>observer.disconnect()},[]);
 return <><div className="tx-tools"><Actions {...{item,lang,saved}}/><button aria-expanded={mode==='share'} onClick={()=>toggle('share')}><Share2 size={16}/>{t('Поделиться','Ulashish','Share')}</button>
 <button aria-expanded={mode==='alert'} onClick={()=>toggle('alert')}><Bell size={16}/>{t('Следить за ценой','Narxni kuzatish','Price alerts')}</button></div>
 {mode==='share'&&<div className="tx-tools"><a target="_blank" rel="noreferrer" href={'https://t.me/share/url?url='+encoded}>Telegram</a><a target="_blank" rel="noreferrer" href={'https://wa.me/?text='+encoded}>WhatsApp</a><button onClick={async()=>{try{await navigator.clipboard.writeText(url);copy('ok')}catch{copy(url)}}}>{copied==='ok'?<Check/>:t('Копировать ссылку','Havolani nusxalash','Copy link')}</button>{copied===url&&<input readOnly value={url} onFocus={e=>e.target.select()}/>}</div>}
 {mode==='alert'&&(role?<OfferWishes role={role} lang={lang} initialTab="add" preset={{id:item.id,origin:item.origin,destination:item.destination,start:item.start,end:item.start,drops:true}}/>:<Link className="tx-login" to="/client/login">{t('Войдите для уведомлений по маршруту и дате','Bildirishnomalar uchun kiring','Sign in for route and date alerts')} →</Link>)}
 {visible&&<div className="tx-bar"><strong>{price}</strong>{onAvailability ? <button type="button" onClick={onAvailability}>{label}<ArrowRight size={16}/></button> : <Link data-track="seo_offer_open" to={to} state={state}>{label}<ArrowRight size={16}/></Link>}</div>}</>
}
