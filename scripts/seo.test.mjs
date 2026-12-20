import test from 'node:test';import assert from 'node:assert/strict';import handler from '../api/seo.js';import {metadata,headTags,servicePath,json,LANGUAGES} from '../shared/seo.js';
import {REFUSED_TOURS_PATH,selectRefusedTours,loadRefusedTours} from '../shared/refusedTours.js';
const item={id:1237,title:'Tour <script>',category:'refused_tour',origin:'Tashkent',destination:'Phu Quoc',start:'2099-12-29',end:'2100-01-05',price:4180,currency:'USD',image:null,updated:'2026-11-25T00:00:00.000Z'};
const realFetch=global.fetch;
test('Tashkent resale selection excludes other origins, categories, past departures and expired sales',()=>{
 const now=Date.parse('2026-12-08T20:00:00Z'); // Already December 9 in Tashkent.
 const valid={...item,start:'2026-12-10',saleEnds:'2026-12-10T00:00:00Z'};
 const offers=[valid,{...valid,id:2,origin:'Ташкент'},{...valid,id:3,origin:'Toshkent'},
 {...valid,id:4,origin:'Самарканд'},{...valid,id:5,category:'refused_hotel'},
 {...valid,id:6,saleEnds:'2026-12-08T20:00:00Z'},{...valid,id:7,start:'2026-12-08'},
 {...valid,id:8,origin:'Москва — Ташкент'},{...valid,id:9,start:'2026-12-09'}];
 assert.deepEqual(selectRefusedTours(offers,now).map(s=>s.id),[9,1237,3,2]);
});
test('resale catalogue follows cursors even when a page contains no current offers',async()=>{
 const calls=[];
 const items=await loadRefusedTours(async after=>{calls.push(after);return after===0?{items:[],nextCursor:500}:{items:[item],nextCursor:null};});
 assert.deepEqual(calls,[0,500]);assert.deepEqual(items.map(s=>s.id),[1237]);
 await assert.rejects(()=>loadRefusedTours(async()=>({items:[],nextCursor:0})),/CURSOR/);
});
test('localized resale links are in the footer and sitemap, outside the header',async()=>{
 const sitemap=(await request('/sitemaps/pages.xml')).body;
 for(const lang of LANGUAGES){
  const home=(await request('/'+lang)).body;
  const path='/'+lang+REFUSED_TOURS_PATH;
  const href='href="'+path+'"';
  assert.ok(!home.match(/<header\b[^>]*>[\s\S]*?<\/header>/)[0].includes(href));
  assert.equal(home.match(/<footer\b[^>]*>[\s\S]*?<\/footer>/)[0].split(href).length-1,1);
  assert.ok(sitemap.includes('<loc>https://travella.uz'+path+'</loc>'));
 }
});
test('resale landing has indexable HTML, exact H1, canonical and public cards',async()=>{
 const r=await request('/ru'+REFUSED_TOURS_PATH);
 assert.equal(r.code,200);assert.equal(r.headers['X-Robots-Tag'],'index, follow');
 assert.match(r.body,/<h1>Отказные туры из Ташкента<\/h1>/);
 assert.match(r.body,/<title>Отказные туры из Ташкента — актуальные цены \| Travella<\/title>/);
 assert.ok(r.body.includes('rel="canonical" href="https://travella.uz/ru'+REFUSED_TOURS_PATH+'"'));
 const body=r.body.split('<div id="root">')[1];assert.ok(body.includes('/ru'+servicePath(item)));assert.match(body,/4\s*180/);
 assert.equal((await request('/ru'+REFUSED_TOURS_PATH,false)).code,503);
 assert.equal((await request('/ru'+REFUSED_TOURS_PATH+'?sort=price')).headers['X-Robots-Tag'],'noindex, follow');
 for(const lang of LANGUAGES)assert.equal((await request('/'+lang+REFUSED_TOURS_PATH)).code,200);
});
async function request(path,upstream=true){global.fetch=async url=>{if(!upstream)throw Error('upstream');if(/services\/1147|providers\/999/.test(url))return {status:404};return {status:200,ok:true,json:async()=>String(url).includes('providers/')?{item:{id:Number(String(url).split('/').at(-1)),name:'Supplier '+String(url).split('/').at(-1),location:'Tashkent',languages:['en'],services:[item]}}:String(url).includes('services/')?{item}:{items:[item],maxId:1237,nextCursor:null}};};const u=new URL(path,'https://travella.uz');const res={code:200,headers:{},status(c){this.code=c;return this;},setHeader(k,v){this.headers[k]=v;return this;},send(body){this.body=body;return this;},end(){return this;}};await handler({url:u.pathname+u.search,query:{path:u.pathname,...Object.fromEntries(u.searchParams)},headers:{host:'travella.uz'}},res);global.fetch=realFetch;return res;}
test('three languages have canonical, reciprocal alternates and escaped metadata',()=>{for(const lang of LANGUAGES){const meta=metadata(servicePath(item),lang,item);const html=headTags(meta,lang,servicePath(item));assert.ok(html.includes('https://travella.uz/'+lang+'/services/1237'));for(const alternate of LANGUAGES)assert.ok(html.includes('hreflang="'+alternate+'"'));assert.ok(!html.includes('<script>'));}assert.ok(!json({title:'</script>'}).includes('</script>'));});
test('service HTML contains content and public price before JavaScript',async()=>{const r=await request('/ru'+servicePath(item));assert.equal(r.code,200);assert.ok(r.body.includes('<h1>Tour &lt;script&gt;</h1>'));assert.ok(r.body.includes('4180'));assert.ok(r.body.includes('application/ld+json'));});
test('legacy links redirect, private pages noindex, missing service and route return 404',async()=>{assert.equal((await request('/marketplace?opened=1237')).code,308);assert.equal((await request('/ru/services/1147')).code,404);assert.equal((await request('/not-real-seo')).code,404);assert.equal((await request('/admin/operations')).headers['X-Robots-Tag'],'noindex, follow');assert.equal((await request('/ru?opened=1237&view=details')).code,200);});
test('robots and sitemap are proper formats with public URLs',async()=>{const r=await request('/robots.txt');assert.ok(r.headers['Content-Type'].includes('text/plain'));assert.ok(r.body.includes('Sitemap: https://travella.uz/sitemap.xml'));const s=await request('/sitemaps/services-1.xml');assert.ok(s.body.includes('/en/services/1237-'));assert.ok(!s.body.includes('/admin'));});
test('upstream failure is retryable 503 instead of empty success',async()=>{const r=await request('/ru',false);assert.equal(r.code,503);assert.equal(r.headers['Retry-After'],'60');});

