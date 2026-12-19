const test=require('node:test'),assert=require('node:assert/strict');
const m=require('../services/seoMonitor');
const root='https://travella.uz';
test('reject incomplete sitemaps before changing the queue',async()=>{
 await assert.rejects(m.sitemap(async()=>[root+'/sitemaps/pages.xml']));
});
test('active queue, history, recovery, deduplicated notifications',{skip:!process.env.GROUP_SQL_PGLITE_MODULE},async()=>{
 const db=new (require(process.env.GROUP_SQL_PGLITE_MODULE).PGlite)();
 const pool={query:(sql,args)=>sql.includes('pg_advisory')?Promise.resolve({rows:[]}):db.query(sql,args),connect:async()=>({...pool,release(){}})};
 try{
 await db.exec(`CREATE TABLE seo_panel_queue(engine text,url text,source text,status text default 'pending',updated_at timestamptz,unique(engine,url));
 CREATE TABLE seo_panel_url_observations(engine text,url text,status text); CREATE TABLE seo_panel_settings(key text primary key,value jsonb);
 CREATE TABLE seo_panel_events(action text,meta jsonb);`+m.schema);
 const urls=[root+'/ru',root+'/uz/destinations/dubai',root+'/en/services/15-tour'];
 await m.reconcile(pool,urls,new Set([15]));
 await m.reconcile(pool,urls,new Set([15]));
 assert.equal((await db.query('select * from seo_panel_queue')).rows.length,6);
 await db.exec("UPDATE seo_panel_queue SET status='accepted'");
 await m.reconcile(pool,urls,new Set());
 assert.equal((await db.query('select * from seo_panel_queue where retired_at is not null')).rows.length,2);
 await m.reconcile(pool,urls,new Set([15]));
 assert.equal((await db.query("select * from seo_panel_queue where retired_at is null and status='accepted'")).rows.length,6);
 let sent=0;
 const trigger=msg=>m.incident(pool,'check',msg,{SEO_ALERT_CHAT_ID:'123',TELEGRAM_CLIENT_BOT_TOKEN:'mock'},async()=>{sent++;return {ok:true,json:async()=>({ok:true})}});
 await trigger('warning');await trigger('warning');assert.equal(sent,1);
 await trigger(null);await trigger('warning');assert.equal(sent,2);
 for(let i=0;i<2;i++)await m.record(pool,'google',{performance:{clicks:3},urlStatuses:[{status:'indexed',count:8}],queries:[{term:'tour'}]});
 const result=await m.insights(pool);
 assert.equal(result.daily.length,1);assert.equal(result.daily[0].metrics.indexed,8);assert.equal(result.catalogue.active,3);
 }finally{await db.close()}
});
test('one alert per engine and outage, recovery only after failure, restart and concurrent events',{skip:!process.env.GROUP_SQL_PGLITE_MODULE},async()=>{
 const {PGlite}=require(process.env.GROUP_SQL_PGLITE_MODULE),db=new PGlite();
 try{
  await db.exec('CREATE TABLE seo_panel_queue(id int);'+m.schema);
  const messages=[],env={SEO_ALERT_CHAT_ID:'123',TELEGRAM_CLIENT_BOT_TOKEN:'mock'};
  const send=async(_,options)=>{const body=JSON.parse(options.body);assert.equal(body.chat_id,'123');messages.push(body.text);return {json:async()=>({ok:true})}};
  const trigger=(engine,code,fn=send)=>m.syncAlert(db,engine,code,env,fn);
  await trigger('google',null);
  for(const engine of ['google','yandex']){
   await Promise.all(['provider_unavailable','invalid_response','sync_failed'].map(c=>trigger(engine,c)));
  }
  assert.equal(messages.length,2);
  await db.exec(m.schema);
  for(const engine of ['google','yandex'])await Promise.all([trigger(engine,null),trigger(engine,null)]);
  assert.equal(messages.length,4);
  assert.match(messages[2],/✅.*Google/);assert.match(messages[3],/✅.*Яндекс/);
  await trigger('google','quota_exceeded');
  await trigger('google',null,async()=>({json:async()=>({ok:false})}));
  await trigger('google',null);
  assert.equal(messages.length,6);
  let attempts=0;
  for(let i=0;i<2;i++)await trigger('google','sync_failed',async()=>{attempts++;throw Error('timeout')});
  assert.equal(attempts,1);
 }finally{await db.close()}
});
