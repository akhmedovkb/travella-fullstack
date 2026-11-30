const EVENTS=new Set(['seo_service_view','seo_offer_open','seo_related_open','seo_supplier_open','seo_contact_phone','seo_contact_telegram','seo_booking_submit','seo_lead_submit']);
export function seoEventPayload(name,extra={},path='/'){
 if(!EVENTS.has(name))return null;
 const id=value=>Number.isSafeInteger(Number(value))&&Number(value)>0?Number(value):undefined;
 return {eventName:name,eventType:name.endsWith('_view')?'page_view':'event',source:'web_seo',pagePath:path.split('?')[0],serviceId:id(extra.serviceId),providerId:id(extra.providerId),meta:{channel:['organic_google','organic_yandex','referral','direct'].includes(extra.meta?.channel)?extra.meta.channel:'direct',language:['ru','uz','en'].includes(extra.meta?.language)?extra.meta.language:'ru'}};
}

export function seoChannel(referrer){
 if(!referrer)return 'direct';
 try{const host=new URL(referrer).hostname.toLowerCase();if(/(^|\.)google\.(com|ru|uz|co\.uk)$/.test(host))return 'organic_google';if(/(^|\.)yandex\.(ru|com|uz|kz)$/.test(host)||host==='ya.ru')return 'organic_yandex';return 'referral';}catch{return 'direct';}
}