test('public information and provider pages remain indexable',async()=>{assert.equal((await request('/ru/profile/provider/1060')).headers['X-Robots-Tag'],'index, follow');assert.equal((await request('/ru/page/about')).headers['X-Robots-Tag'],'index, follow');});


test('provider pages have distinct server content, names and canonical, missing providers return 404',async()=>{
 const a=await request('/ru/profile/provider/53'),b=await request('/ru/profile/provider/149');
 assert.ok(a.body.includes('<h1>Supplier 53</h1>'));assert.ok(b.body.includes('<h1>Supplier 149</h1>'));assert.notEqual(a.body,b.body);assert.ok(a.body.includes('/ru/services/1237-'));assert.ok(a.body.includes('https://travella.uz/ru/profile/provider/53'));assert.equal((await request('/ru/profile/provider/999')).code,404);
});
test('India pages send their real localized content before JavaScript instead of a shared placeholder',async()=>{
 for(const lang of LANGUAGES){const b2b=await request('/'+lang+'/india/b2b'),check=await request('/'+lang+'/india/checkup');assert.equal(b2b.code,200);assert.equal(check.code,200);assert.ok((b2b.body.match(/<h2>/g)||[]).length>=3);assert.ok((check.body.match(/<h2>/g)||[]).length>=3);assert.notEqual(b2b.body,check.body);assert.ok(!b2b.body.includes('Current offers</h2><ul></ul>'));}
});
test('a temporary service refresh failure preserves valid content; only confirmed removal replaces it',async()=>{
 const {serviceFailureState}=await import('../frontend/src/utils/serviceSeoState.js');
 const before={item};assert.equal(serviceFailureState(before,503).item,item);assert.equal(serviceFailureState(before,undefined).item,item);assert.deepEqual(serviceFailureState(before,404),{error:'notFound'});assert.deepEqual(serviceFailureState({},503),{error:'unavailable'});
});

