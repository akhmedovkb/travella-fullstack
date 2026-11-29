/* Scoped to /tikka/. Never cache API, contacts, credentials or order submissions. */
const CACHE='donas-tikka-static-__TIKKA_RELEASE__';
const OFFLINE='/tikka/offline.html';
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll([OFFLINE,'/tikka/icon-192.png','/tikka/icon-512.png'])));self.skipWaiting();});
self.addEventListener('activate',event=>{event.waitUntil((async()=>{
 const old=(await caches.keys()).filter(key=>key.startsWith('donas-tikka-static-')&&key!==CACHE);
 for(const key of old)await caches.delete(key);
 await self.clients.claim();
 // Upgrade old installed shells only on a read-only landing page. Never reload editors.
 if(old.length)for(const client of await self.clients.matchAll({type:'window'})){
  const url=new URL(client.url);
  // Do not await navigation here: its fetch waits for this activation to finish.
  if(url.origin===self.location.origin&&url.pathname.replace(/\/$/,'')==='/tikka/manage/business')client.navigate(client.url).catch(()=>{});
 }
})());});
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==self.location.origin||request.headers.has('authorization')||url.pathname.startsWith('/api/'))return;
 if(request.mode==='navigate'&&url.pathname.startsWith('/tikka/')){event.respondWith(fetch(request).catch(()=>caches.match(OFFLINE)));return;}
 if(!/^\/assets\/[^/]+\.(?:js|css|woff2)$/.test(url.pathname)&&!['/tikka/icon-192.png','/tikka/icon-512.png'].includes(url.pathname))return;
 event.respondWith((async()=>{const cached=await caches.match(request);if(cached)return cached;const response=await fetch(request);if(response.ok&&response.type==='basic'){const cache=await caches.open(CACHE);await cache.put(request,response.clone());const keys=await cache.keys();const assets=keys.filter(k=>new URL(k.url).pathname.startsWith('/assets/'));for(const key of assets.slice(0,Math.max(0,assets.length-60)))await cache.delete(key);}return response;})());
});
