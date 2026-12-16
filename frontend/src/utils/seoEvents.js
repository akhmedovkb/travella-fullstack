const EVENTS=new Set(['seo_visit','seo_service_view','seo_offer_open','seo_related_open','seo_supplier_open','seo_contact_phone','seo_contact_telegram','seo_booking_submit','seo_lead_submit']);
export function seoEventPayload(name,extra={},path='/'){
 if(!EVENTS.has(name))return null;
 const id=value=>Number.isSafeInteger(Number(value))&&Number(value)>0?Number(value):undefined;
 return {eventName:name,eventType:name.endsWith('_view')?'page_view':'event',source:'web_seo',pagePath:path.split('?')[0],serviceId:id(extra.serviceId),providerId:id(extra.providerId),meta:{channel:['organic_google','organic_yandex','paid_google','paid_yandex','referral','direct'].includes(extra.meta?.channel)?extra.meta.channel:'direct',language:['ru','uz','en'].includes(extra.meta?.language)?extra.meta.language:'ru'}};
}

export function searchChannel(referrer,query=''){
 const q=new URLSearchParams(query);
 const source=(q.get('utm_source')||'').trim().toLowerCase();
 const medium=(q.get('utm_medium')||'').trim().toLowerCase();
 const engine=/^(google|googleads|google_ads|adwords)$/.test(source)?'google':/^(ya|yandex|yandex_direct|yandex\.direct)$/.test(source)?'yandex':'';
 const via=seoChannel(referrer);
 const google=['gclid','gbraid','wbraid'].some(k=>q.get(k)),yandex=!!q.get('yclid');
 if(google&&yandex)return 'referral';
 if(google||yandex)return google?'paid_google':'paid_yandex';
 if(source&&!engine)return 'referral';
 const search=engine||(via.startsWith('organic_')?via.slice(8):'');
 if(!search)return via;
 if(medium==='email'||medium==='social'||medium==='referral')return 'referral';
 if(/^(cpc|ppc|paid|paidsearch|paid_search|cpm|display|context)$/.test(medium)||/ads|adwords|direct/.test(source))return 'paid_'+search;
 if(medium&&!['organic','seo'].includes(medium))return 'referral';
 return 'organic_'+search;
}

export function visitContext(prev,{now,path,query,referrer,external,first,id}){
 const active=prev&&now>=prev.at&&now-prev.at<1800000;
 if(active&&!(first&&external))return {...prev,at:now};
 const channel=searchChannel(first?referrer:'',first?query:'');
 const landing=/^\/(?:(?:ru|uz|en)(?:\/|$))?(?:[a-z0-9_-]+\/?)*$/i.test(path)&&!/(?:^|\/)(?:admin|auth|login|reset|oauth|dashboard|verify|sso|token|password|tikka)(?:\/|$)/i.test(path)?path.slice(0,200):'/';
 return {id,channel,landing,at:now};
}

export function seoChannel(referrer){
 if(!referrer)return 'direct';
 try{const host=new URL(referrer).hostname.toLowerCase();if(/^(?:(?:www|m)\.)?google\.(com|ru|uz|co\.uk|kz|com\.tr|de|ae|kg|tj|com\.ua|co\.in)$/.test(host))return 'organic_google';if(/^(?:(?:www|m|clck)\.)?yandex\.(ru|com|uz|kz|by|com\.tr)$/.test(host)||host==='ya.ru')return 'organic_yandex';return 'referral';}catch{return 'direct';}
}
