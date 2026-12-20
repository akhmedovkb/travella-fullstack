const test = require('node:test');
const assert = require('node:assert/strict');
const { retryDecision, retryHandler } = require('../utils/bookingTelegramRetry');

test('a retry must consume a current, definitively failed attempt', () => {
  const failed = {id:'14',status:'failed'};
  assert.equal(retryDecision([],14),409);
  assert.equal(retryDecision([failed],13),409);
  assert.equal(retryDecision([failed],14),200);
  for (const status of ['pending','accepted','unconfirmed','sent']) {
    assert.equal(retryDecision([failed,{id:13,status}],14),409);
  }
  assert.equal(retryDecision([{...failed,resend:true,created_at:new Date()}],14),429);
});

test('tour booking retry preserves the first attempt and locks out concurrent delivery', {skip:!process.env.BOOKING_FLOW_TEST}, async t => {
  const {PGlite}=require('@electric-sql/pglite');
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec(`
    CREATE TABLE author_tour_sales_bookings(id text, owner_provider_id int, agent_id int, buyer_client_id int, status text, hold_until timestamptz, snapshot jsonb);
    INSERT INTO author_tour_sales_bookings VALUES ('tour',42,null,7,'requested',NOW()+interval '1 hour','{}');
    CREATE TABLE author_tour_sales_events(id serial primary key,booking_id text,event text,details jsonb,created_at timestamptz default now());
    INSERT INTO author_tour_sales_events(booking_id,event,details) VALUES ('tour','telegram_claimed','{"status":"failed"}');
    CREATE TABLE providers(id int, telegram_chat_id text);
    INSERT INTO providers VALUES(42,'42');
  `);
  const pool={query:(...args)=>db.query(...args),connect:async()=>({query:(...args)=>db.query(...args),release(){}})};
  t.mock.method(require('../services/telegramOperationsService'),'isNotificationEnabled',async()=>true);
  const {notifyAuthorTourBooking}=require('../utils/authorTourBookingNotifications');
  let sends=0;
  const http={post:async(url,payload)=>{
    assert.equal(payload.chat_id,'42');
    if(url.endsWith('/getChat')) return {data:{ok:true,result:{id:42}}};
    sends++;
    return {data:{ok:true,result:{message_id:77,from:{id:200},chat:{id:42}}}};
  }};
  const invoke=async(role,id,attempt_id=1)=>{
    const req={params:{id:'tour'},user:{role,id},body:{attempt_id}};
    const res={code:200,status(n){this.code=n;return this;},json(){return this.code;}};
    return handler(req,res);
  };
  const handler=retryHandler({pool,tour:true,send:async({booking,retryId})=>{
    assert.equal(await invoke('provider',42),409);
    await notifyAuthorTourBooking({pool,booking,retryId,http,env:{TELEGRAM_BOT_TOKEN:'200:test'}});
    return [];
  }});
  assert.equal(await invoke('provider',7),404);
  assert.equal(await invoke('client',7),200);
  assert.equal(await invoke('provider',42,2),409);
  assert.equal(sends,1);
  const events=(await db.query('SELECT * FROM author_tour_sales_events ORDER BY id')).rows;
  assert.equal(events.length,2);
  assert.equal(events[0].details.status,'failed');
  assert.equal(events[1].event,'telegram_retry');
  assert.equal(events[1].details.status,'sent');
  assert.equal(events[1].details.message_id,77);
});
