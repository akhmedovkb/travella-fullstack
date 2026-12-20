const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { PGlite } = require('@electric-sql/pglite');
const { createRouter } = require('../routes/telegramSearchAnalyticsRoutes');
const { createAutoReplyLog } = require('../services/telegramAutoReplyLog');
const { createTourAuto } = require('../telegram/handlers/groupTourAuto');

const question = 'Ассаламу алейкум\nЕгипетка 4 одамга отказной тур борми\n28 декабрь йоки\nЯнварь бошига';
const testOffer = { id: 1357, title: 'Тестовая поездка в Египет', start: '2027-01-02',
  adults: 2, children: 0, infants: 0, priceBasis: 'total', price: 4100, currency: 'USD',
  origin: 'Ташкент', destination: 'Шарм', provider_id: 42, confidential: 'secret' };

test('group questions and Telegram receipts survive inbox cleanup, expire at day 30 and are admin only', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const pool = {
    query: (sql, args) => sql.includes('CREATE TABLE') ? db.exec(sql) : db.query(sql,args),
    connect: async () => ({ query: (sql,args) => db.query(sql,args), release() {} }),
  };
  const log = createAutoReplyLog(pool);
  const app = express();
  app.use('/api/telegram-search', createRouter({}, {
    replyLog: log,
    authenticateToken(req,res,next) {
      const role = req.get('authorization');
      if (!role) return res.sendStatus(401);
      req.user = { role, is_admin: role === 'admin' };
      next();
    },
    requireAdmin: (req,res,next) => req.user.is_admin ? next() : res.sendStatus(500),
  }));
  const server = app.listen(0,'127.0.0.1');
  await new Promise(resolve => server.on('listening',resolve));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/api/telegram-search/auto-replies';
  const get = (params='',role='admin') => fetch(url+params,{headers:{authorization:role}});
  const rows = async (params='') => (await (await get(params)).json()).items;
  const auto = createTourAuto({
    pool, now: () => Date.parse('2026-12-20T08:00:00Z'),
    store:{ autoEnabled: async () => true, reserve: async () => true },
    search: async () => Array.from({length:4},(_,i)=>({...testOffer,id:testOffer.id+i})),
  });
  await auto.initialize();
  const sent = [];
  const ctx = { chat:{id:-10012345,title:'Проверка Travella'}, from:{id:11}, botInfo:{id:12},
    message:{text:question,message_id:5},
    reply: async text => { sent.push(text); return {message_id:100+sent.length}; } };
  await auto.group(ctx);
  await auto.group(ctx);
  ctx.message = {text:'2 катта',message_id:6,reply_to_message:{from:ctx.botInfo,message_id:101}};
  await auto.group(ctx);
  assert.equal(sent.length,2);
  assert.equal((await fetch(url)).status,401);
  assert.equal((await get('','provider')).status,403);
  assert.equal((await get('','moderator')).status,403);
  assert.equal((await get('?language=invalid')).status,400);
  assert.equal((await get('?before=-1')).status,400);
  assert.match((await get()).headers.get('cache-control'),/no-store/);
  await db.exec("UPDATE telegram_group_tour_queries SET expires_at=now()-interval '1 hour'");
  await auto.tick({});
  const result = await rows('?language=uzc&status=confirmed');
  assert.equal(result.length,2);
  const [second,first]=result;
  assert.equal(first.question,question);
  assert.equal(first.kind,'clarification');
  assert.equal(first.answer,sent[0]);
  assert.equal(String(first.reply_id),'101');
  assert.ok(first.confirmed_at);
  assert.equal(String(second.parent_reply_id),'101');
  assert.equal(second.answer,sent[1]);
  assert.match(second.answer,/4100 USD/);
  assert.equal(second.match_count,4);
  assert.equal(second.offers.length,3);
  assert.equal(second.offers[0].id,1357);
  assert.doesNotMatch(JSON.stringify(result),/secret|owner_id|provider_id|token/);

  ctx.message = {text:question,message_id:7};
  ctx.reply = async () => {throw Object.assign(Error('secret'),{response:{error_code:403}});};
  await assert.rejects(auto.group(ctx));
  const [failed]=await rows('?status=failed');
  assert.equal(failed.error_code,'403');
  assert.equal(failed.reply_id,null);
  ctx.chat.id = -100222;
  ctx.reply = async () => ({});
  await auto.group(ctx);
  assert.equal((await rows('?status=unknown')).length,1);

  const entry = {group:-100456, title:'Example',language:'ru',question:'Есть тур? +998 91 123 45 67',
    answer:'Уточните дату', kind:'clarification',matches:[]};
  for(let message=1;message<=22;message++) await log.record({...entry,message},'pending');
  const page = await (await get('?language=ru')).json();
  assert.equal(page.items.length,20);
  assert.doesNotMatch(page.items[0].question,/998/);
  assert.equal((await rows('?language=ru&before='+page.next)).length,2);
  await db.exec("UPDATE telegram_group_auto_replies SET created_at=now()-interval '30 days' WHERE language='ru'");
  assert.equal((await rows('?language=ru')).length,0);
  await log.purge();
  assert.equal((await db.query('SELECT count(*)::int n FROM telegram_group_auto_replies')).rows[0].n,4);
  assert.equal((await get('?reason=unrecognized')).status,400);
  assert.equal((await get('?status=skipped&reason=unrecognized','provider')).status,403);
  await log.skipped({...entry,message:101},'other_service');
  for(let message=102;message<=123;message++) await log.skipped({...entry,message},'unrecognized');
  const filter='?status=skipped&reason=unrecognized&language=ru';
  const review=await (await get(filter)).json();
  assert.equal(review.items.length,20);
  assert.ok(review.items.every(row=>row.skip_reason==='unrecognized' && !row.reply_id && !row.answer));
  assert.equal((await rows(filter+'&before='+review.next)).length,2);
  assert.equal((await rows('?status=skipped&reason=other_service')).length,1);
  assert.equal((await rows()).length,4);
});
