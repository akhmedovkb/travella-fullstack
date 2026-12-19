const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {createSearchApis,SearchApiError,googleObservation}=require('../services/seoSearchApis');
const {createSeoAutoSync}=require('../services/seoAutoSync');
const {createSeoPanel}=require('../services/seoPanel');
const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
test('Google read-only service-account JWT, token cache, performance and URL inspection',async()=>{
 const {privateKey,publicKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048});const calls=[];
 const api=createSearchApis({env:{GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',client_email:'seo@example.iam.gserviceaccount.com',private_key:privateKey.export({type:'pkcs8',format:'pem'}),token_uri:'https://evil.example/token'})},clock:()=>Date.parse('2026-12-15T12:00:00Z'),request:async(url,opts)=>{
  calls.push({url,opts});assert.equal(opts.redirect,'error');
  if(url.includes('oauth2.')){const jwt=new URLSearchParams(opts.body).get('assertion'),[h,p,s]=jwt.split('.');assert.equal(crypto.verify('RSA-SHA256',Buffer.from(h+'.'+p),publicKey,Buffer.from(s,'base64url')),true);const claims=JSON.parse(Buffer.from(p,'base64url'));assert.equal(claims.scope,'https://www.googleapis.com/auth/webmasters.readonly');assert.equal(claims.aud,'https://oauth2.googleapis.com/token');assert.equal(claims.sub,undefined);return reply({access_token:'test-secret',expires_in:3600});}
  assert.equal(opts.headers.Authorization,'Bearer test-secret');if(url.includes('searchAnalytics')){const b=JSON.parse(opts.body);assert.equal(b.startDate,'2026-11-17');assert.equal(b.endDate,'2026-12-14');return reply({rows:[{clicks:5,impressions:50,ctr:.1,position:3}]});}
  if(url.endsWith('/sitemaps'))return reply({sitemap:[{path:'https://travella.uz/sitemap.xml',contents:[{indexed:'999999'}],errors:'0'}]});
  if(url.includes('index:inspect')){assert.equal(JSON.parse(opts.body).inspectionUrl,'https://travella.uz/ru');return reply({inspectionResult:{indexStatusResult:{verdict:'PASS',coverageState:'Indexed'}}});}
  return reply({permissionLevel:'siteRestrictedUser'});
 }});
 assert.equal(api.configured('google'),true);const s=await api.googleSummary();assert.equal(s.performance.clicks,5);assert.equal(s.indexed,undefined);assert.ok(!JSON.stringify(s).includes('999999'));assert.equal((await api.googleInspect('https://travella.uz/ru')).status,'indexed');assert.equal(calls.filter(c=>c.url.includes('oauth2.')).length,1);assert.ok(!calls.some(c=>/publish|recrawl|indexing\/v3/.test(c.url)));
});
test('Google errors are sanitized, readonly refresh supported, uncertain inspection stays unknown',async()=>{
 const env={GOOGLE_SEARCH_CONSOLE_CLIENT_ID:'client',GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET:'secret',GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN:'refresh-secret'};
 for(const [status,body,code]of [[401,{error:'invalid_grant',description:'refresh-secret'},'authorization_required'],[429,{error:{message:'secret'}},'quota_exceeded'],[403,{error:{message:'API has not been used',key:'secret'}},'api_not_enabled']]){
  const api=createSearchApis({env,request:async(_url,o)=>{assert.equal(new URLSearchParams(o.body).get('grant_type'),'refresh_token');return reply(body,status);}});await assert.rejects(()=>api.googleSummary(),e=>e.code===code&&!e.message.includes('secret'));
 }
 assert.equal(googleObservation({}).status,'unknown');assert.equal(googleObservation({inspectionResult:{indexStatusResult:{verdict:'PARTIAL'}}}).status,'unknown');assert.equal(googleObservation({inspectionResult:{indexStatusResult:{verdict:'FAIL',indexingState:'BLOCKED_BY_META_TAG'}}}).status,'blocked');
});
test('Yandex summary counts are separate from bounded URL samples; missing URL remains unknown',async()=>{
 const calls=[],api=createSearchApis({env:{YANDEX_WEBMASTER_TOKEN:'private-token'},request:async(url,opts)=>{calls.push(url);assert.equal(opts.headers.Authorization,'OAuth private-token');assert.ok(!opts.method||opts.method==='GET');
  if(url.endsWith('/v4/user/'))return reply({user_id:123});if(url.endsWith('/hosts/'))return reply({hosts:[{host_id:'https:travella.uz:443',ascii_host_url:'https://travella.uz/',verified:true}]});if(url.endsWith('/summary/'))return reply({searchable_pages_count:72,excluded_pages_count:19,sqi:10});
  if(url.includes('/all/history/'))return reply({indicators:{TOTAL_SHOWS:[{date:'2026-12-12',value:10},{date:'2026-12-13',value:30}],TOTAL_CLICKS:[{date:'2026-12-12',value:2},{date:'2026-12-13',value:2}],AVG_SHOW_POSITION:[{date:'2026-12-12',value:10},{date:'2026-12-13',value:2}]}});
  if(url.includes('/popular/'))return reply({queries:[{query_text:'tour',indicators:{TOTAL_SHOWS:6,AVG_SHOW_POSITION:3}}]});if(url.includes('/in-search/'))return reply({count:1,samples:[{url:'https://travella.uz/ru',last_access:'2026-12-14'}]});return reply({count:1,samples:[{url:'https://travella.uz/en',event:'REMOVED_FROM_SEARCH',event_date:'2026-12-14',excluded_url_status:'NOT_FOUND'}]});
 }});const r=await api.yandexSummary();assert.equal(r.queries[0].position,3);assert.equal(r.summary.indexed,72);assert.equal(api.yandexObservation('https://travella.uz/ru',r).status,'indexed');assert.equal(api.yandexObservation('https://travella.uz/en',r).status,'not_indexed');assert.equal(api.yandexObservation('https://travella.uz/uz',r).status,'unknown');assert.equal(calls.length,7);assert.equal(r.performance.clicks,4);assert.equal(r.performance.impressions,40);assert.equal(r.performance.ctr,.1);assert.equal(r.performance.position,4);assert.deepEqual(r.period,{start:'2026-12-12',end:'2026-12-13'});
});
test('persistent sync jobs keep submission ledger and historical snapshots; quota retains prior data',{skip:!process.env.GROUP_SQL_PGLITE_MODULE},async()=>{
 const {PGlite}=require(process.env.GROUP_SQL_PGLITE_MODULE),db=new PGlite();const query=async(sql,args)=>sql.includes('pg_advisory_xact_lock')?{rows:[]}:sql.includes('CREATE TABLE')&&!args?(await db.exec(sql),{rows:[]}):db.query(sql,args);const pool={query,connect:async()=>({query,release(){}})};
 let fail=false,unlock,entered;const hold=new Promise(r=>unlock=r),started=new Promise(r=>entered=r);
 const apis={configured:e=>e==='google',googleSummary:async()=>{entered();await hold;if(fail)throw new SearchApiError('quota_exceeded',429);return{source:'Google Search Console API',performance:{clicks:12},period:{start:'2026-11-17',end:'2026-12-14'}};},googleInspect:async()=>({status:'indexed',reason:'Indexed'})};
 const sync=createSeoAutoSync(pool,{apis,wait:async()=>{}}),panel=createSeoPanel(pool,{sync});
 async function settled(){for(let i=0;i<100;i++){await new Promise(r=>setTimeout(r,10));const d=await panel.dashboard();if(d.connections.google.state!=='running')return d;}throw Error('Sync did not settle');}
 try{
  const before=await panel.dashboard();assert.equal(before.connections.google.state,'ready');assert.equal(before.connections.yandex.state,'missing_credentials');await assert.rejects(()=>panel.startSync('yandex',7),e=>e.code==='missing_credentials');await assert.rejects(()=>panel.startSync('evil',7),e=>e.code==='invalid_engine');
  const job=await panel.startSync('google',7);await started;assert.equal((await panel.dashboard()).connections.google.state,'running');await assert.rejects(()=>panel.startSync('google',7),e=>e.code==='sync_recent_or_running');unlock();let d=await settled();assert.equal(d.connections.google.state,'connected');assert.equal(d.connections.google.snapshot.performance.clicks,12);assert.equal(d.imported.google.indexed,200);assert.deepEqual(d.queue.map(r=>[r.url,r.status]),before.queue.map(r=>[r.url,r.status]));assert.ok(d.queue.every(r=>r.api_status==='indexed'));assert.ok(d.history.some(r=>r.action==='api_sync_completed'));assert.equal((await query('SELECT used FROM seo_panel_api_usage')).rows[0].used,29);
  const reopened=createSeoPanel(pool,{sync:createSeoAutoSync(pool,{apis})});assert.equal((await reopened.dashboard()).connections.google.state,'connected');
  await query("UPDATE seo_panel_sync_runs SET created_at=NOW()-INTERVAL '16 minutes'");await assert.rejects(()=>sync.start('google',null,true),e=>e.code==='sync_not_due');fail=true;await panel.startSync('google',7);d=await settled();assert.equal(d.connections.google.state,'error');assert.equal(d.connections.google.errorCode,'quota_exceeded');assert.equal(d.connections.google.snapshot.performance.clicks,12);assert.ok(Date.parse(d.connections.google.nextRunAt)>Date.now()+23*3600000);await query("UPDATE seo_panel_sync_runs SET created_at=NOW()-INTERVAL '16 minutes'");await assert.rejects(()=>panel.startSync('google',7),e=>e.code==='sync_not_due');
  assert.equal(Number(job.jobId),1);
 }finally{sync.stop();await db.close();}
});

