const test=require('node:test'),assert=require('node:assert/strict');
const {publicUrl,analyzePage,auditSite,fetchText,robotsBlocksAll}=require('../services/seoAudit');
const {normalizeEntry,createSeoPanel}=require('../services/seoPanel');
test('public URL validation prevents other domains, private pages and query imports',()=>{
 for(const u of ['http://travella.uz/ru','https://evil.example/ru','https://travella.uz.evil.example/ru','https://user:pass@travella.uz/ru','https://travella.uz/ru/admin','https://travella.uz/ru/dashboard/profile','https://travella.uz/api/health','https://travella.uz/ru?x=1'])assert.throws(()=>publicUrl(u));
 assert.equal(publicUrl('https://travella.uz/uz/services/123-tour'),'https://travella.uz/uz/services/123-tour');
 assert.throws(()=>normalizeEntry({url:'https://travella.uz/ru',status:'made_up'}));
});
test('technical checks parse reordered attributes and distinguish noindex from index status',()=>{
 const body=`<title>Tour</title><h1>Tour</h1><meta content="Good description" name="description"><link href="https://travella.uz/ru" rel="canonical"><script type="application/ld+json">{}</script>${['ru','uz','en'].map(l=>`<link href="https://travella.uz/${l}" hreflang="${l}" rel="alternate">`).join('')}`;
 assert.deepEqual(analyzePage('https://travella.uz/ru',{status:200,body}).issues,[]);
 const blocked=analyzePage('https://travella.uz/ru',{status:404,body:body+'<meta content="noindex, follow" name="robots">'});assert.equal(blocked.noindex,true);assert.ok(blocked.issues.includes('HTTP 404'));
 assert.equal(analyzePage('https://travella.uz/ru',{status:200,body,robots:'noindex'}).noindex,true);
});
test('audit caps samples, checks all language roots and never claims index confirmation',async()=>{
 const calls=[],r=await auditSite(Array.from({length:40},(_,i)=>`https://travella.uz/en/services/${i+1}-test`),async url=>{calls.push(url);return{status:200,body:url.endsWith('robots.txt')?'User-agent: *\nDisallow: /admin\nSitemap: https://travella.uz/sitemap.xml':url.endsWith('sitemap.xml')?'<urlset><url><loc>https://travella.uz/ru</loc></url></urlset>':'<title>TEST</title>'};});
 assert.equal(r.sampleCount,24);assert.equal(r.sitemapCount,1);assert.equal(r.robots.blocksEverything,false);assert.equal(r.scope,'sample');assert.ok(!JSON.stringify(r).includes('already_indexed'));for(const l of ['ru','uz','en'])assert.ok(calls.includes('https://travella.uz/'+l));
});
test('external redirects never fetched',async()=>{let calls=0;await assert.rejects(()=>fetchText('https://travella.uz/ru',async()=>{calls++;return new Response('',{status:302,headers:{location:'http://127.0.0.1/private'}});}),/Внешний/);assert.equal(calls,1);});
test('robots directives for another bot do not produce a false global block',()=>{
 assert.equal(robotsBlocksAll('User-agent: BadBot\nDisallow: /\n\nUser-agent: *\nAllow: /'),false);
 assert.equal(robotsBlocksAll('User-agent: *\nDisallow: /'),true);
 assert.equal(robotsBlocksAll('User-agent: *\nDisallow: /\n\nUser-agent: Googlebot\nAllow: /\n\nUser-agent: Yandex\nAllow: /'),false);
 const page=analyzePage('https://travella.uz/ru',{status:0,body:''});assert.deepEqual(page.issues,['HTTP недоступен']);
 assert.ok(analyzePage('https://travella.uz/ru',{status:200,body:'<title>TEST</title><script type="application/ld+json">bad json</script>'}).issues.includes('Ошибка JSON-LD'));
 assert.throws(()=>publicUrl('https://travella.uz/ru/%2fadmin'));
});
test('database seed, queue transitions, no accepted reset, import and audit history',{skip:!process.env.GROUP_SQL_PGLITE_MODULE},async()=>{
 const {PGlite}=require(process.env.GROUP_SQL_PGLITE_MODULE),db=new PGlite();
 const query=async(sql,args)=>sql.includes('pg_advisory_xact_lock')?{rows:[]}:sql.includes('CREATE TABLE')&&!args?(await db.exec(sql),{rows:[]}):db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})};
 const panel=createSeoPanel(pool,{audit:async urls=>({sampleCount:urls.length,pages:urls.map(url=>({url,issues:[]})),checkedAt:new Date().toISOString()})});
 try{
 let d=await panel.dashboard();assert.equal(d.queue.length,29);assert.equal(d.queue.filter(r=>r.status==='accepted').length,11);assert.equal(d.queue.filter(r=>r.status==='already_indexed').length,2);assert.equal(d.queue.filter(r=>r.status==='excluded').length,1);
 await panel.dashboard();assert.equal((await db.query('SELECT count(*)::int n FROM seo_panel_queue')).rows[0].n,29);
 const accepted=d.queue.find(r=>r.status==='accepted');await assert.rejects(()=>panel.update({...accepted,status:'pending'},7),/подтверждён/);
 await assert.rejects(()=>panel.update({url:'https://travella.uz/en/services/999-test',status:'accepted',confirmed:true},7),/Подтвердите/);
 await panel.update({url:'https://travella.uz/en/services/999-test',status:'accepted',confirmed:true,evidence:'Indexing requested: URL added to priority crawl queue'},7);
 await panel.update({url:'https://travella.uz/en/services/999-test',status:'already_indexed',confirmed:true},7);
 await panel.importJournal({rows:[{url:'https://travella.uz/en/services/999-test',status:'pending'}]},7);
 d=await panel.dashboard();assert.equal(d.queue.find(r=>r.url.endsWith('999-test')).status,'already_indexed');
 await panel.update({engine:'yandex',url:'https://travella.uz/uz',status:'pending'},7);d=await panel.dashboard();assert.equal(d.queue.filter(r=>r.engine==='yandex').length,1);
 await assert.rejects(()=>panel.importJournal({rows:[{url:'https://travella.uz/ru/new',status:'pending'},{url:'https://evil.example/ru'}]},7));assert.equal((await db.query("SELECT count(*)::int n FROM seo_panel_queue WHERE url='https://travella.uz/ru/new'")).rows[0].n,0);
 const journal={rows:[{url:'https://travella.uz/ru/new',status:'pending'},{url:'https://travella.uz/ru/new',status:'pending'}]};
 const preview=await panel.previewJournal(journal);assert.equal(preview.summary.added,1);assert.equal(preview.summary.duplicates,1);assert.equal((await db.query("SELECT count(*)::int n FROM seo_panel_queue WHERE url='https://travella.uz/ru/new'")).rows[0].n,0);
 await assert.rejects(()=>panel.previewJournal({rows:[{url:'https://travella.uz/ru/new',status:'pending'},{url:'https://travella.uz/ru/new',status:'submission_error'}]}),/разные результаты/);
 await assert.rejects(()=>panel.importJournal({rows:[{url:'https://travella.uz/ru/new',checkedAt:'2999-01-01'}]},7),/будущего/);
 await panel.recordReport({engine:'yandex',indexed:12,notIndexed:3,checkedAt:'2026-12-01T10:00:00Z',evidence:'TEST report observed'},7);
 await assert.rejects(()=>panel.recordReport({engine:'google',indexed:-1,notIndexed:0,checkedAt:'2099-01-01',evidence:'x'},7),/Укажите/);
 await assert.rejects(()=>panel.recordReport({engine:'yandex',indexed:1,notIndexed:1,checkedAt:'2026-11-30T00:00:00Z',evidence:'outdated report'},7),/старее/);
 d=await panel.dashboard();assert.equal(d.imported.yandex.indexed,12);assert.equal(d.imported.google.indexed,200);assert.ok(d.history.some(e=>e.action==='report_recorded'));
 await panel.runAudit(7);await assert.rejects(()=>panel.runAudit(7),/Проверка уже/);d=await panel.dashboard();assert.equal(d.audit.state,'completed');assert.ok(d.history.some(e=>e.action==='site_checked'));
 await db.exec("UPDATE seo_panel_audits SET created_at=NOW()-INTERVAL '2 minutes'");
 let finish,started;const paused=new Promise(r=>finish=r),progressed=new Promise(r=>started=r);
 const background=createSeoPanel(pool,{audit:async(urls,read,progress)=>{await progress({completed:1,total:4,stage:'pages'});started();await paused;return{sampleCount:4,pages:[],checkedAt:new Date().toISOString()};}});
 const job=await background.startAudit(7,['https://travella.uz/ru']);assert.equal(job.state,'running');await progressed;
 const during=await background.dashboard();assert.equal(Number(during.runningAudit.id),Number(job.jobId));assert.equal(during.runningAudit.result.progress.completed,1);assert.equal(during.audit.state,'completed');
 await assert.rejects(()=>background.startAudit(7),/Проверка уже/);finish();
 for(let i=0;i<30;i++){await new Promise(r=>setTimeout(r,10));d=await background.dashboard();if(!d.runningAudit)break;}assert.equal(d.runningAudit,null);assert.equal(Number(d.audit.id),Number(job.jobId));
 }finally{await db.close();}
});
test('HTTP router protects report and every mutation, malformed import is rejected',async()=>{
 const express=require('express'),{createRouter}=require('../routes/seoPanelRoutes');let writes=0;
 const app=express();app.use('/seo',createRouter({dashboard:async()=>({queue:[]}),update:async()=>{writes++;return{ok:true};},importJournal:async()=>{writes++;return{ok:true};},runAudit:async()=>{writes++;return{};}},{authenticateToken:(req,res,next)=>{const role=req.get('x-role');if(!role)return res.sendStatus(401);req.user={role,id:7};next();},requireAdmin:(req,res,next)=>req.user.role==='admin'?next():res.sendStatus(403)}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 try{for(const path of ['/seo','/seo/queue','/seo/import','/seo/import/preview','/seo/audit','/seo/report','/seo/sync','/seo/oauth/google/start'])for(const [role,status]of [[null,401],['client',403],['provider',403]]){const r=await fetch(base+path,{method:path==='/seo'?'GET':'POST',headers:role?{'x-role':role}:{}});assert.equal(r.status,status);}assert.equal(writes,0);const r=await fetch(base+'/seo',{headers:{'x-role':'admin'}});assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');const bad=await fetch(base+'/seo/import',{method:'POST',headers:{'x-role':'admin','content-type':'application/json'},body:'{bad'});assert.equal(bad.status,400);assert.match((await bad.json()).error,/JSON/);}finally{await new Promise(r=>server.close(r));}
});