test('offer presentation localizes known codes and never duplicates the current service',async()=>{
 const {displayValue,relatedOffers,destinationKey}=await import('../shared/offerPresentation.js');
 for(const [lang,included,excluded,privateTransfer] of [
  ['ru','Включено','Не включено','Индивидуальный'],
  ['uz','Kiritilgan','Kiritilmagan','Individual'],
  ['en','Included','Not included','Private'],
 ]){
  assert.equal(displayValue('included',lang,'transfer'),included);
  assert.equal(displayValue(true,lang,'transfer'),included);
  assert.equal(displayValue('not included',lang,'transfer'),excluded);
  assert.equal(displayValue('none',lang,'transfer'),excluded);
  assert.equal(displayValue('private_transfer',lang,'transfer'),privateTransfer);
 }
 assert.equal(displayValue('Airport pickup by sedan','ru','transfer'),'Airport pickup by sedan');
 assert.equal(displayValue('half_day','ru','duration'),'Полдня');
 assert.equal(displayValue('TRIPLE','en','accommodation'),'TRPL · Triple');
 assert.equal(displayValue('group','en','format'),'Group');assert.equal(displayValue('group','uz','format'),'Guruhli');assert.match(displayValue('BB','ru','food'),/Завтраки/);assert.match(displayValue('DBL','en','accommodation'),/Double/);assert.equal(displayValue('Custom','en','food'),'Custom');
 assert.equal(destinationKey({destination:'ФУКУОК'}),'phu-quoc');
 const related=relatedOffers({...item,destination:'Phu Quoc'},[{...item,destination:'Phu Quoc'},{...item,id:1238,destination:'PQC'},{...item,id:1239,destination:'Dubai'}]);assert.deepEqual(related.map(s=>s.id),[1238]);
});
test('destination pages have useful localized HTML, canonical, reciprocal languages and sitemap links',async()=>{
 for(const lang of LANGUAGES){const result=await request('/'+lang+'/destinations/phu-quoc');assert.equal(result.code,200);assert.match(result.body,/hreflang="en"/);assert.match(result.body,new RegExp('https://travella.uz/'+lang+'/destinations/phu-quoc'));assert.ok(result.body.includes('<dl>'));}
 assert.ok((await request('/sitemaps/pages.xml')).body.includes('/en/destinations/phuket'));assert.equal((await request('/ru/destinations/unknown')).code,404);
});
test('SEO conversion events whitelist public identifiers and exclude private contact, query and form data',async()=>{
 const {seoEventPayload}=await import('../frontend/src/utils/seoEvents.js');const e=seoEventPayload('seo_contact_telegram',{serviceId:'1237',providerId:53,phone:'PRIVATE_PHONE',email:'PRIVATE_EMAIL',meta:{language:'en',comment:'PRIVATE_COMMENT'}},'/en/services/1237?token=PRIVATE_TOKEN');
 assert.equal(e.serviceId,1237);assert.equal(e.meta.language,'en');assert.equal(e.pagePath,'/en/services/1237');assert.doesNotMatch(JSON.stringify(e),/PRIVATE/);assert.equal(seoEventPayload('unknown'),null);
});

test('search attribution stores only a channel, never the search query or referrer',async()=>{
 const {seoChannel,seoEventPayload}=await import('../frontend/src/utils/seoEvents.js');assert.equal(seoChannel('https://www.google.com/search?q=PRIVATE_QUERY'),'organic_google');assert.equal(seoChannel('https://yandex.ru/search/?text=PRIVATE_QUERY'),'organic_yandex');assert.equal(seoChannel('https://google.com.attacker.invalid/?q=PRIVATE_QUERY'),'referral');assert.equal(seoChannel(''), 'direct');
 const e=seoEventPayload('seo_offer_open',{meta:{language:'uz',channel:'organic_yandex',referrer:'PRIVATE_QUERY'}});assert.equal(e.meta.channel,'organic_yandex');assert.doesNotMatch(JSON.stringify(e),/PRIVATE_QUERY/);
});

 test('error pages never canonicalize to home or advertise language alternates',async()=>{
 for(const path of ['/en/services/1147','/not-real-seo']){const r=await request(path);assert.equal(r.code,404);assert.doesNotMatch(r.body,/<link rel="(?:canonical|alternate)"/);assert.doesNotMatch(r.body,/"@type":"BreadcrumbList"/);assert.match(r.body,/noindex,follow/);}
 const unavailable=await request('/uz',false);assert.equal(unavailable.code,503);assert.doesNotMatch(unavailable.body,/<link rel="(?:canonical|alternate)"/);
 const privatePage=await request('/admin/operations');assert.doesNotMatch(privatePage.body,/<link rel="alternate"/);
});
