import React from 'react';
import {Link} from 'react-router-dom';
import {servicePath,priceText,dateLabel} from '../../../shared/seo';
export default function PublicOfferLinks({items,title,lang}){
 if(!items.length)return null;
 return <section className="mt-8" aria-label={title}><h2 className="text-xl font-bold mb-4">{title}</h2><ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{items.map(item=><li key={item.id} className="min-w-0 rounded-2xl border bg-white overflow-hidden"><Link data-track="seo_related_open" data-service-id={item.id} to={servicePath(item)} className="block h-full rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF5722]">{item.image&&<img src={item.image} alt="" loading="lazy" decoding="async" width="480" height="270" className="aspect-video w-full object-cover"/>}<div className="p-4"><h3 className="font-bold break-words">{item.title}</h3><p className="mt-2 text-sm text-slate-600">{[item.origin,item.destination].filter(Boolean).join(' → ')}</p><p className="mt-1 text-sm text-slate-600">{[dateLabel(item.start,lang),dateLabel(item.end,lang)].filter(Boolean).join(' — ')}</p><p className="mt-3 font-semibold">{priceText(item,lang)}</p></div></Link></li>)}</ul></section>;
}
