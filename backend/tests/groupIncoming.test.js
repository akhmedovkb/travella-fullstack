const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { PGlite } = require('@electric-sql/pglite');
const { createRouter } = require('../routes/telegramSearchAnalyticsRoutes');
const { createGroupIncoming, deliveryError } = require('../services/telegramGroupIncoming');
const { createPrivateGroupAssistant } = require('../telegram/handlers/groupAssistantPrivate');
const { createGroupAssistantStore } = require('../ai/groupAssistantStore');

test('journal captures only connected groups before routing, even when both classifiers miss', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const pool = {
    query:(sql,args)=>sql.includes('CREATE TABLE') ? db.exec(sql) : db.query(sql,args),
    connect:async()=>({ query:(sql,args)=>db.query(sql,args), release(){} }),
  };
  const store = createGroupAssistantStore(pool);
  await store.setAuto(-10077,1,true);
  const log = createGroupIncoming(pool);
  const bot = createPrivateGroupAssistant({pool,store,autoTours:true,
    now:()=>Date.parse('2026-12-20T09:00:00Z'),search:async()=>[]});
  await bot.initialize();
  const all = async () => (await db.query('select * from telegram_group_incoming order by id')).rows;
  const from = {id:1111,username:'private_name'};
  const ctx = (id,message={},extra={}) => ({
    message:{message_id:id,from,date:1797770000,...message},from,
    chat:{id:-10077,type:'supergroup',title:'Tours'},botInfo:{id:777,username:'test_bot'},
    reply:async()=>({message_id:1000+id}), ...extra
  });
  const send = c => log.middleware(c,()=>bot(c,()=>{}));
  await send(ctx(1,{text:'Не писать'},{chat:{id:-10088,type:'group'}}));
  await log.middleware(ctx(1,{text:'Личное'},{chat:{id:123,type:'private'}}),()=>{});
  assert.equal((await all()).length,0);
  const first=ctx(1,{text:'Дубай конец декабря'});
  await log.middleware(first,async()=>{
    assert.equal((await all())[0].status,'processing');
    await bot(first,()=>{});
  });
  await send(first);
  await send(ctx(2,{text:'Misrga yanvar boshiga'}));
  await send(ctx(3,{text:'Дубай?'}));
  await send(ctx(4,{text:'Занзибар ещё остался?'}));
  await send(ctx(5,{text:'Дай туры в Вьетнам'}));
  await send(ctx(6,{photo:[{file_id:'SECRET'}],caption:'@somebody me@site.com +998.90.123.45.67 https://test.uz/foo'}));
  await send(ctx(7,{voice:{file_id:'SECRET'}}));
  await send(ctx(8,{sender_chat:{id:90},text:'Дубай есть?'}));
  await send(ctx(9,{text:'/other'}));
  await send(ctx(10,{text:'Test'},{message:undefined,update:{update_id:22,edited_message:{message_id:1,text:'Дубай конец января'}}}));
  await send(ctx(11,{text:'Дубай есть?'},{reply:async()=>null}));
  const reject=ctx(12,{text:'Мисрга тур кк'});
  reject.from={id:1212}; reject.reply=async()=>{deliveryError(reject,{response:{error_code:403}});return null;};
  await send(reject);
  const items=await all();
  assert.deepEqual(items.map(m=>m.reason),['no_signal','no_signal','insufficient_context','unrecognized',null,
    'no_signal','no_text','sender_chat','command','edited','no_receipt','telegram_rejected']);
  assert.equal(items[1].language,'uz');
  assert.equal(items[4].status,'confirmed');
  assert.equal(Number(items[4].reply_id),1005);
  assert.equal(items[6].message_type,'voice');
  assert.equal(items[10].status,'unknown');
  assert.equal(items[11].status,'failed');
  assert.doesNotMatch(JSON.stringify(items),/somebody|private_name|SECRET|site\.com|998|test\.uz/);
  await assert.rejects(log.middleware(ctx(13,{text:'ok'}),async()=>{throw Error('broken');}));
  assert.equal((await all()).at(-1).status,'error');
  await store.setAuto(-10077,1,false);
  await send(ctx(14,{text:'Мисрга тур кк'}));
  assert.equal((await all()).at(-1).reason,'auto_off');
  await store.activate(-10077,1,false);
  await send(ctx(15,{text:'unrelated'}));
  assert.equal((await all()).length,14);
  const app=express();
  app.use(createRouter({}, {incomingLog:log,authenticateToken(req,res,next){
    const role=req.get('authorization');
    if(!role)return res.sendStatus(401);
    req.user={role,is_admin:role==='admin'||role==='client'};
    next();
  },requireAdmin:(_req,_res,next)=>next()}));
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.on('listening',resolve));
  t.after(()=>server.close());
  const get=(params='',role='admin')=>fetch('http://127.0.0.1:'+server.address().port+'/group-incoming'+params,
    {headers:{authorization:role}});
  assert.equal((await get('','')).status,401);
  for (const r of ['client','provider','moderator']) assert.equal((await get('',r)).status,403);
  assert.equal((await get('?before=invalid')).status,400);
  assert.equal((await get('?status=invalid')).status,400);
  const resp=await get('?reason=no_signal&language=uz&status=skipped');
  assert.equal(resp.headers.get('cache-control'),'no-store');
  assert.deepEqual((await resp.json()).items.map(i=>i.body),['Misrga yanvar boshiga']);
  await db.query("UPDATE telegram_group_incoming SET created_at=now()-interval '31 days'");
  assert.equal((await (await get()).json()).items.length,0);
  await log.purge();
  assert.equal((await all()).length,0);
});
