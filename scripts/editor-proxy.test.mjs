import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {brotliDecompressSync,gunzipSync} from 'node:zlib';
import handler from '../api/proxy.js';
test('large private editor JSON is compressed after upstream decoding without changing fields',async()=>{
 const previousFetch=global.fetch,previousBackend=process.env.BACKEND_URL;
 const photo=randomBytes(100000).toString('base64'),card={id:1313,images:[photo],details:{copy:photo,terms:'Keep all original conditions'},price:374.84};
 process.env.BACKEND_URL='https://backend.example';
 let auth;
 global.fetch=async(url,options)=>{auth=options.headers.authorization;return new Response(JSON.stringify(card),{headers:{'content-type':'application/json','cache-control':'private, no-store'}});};
 try{for(const encoding of ['br','gzip','identity']){
  const headers=new Map(),res={status(n){assert.equal(n,200);return this;},setHeader(k,v){headers.set(k.toLowerCase(),v);},getHeader(k){return headers.get(k.toLowerCase());},send(v){this.body=v;}};
  await handler({method:'GET',query:{path:'providers/services/1313'},headers:{'accept-encoding':encoding,authorization:'Bearer isolated-test'}},res);
  const decoded=encoding==='br'?brotliDecompressSync(res.body):encoding==='gzip'?gunzipSync(res.body):res.body;
  assert.deepEqual(JSON.parse(decoded),card);assert.equal(auth,'Bearer isolated-test');assert.equal(headers.get('cache-control'),'private, no-store');
  if(encoding!=='identity'){assert.ok(res.body.length<decoded.length);assert.equal(headers.get('content-encoding'),encoding);}
 }}finally{global.fetch=previousFetch;if(previousBackend===undefined)delete process.env.BACKEND_URL;else process.env.BACKEND_URL=previousBackend;}
});
