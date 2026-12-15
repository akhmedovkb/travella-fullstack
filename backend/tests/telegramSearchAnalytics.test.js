const test=require('node:test'),assert=require('node:assert/strict');
const {createTelegramSearchAnalytics,safeTarget}=require('../services/telegramSearchAnalytics');
const {createRouter}=require('../routes/telegramSearchAnalyticsRoutes');
const express=require('express');
test('tracked links, real redirects, deduplication, bot exclusion, protected report and filters',{skip:!process.env.GROUP_SQL_PGLITE_MODULE},async()=>{
 const {PGlite}=require(process.env.GROUP_SQL_PGLITE_MODULE),db=new PGlite();
 const pool={query:async(sql,args)=>!args&&sql.includes(';')?db.exec(sql):db.query(sql,args)};
 const analytics=createTelegramSearchAnalytics(pool);
 const meta={groupId:-100,groupTitle:'TEST GROUP',destination:'Фукуок'};
 const original={text:'TEST',extra:{reply_markup:{inline_keyboard:[[{text:'Open',url:'https://travella.uz/marketplace?opened=1237'}],[{text:'Private',url:'https://t.me/TestBot?start=pick_'+'a'.repeat(48)}]]}}};
 let server;
 try{
 await db.exec("CREATE TABLE services(id int,title text);INSERT INTO services VALUES(1237,'TEST OFFER')");
 await analytics.record({...meta,kind:'search',key:'search-one'});await analytics.record({...meta,kind:'search',key:'search-one'});
 const view=await analytics.decorate(original,meta);assert.equal(original.extra.reply_markup.inline_keyboard[0][0].url,'https://travella.uz/marketplace?opened=1237');
 const app=express();app.use('/api/telegram-search',createRouter(analytics,{authenticateToken:(req,res,next)=>req.get('authorization')==='Bearer test-admin'?next():res.sendStatus(401),requireAdmin:(_req,_res,next)=>next()}));
 server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));const base='http://127.0.0.1:'+server.address().port;
 const target=new URL(view.extra.reply_markup.inline_keyboard[0][0].url).pathname;
 let r=await fetch(base+target,{redirect:'manual',headers:{'user-agent':'Mozilla/5.0'}});assert.equal(r.status,302);assert.equal(r.headers.get('location'),'https://travella.uz/marketplace?opened=1237');assert.match(r.headers.get('cache-control'),/no-store/);assert.match(r.headers.get('x-robots-tag'),/noindex/);
 const cookie=r.headers.get('set-cookie').split(';')[0];await fetch(base+target,{redirect:'manual',headers:{cookie,'user-agent':'Mozilla/5.0'}});
 await fetch(base+target,{redirect:'manual',headers:{'user-agent':'TelegramBot'}});await fetch(base+target,{method:'HEAD',redirect:'manual',headers:{'user-agent':'Mozilla/5.0'}});
 r=await fetch(base+'/api/telegram-search/report');assert.equal(r.status,401);
 r=await fetch(base+'/api/telegram-search/report?days=999',{headers:{authorization:'Bearer test-admin'}});assert.equal(r.status,400);
 r=await fetch(base+'/api/telegram-search/report?days=30&group=-100',{headers:{authorization:'Bearer test-admin'}});const data=await r.json();assert.equal(data.totals.search,1);assert.equal(data.totals.card_open,1);assert.equal(data.offers[0].service_id,1237);assert.equal(data.daily[0].count,1);
 const privateTarget=new URL(view.extra.reply_markup.inline_keyboard[1][0].url).pathname;await fetch(base+privateTarget,{redirect:'manual',headers:{'user-agent':'Mozilla/5.0'}});await analytics.privateStarted('a'.repeat(48),'start-one');await analytics.privateStarted('a'.repeat(48),'start-one');
 const report=await analytics.report({days:30});assert.equal(report.totals.private_open,1);assert.equal(report.totals.private_start,1);
 await analytics.record({...meta,kind:'page',key:'older-page'});await db.query("UPDATE telegram_search_events SET created_at=NOW()-INTERVAL '15 days' WHERE kind='page'");assert.equal((await analytics.report({days:7})).totals.page,undefined);assert.equal((await analytics.report({days:30})).totals.page,1);
 assert.deepEqual((await analytics.report({days:30,groupId:-200})).totals,{});
 r=await fetch(base+'/api/telegram-search/go/not-a-token',{redirect:'manual'});assert.equal(r.status,404);
 assert.equal(safeTarget('https://evil.example/'),false);assert.equal(safeTarget('https://travella.uz.evil.example/marketplace?opened=1'),false);
 assert.doesNotMatch(JSON.stringify(report),/cookie|visitor|user_id|phone|question|ip_address/);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));await db.close();}
});
test('analytics storage failure keeps original working card and private links',async()=>{
 const analytics=createTelegramSearchAnalytics({query:async()=>{throw Error('offline');}}),view={extra:{reply_markup:{inline_keyboard:[[{text:'Card',url:'https://travella.uz/marketplace?opened=1'}]]}}};assert.equal(await analytics.decorate(view,{}),view);
});
