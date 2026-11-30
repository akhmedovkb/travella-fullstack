import React from 'react';
import {Link,useParams} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import usePublicOffers from '../hooks/usePublicOffers';
import PublicOfferLinks from '../components/PublicOfferLinks';
import {offerCopy,destinationContent,destinationKey} from '../../../shared/offerPresentation';
export default function DestinationOffers(){
 const {destination}=useParams(),{i18n}=useTranslation(),lang=(i18n.resolvedLanguage||'ru').split('-')[0],c=offerCopy(lang),content=destinationContent(destination,lang);
 const items=usePublicOffers().filter(item=>destinationKey(item)===destination);
 if(!content)return null;
 return <main className="max-w-6xl mx-auto p-4 sm:p-8"><Link to="/" className="text-slate-700 underline">← {c.browse}</Link><header className="mt-6 rounded-2xl bg-[#FFEAD2] p-6 sm:p-8"><p className="text-sm font-bold">{c.destinations}</p><h1 className="mt-2 text-3xl font-bold">{content.title}</h1><p className="mt-4 max-w-3xl leading-7">{content.intro}</p></header>{items.length?<PublicOfferLinks items={items} title={c.browse} lang={lang}/>:<p className="my-8">{c.noOffers}</p>}<section className="mt-10"><h2 className="text-2xl font-bold">{c.faq}</h2><dl className="mt-5 space-y-6">{content.faq.map(([q,a])=><div key={q}><dt className="font-bold">{q}</dt><dd className="mt-2 text-slate-600 leading-7">{a}</dd></div>)}</dl></section></main>;
}
