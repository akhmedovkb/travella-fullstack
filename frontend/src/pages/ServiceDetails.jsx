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
  document.head.querySelectorAll('[data-travella-seo], meta[name="description"], meta[name="robots"], link[rel="canonical"], link[rel="alternate"][hreflang], meta[property^="og:"], meta[name^="twitter:"], script[type="application/ld+json"]').forEach(node => node.remove());
  const holder = document.createElement('template');
  holder.innerHTML = headTags(meta, lang, path);
  [...holder.content.children].filter(node => node.tagName !== 'TITLE').forEach(node => { node.dataset.travellaSeo = 'true'; document.head.appendChild(node); });
  const schema = document.createElement('script');
  schema.type = 'application/ld+json'; schema.dataset.travellaSeo = 'true';
  schema.textContent = JSON.stringify(meta.url ? structuredData(meta, lang, item) : []);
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
export default function ServiceDetails() {
  const { idSlug } = useParams(); const id = Number(idSlug.split('-')[0]);
  const { i18n } = useTranslation(); const lang = String(i18n.resolvedLanguage || 'ru').split('-')[0]; const c = copy[lang];
  const items=usePublicOffers();
  const u=offerCopy(lang);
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
  if (state.loading) return <main className="max-w-3xl mx-auto p-8" aria-busy="true">{u.loading}</main>;
  if (state.error) return <main className="max-w-3xl mx-auto p-8"><h1 className="text-2xl font-bold">{c[state.error]}</h1><p className="my-4">{c[state.error === 'notFound' ? 'notFoundHint' : 'retry']}</p><Link to="/">{c.back}</Link></main>;
  const item = state.item;
  const related=relatedOffers(item,items),destination=destinationKey(item),fees=supplementLines(item,lang);
  return <main className="max-w-6xl mx-auto px-4 py-8 break-words" data-service-id={item.id} data-provider-id={item.providerId||undefined}>
    <nav aria-label={c.marketplace} className="flex flex-wrap gap-2 text-sm mb-5"><Link to="/" className="underline">{c.back}</Link>{destination&&<><span aria-hidden="true">/</span><Link to={'/destinations/'+destination} className="underline">{destinationContent(destination,lang).name}</Link></>}</nav>
    <article className="rounded-2xl border bg-white overflow-hidden shadow-sm">
      {item.image&&<img src={item.image} alt={item.title} width="1200" height="675" fetchPriority="high" decoding="async" className="aspect-video w-full max-h-96 object-contain bg-[#F1F1F1]"/>}
      <div className="p-5 sm:p-8"><p className="text-sm font-semibold text-slate-600">{categoryName(item,lang)} · #{item.id}</p><h1 className="mt-2 text-2xl sm:text-3xl font-bold leading-tight">{item.title}</h1>
      <div className="grid lg:grid-cols-[1fr_340px] gap-8 mt-6"><div className="min-w-0"><h2 className="text-lg font-bold">{u.details}</h2><dl className="grid sm:grid-cols-[180px_1fr] gap-x-5 gap-y-3 my-5">{serviceFacts(item,lang).map(([label,value])=><React.Fragment key={label}><dt className="font-semibold text-slate-600">{label}</dt><dd className="min-w-0">{value}</dd></React.Fragment>)}</dl>
      {item.program&&<section className="my-6"><h2 className="text-xl font-bold">{u.program}</h2><p className="mt-3 whitespace-pre-line leading-7">{item.program}</p></section>}
      <section className="mt-6 border-t pt-6"><h2 className="text-lg font-bold">{u.terms}</h2><p className="mt-3 text-slate-600 leading-7">{u.termsHint}</p>{item.saleEnds&&<p className="mt-3"><b>{u.validUntil}:</b> {expiryText(item.saleEnds,lang)}</p>}</section>
      </div><aside className="min-w-0"><section className="rounded-2xl bg-[#FFEAD2] p-5"><h2 className="font-semibold">{c.price}</h2><p className="text-2xl font-bold mt-3">{item.price!=null?money(item.price,item.currency,lang):c.unknown}</p>{item.price!=null&&<p className="mt-2 text-sm leading-6">{priceText(item,lang).split(' · ').slice(1).join(' · ')}</p>}
      {item.total!=null&&<p className="mt-4 border-t border-orange-200 pt-4"><span className="block text-sm">{u.total}</span><b className="block mt-1 text-xl">{priceText({...item,price:item.total,pricePeriod:'full'},lang)}</b></p>}
      {item.category.startsWith('refused_')&&<><h3 className="font-bold mt-5">{u.fees}</h3>{fees.length?<dl className="mt-2 space-y-3 text-sm">{fees.map(([name,value],index)=><div key={index}><dt className="font-semibold">{name}</dt><dd className="mt-1">{value}</dd></div>)}</dl>:<p className="mt-2 text-sm">{item.surchargesStatus==='none'?u.noFees:u.unknownFees}</p>}</>}
      {item.total==null&&<p className="mt-3 text-sm leading-6">{item.category.startsWith('refused_')?u.priceHint:c.contactHint}</p>}
      {item.category==='author_tour'&&<Link to={'/author-tours?service='+item.id} className="mt-5 flex justify-center rounded-xl bg-[#FF5722] px-5 py-3 font-bold text-white">{lang==='ru'?'Выбрать заезд и забронировать':'Choose a departure and book'}</Link>}
      <Link data-track="seo_offer_open" to={'/?opened='+item.id+'&view=details'} className="mt-5 flex justify-center rounded-xl bg-[#FF5722] text-slate-950 font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FF5722] px-5 py-3">{u.availability}</Link></section>
      {item.providerId&&<section className="mt-4 rounded-xl border p-5"><h2 className="text-sm text-slate-600">{u.supplier}</h2><Link data-track="seo_supplier_open" to={'/profile/provider/'+item.providerId} className="mt-2 block font-bold underline underline-offset-4">{item.providerName||u.supplierProfile}</Link></section>}
      </aside></div></div>
    </article><PublicOfferLinks items={related} title={u.related} lang={lang}/>
  </main>;
}
