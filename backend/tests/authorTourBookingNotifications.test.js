const test=require('node:test'),assert=require('node:assert/strict');
test('author tour booking notification is journalled once and has Telegram confirmation',{skip:!process.env.BOOKING_FLOW_TEST},async()=>{
 const {PGlite}=require('@electric-sql/pglite'),db=new PGlite();await db.exec("CREATE TABLE providers(id int,name text,telegram_refused_chat_id text);INSERT INTO providers VALUES(42,'Test organizer','42');CREATE TABLE author_tour_sales_events(id serial primary key,booking_id text,event text,details jsonb);CREATE UNIQUE INDEX once_claim ON author_tour_sales_events(booking_id,event) WHERE event='telegram_claimed';");
 const pool={query:async(sql,args)=>{const r=await db.query(sql,args);return {...r,rowCount:r.rows.length||r.affectedRows||0};}};
 const {notifyAuthorTourBooking}=require('../utils/authorTourBookingNotifications');let sends=0;
 const args={pool,booking:{id:'isolated',owner_provider_id:42,buyer_client_id:7,pax:14,snapshot:{title:'India test'}},env:{TELEGRAM_CLIENT_BOT_TOKEN:'200:fake-only'},http:{post:async(url,body)=>{assert.ok(url.startsWith('https://api.telegram.org/bot200:fake-only/'));assert.equal(body.chat_id,'42');if(url.endsWith('/getChat'))return {data:{ok:true,result:{id:42}}};sends++;return {data:{ok:true,result:{message_id:123}}};}}};
 try{assert.equal((await notifyAuthorTourBooking(args)).status,'sent');assert.equal((await notifyAuthorTourBooking(args)).status,'already_recorded');assert.equal(sends,1);const row=(await db.query('SELECT details FROM author_tour_sales_events')).rows[0];assert.equal(row.details.message_id,123);assert.equal(row.details.status,'sent');
 const timeout={...args,booking:{...args.booking,id:'timeout'},http:{post:async(url)=>{if(url.endsWith('/getChat'))return {data:{ok:true,result:{id:42}}};throw {code:'ETIMEDOUT'};}}};assert.equal((await notifyAuthorTourBooking(timeout)).status,'unconfirmed');assert.equal((await notifyAuthorTourBooking(timeout)).status,'already_recorded');
 }finally{await db.close();}
});
