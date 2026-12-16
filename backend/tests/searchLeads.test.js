const test=require('node:test');
const assert=require('node:assert/strict');
const lib=import('../../frontend/src/utils/seoEvents.js');
test('search journey keeps a single visit and sends only allowlisted metadata',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const tracker=fs.readFileSync(path.join(__dirname,'../../frontend/src/utils/activityTracker.js'),'utf8')
   .replace(/^import .*$/gm,'').replaceAll('export function','function');
 const storage=new Map(),requests=[],listeners={};
 const location={pathname:'/ru/destinations/phuket',origin:'https://travella.uz',search:'?gclid=SECRET'};
 const context=vm.createContext({...await lib,URL,URLSearchParams,location,history:{pushState(){},replaceState(){}},
   document:{referrer:'https://google.com/',documentElement:{lang:'ru'},addEventListener:(name,fn)=>listeners[name]=fn},
   window:{location,addEventListener(){},setTimeout:()=>1},performance:{getEntriesByType:()=>[]},
   sessionStorage:{getItem:key=>storage.get(key),setItem:(k,v)=>storage.set(k,v)},localStorage:{getItem:()=>null},
   fetch:(url,args)=>{requests.push(JSON.parse(args.body));return Promise.resolve()},apiPost:async()=>{},setTimeout:()=>1});
 vm.runInContext(tracker,context);
 context.installActivityTracker();
 location.pathname='/ru/marketplace';location.search='';
 context.trackActivity('seo_service_view',{serviceId:15});
 listeners.click({target:{tagName:'A',dataset:{serviceId:'15',providerId:'2'},getAttribute:k=>k==='href'?'tel:SECRET':null}});
 context.trackActivity('seo_lead_submit',{serviceId:15,note:'SECRET'});
 assert.deepEqual(requests.map(r=>r.eventName),['seo_visit','seo_service_view','seo_contact_phone','seo_lead_submit']);
 assert.equal(new Set(requests.map(r=>r.meta.visit)).size,1);
 assert.ok(requests.every(r=>r.meta.channel==='paid_google'&&r.meta.landing==='/ru/destinations/phuket'));
 assert.equal(requests[2].providerId,2);
 assert.ok(!JSON.stringify(requests).includes('SECRET'));
});
test('separate paid, search and unrelated campaigns',async()=>{
 const {searchChannel}=await lib;
 for(const [ref,q,expected] of [
 ['https://www.google.com/search','','organic_google'],['https://yandex.uz/search','','organic_yandex'],
 ['','?gclid=123','paid_google'],['','?yclid=123','paid_yandex'],
 ['','?utm_source=yandex&utm_medium=cpc','paid_yandex'],['https://google.com','?utm_source=other&utm_medium=cpc','referral'],
 ['https://google.com.fake.com','','referral'],['','','direct']
 ])assert.equal(searchChannel(ref,q),expected);
});
test('retain landing and engine, expire idle visits and strip private values',async()=>{
 const {visitContext,seoEventPayload}=await lib;
 const v=visitContext(null,{id:'a',first:true,now:10,path:'/ru/services/1',referrer:'https://ya.ru',query:'?phone=12345'});
 const b=visitContext(v,{first:true,external:false,id:'b',now:100,path:'/ru'});
 assert.equal(b.id,'a');assert.equal(b.channel,'organic_yandex');assert.equal(b.landing,'/ru/services/1');
 assert.equal(visitContext(b,{now:1800100,id:'c',path:'/ru'}).channel,'direct');
 assert.equal(visitContext(b,{first:true,external:true,query:'?gclid=x',now:300,id:'d',path:'/ru'}).channel,'paid_google');
 assert.ok(!JSON.stringify(seoEventPayload('seo_visit',{phone:'12345'},'/ru?phone=12345')).includes('12345'));
});
