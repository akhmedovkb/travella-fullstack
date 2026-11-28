/* Scoped to /tikka/. Never cache API, contacts, credentials or order submissions. */
const CACHE='donas-tikka-static-v1';
const OFFLINE='/tikka/offline.html';
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll([OFFLINE,'/tikka/icon-192.png','/tikka/icon-512.png'])));self.skipWaiting();});
self.addEventListener('activate',event=>{event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('donas-tikka-static-')&&key!==CACHE)await caches.delete(key);await self.clients.claim();})());});
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==self.location.origin||request.headers.has('authorization')||url.pathname.startsWith('/api/'))return;
 if(request.mode==='navigate'&&url.pathname.startsWith('/tikka/')){event.respondWith(fetch(request).catch(()=>caches.match(OFFLINE)));return;}
 if(!/^\/assets\/[^/]+\.(?:js|css|woff2)$/.test(url.pathname)&&!['/tikka/icon-192.png','/tikka/icon-512.png'].includes(url.pathname))return;
 event.respondWith((async()=>{const cached=await caches.match(request);if(cached)return cached;const response=await fetch(request);if(response.ok&&response.type==='basic'){const cache=await caches.open(CACHE);await cache.put(request,response.clone());const keys=await cache.keys();const assets=keys.filter(k=>new URL(k.url).pathname.startsWith('/assets/'));for(const key of assets.slice(0,Math.max(0,assets.length-60)))await cache.delete(key);}return response;})());
});