test('slow Google batch resumes oldest unchecked URLs and Yandex recovers independently',{skip:!process.env.GROUP_SQL_PGLITE_MODULE},async()=>{
 const {PGlite}=require(process.env.GROUP_SQL_PGLITE_MODULE),db=new PGlite();const query=async(sql,args)=>sql.includes('pg_advisory_xact_lock')?{rows:[]}:sql.includes('CREATE TABLE')&&!args?(await db.exec(sql),{rows:[]}):db.query(sql,args);const pool={query,connect:async()=>({query,release(){}})};
 let now=0, attempts=0, yAttempts=0;
 const seen=new Set();
 const apis={configured:()=>true,googleSummary:async()=>({source:'Google'}),
  googleInspect:async url=>{
   if(++attempts===1)throw new SearchApiError('provider_unavailable');
   assert.ok(!seen.has(url));seen.add(url);
   return {status:'indexed',reason:'OK'};
  },
  yandexSummary:async()=>{
   if(++yAttempts===1)throw new SearchApiError('invalid_response');
   return {inSearch:{items:[]},events:{items:[]},source:'Yandex'};
  },yandexObservation:()=>({status:'unknown',reason:'unknown'})};
 const sync=createSeoAutoSync(pool,{apis,clock:()=>now,wait:async ms=>{if(ms===350&&seen.size===3)now+=430000;}});
 async function run(engine){
  await sync.start(engine);
  for(let i=0;i<300;i++){
   await new Promise(r=>setTimeout(r,10));
   const h=(await sync.describe())[engine];
   if(h.state!=='running'){assert.equal(h.state,'connected',h.errorCode);return h.snapshot;}
  }
  throw Error('timeout');
 }
 try{
  await createSeoPanel(pool,{sync}).dashboard();
  const first=await run('google');
  assert.equal(first.checkedThisRun,3);assert.equal(first.remaining,26);
  await query("UPDATE seo_panel_sync_runs SET created_at=NOW()-INTERVAL '16 minutes'");
  const second=await run('google');
  assert.equal(second.remaining,0);assert.equal(second.checkedThisRun,26);
  assert.equal(seen.size,29);assert.equal(attempts,30);
  await run('yandex');assert.equal(yAttempts,2);
 }finally{sync.stop();await db.close();}
});
