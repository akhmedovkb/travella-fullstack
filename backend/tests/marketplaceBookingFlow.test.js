const test=require('node:test'),assert=require('node:assert/strict');
test('Marketplace B2B and B2C: search, card, booking, supplier inbox, sender list and Telegram',{skip:!process.env.BOOKING_FLOW_TEST},async()=>{
 const {PGlite}=require('@electric-sql/pglite'),express=require('express');const db=new PGlite();
 await db.exec(`CREATE TABLE providers(id INT PRIMARY KEY,name TEXT,type TEXT,email TEXT,phone TEXT,social TEXT,address TEXT,location TEXT[],languages JSONB,photo TEXT,telegram_web_chat_id TEXT,telegram_chat_id TEXT,telegram_refused_chat_id TEXT);
 CREATE TABLE clients(id INT PRIMARY KEY,name TEXT,email TEXT,phone TEXT,telegram TEXT,location TEXT,avatar_url TEXT,telegram_chat_id TEXT);
 CREATE TABLE services(id INT PRIMARY KEY,provider_id INT,title TEXT,description TEXT,category TEXT,price NUMERIC,currency TEXT,images JSONB,availability JSONB,details JSONB,status TEXT,moderation_status TEXT,expiration_at TIMESTAMPTZ,deleted_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT now());
 CREATE TABLE provider_support_donations(provider_id INT,service_id INT,status TEXT);
 CREATE TABLE bookings(id SERIAL PRIMARY KEY,provider_id INT,service_id INT,client_id INT,date DATE,status TEXT,client_message TEXT,attachments JSONB,currency TEXT,requester_provider_id INT,requester_name TEXT,requester_phone TEXT,requester_email TEXT,requester_telegram TEXT,provider_price NUMERIC,provider_note TEXT,hold_until TIMESTAMPTZ,source TEXT,group_id UUID,code TEXT,rejected_by TEXT,cancelled_by TEXT,refund_status TEXT,refund_requested_at TIMESTAMPTZ,refund_reason TEXT,created_at TIMESTAMPTZ DEFAULT now(),updated_at TIMESTAMPTZ DEFAULT now());
 CREATE TABLE topup_orders(id BIGSERIAL PRIMARY KEY,client_id BIGINT NOT NULL,status TEXT);
 CREATE TABLE booking_dates(booking_id INT,date DATE);
 INSERT INTO providers(id,name,type,email,telegram_refused_chat_id) VALUES(7,'Test buying agency','agent','agent@example.invalid',NULL),(42,'Test supplier','agent','supplier@example.invalid','42'),(99,'Unrelated supplier','agent','other@example.invalid',NULL);
 INSERT INTO clients(id,name,email) VALUES(7,'Test traveller','guest@example.invalid');
 INSERT INTO services(id,provider_id,title,description,category,price,currency,details,status,moderation_status) VALUES(100,42,'Isolated Marketplace booking','Test Delhi service','refused_tour',500,'USD','{"startDate":"2090-02-11","endDate":"2090-02-15","adt":14}','published','approved');`);
 await db.exec('CREATE TABLE telegram_bot_events(id serial primary key, actor_role text, actor_id bigint, event_type text, metadata jsonb, created_at timestamptz default now())');
 const pool={query:async(sql,args)=>{if(!args&&/CREATE TABLE|ALTER TABLE|CREATE INDEX/.test(sql)){await db.exec(sql);return {rows:[],rowCount:0};}const r=await db.query(sql,args);return {...r,rowCount:r.rows.length||r.affectedRows||0};}};pool.connect=async()=>({...pool,release(){}});
 const saved=new Map(),cache=(name,exports)=>{const p=require.resolve(name);saved.set(p,require.cache[p]);require.cache[p]={id:p,filename:p,loaded:true,exports};};
 cache('../db',pool);const sent=[];cache('axios',{post:async(url,payload)=>{if(url.endsWith('getChat'))return {data:{ok:true,result:{id:Number(payload.chat_id)}}};sent.push({url,payload});return {data:{ok:true,result:{message_id:sent.length,chat:{id:payload.chat_id},from:{id:Number(url.split('/bot')[1].split(':')[0]),username:'test_bot'}}}};}});cache('../services/telegramOperationsService',{isNotificationEnabled:async()=>true,logEvent:({role,actorId,type,metadata})=>pool.query('INSERT INTO telegram_bot_events(actor_role,actor_id,event_type,metadata) values($1,$2,$3,$4)',[role,actorId,type,JSON.stringify(metadata)])});
 const oldMain=process.env.TELEGRAM_BOT_TOKEN,oldClient=process.env.TELEGRAM_CLIENT_BOT_TOKEN;process.env.TELEGRAM_BOT_TOKEN='100:test-main';process.env.TELEGRAM_CLIENT_BOT_TOKEN='200:test-client';
 const tgPath=require.resolve('../utils/telegram');saved.set(tgPath,require.cache[tgPath]);delete require.cache[tgPath];const tg=require('../utils/telegram');const notifications=[];const notify=tg.notifyNewRequest;tg.notifyNewRequest=args=>{const promise=notify(args);notifications.push(promise);return promise;};
 const booking=require('../controllers/bookingController'),market=require('../controllers/marketplaceController');
 const app=express();app.use(express.json());app.use((req,res,next)=>{const actor=req.headers['x-actor'];req.user=/^supplier-/.test(actor)?{id:Number(actor.slice(9)),role:'provider'}:actor==='supplier'?{id:42,role:'provider'}:actor==='other'?{id:99,role:'provider'}:actor==='guest'?{id:7,role:'client'}:{id:7,role:'provider'};next();});
 app.get('/telegram/status',(req,res)=>{req.user.is_admin=req.user.id===99;return booking.bookingTelegramStatus(req,res);});
 app.post('/telegram/test-inbox',booking.toggleTestBookingInbox);
 app.post('/book/:id/telegram/retry-expiry',booking.retryBookingExpiry);
 app.post('/book/:id/telegram/retry',booking.retryBookingTelegram);
 app.post('/search',market.search);app.get('/card/:id',market.getById);app.post('/book',booking.createBooking);app.get('/inbox',booking.getProviderBookings);app.get('/outbox',booking.getProviderOutgoingBookings);app.get('/my',booking.getMyBookings);
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const call=async(actor,route,body)=>{const r=await fetch(`http://127.0.0.1:${server.address().port}${route}`,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','x-actor':actor},body:body?JSON.stringify(body):undefined});return {status:r.status,data:await r.json()};};
 try{
 const search=await call('guest','/search',{q:'Isolated Marketplace booking',start_date:'2090-02-11',end_date:'2090-02-15',guests:14});assert.equal(search.status,200);assert.equal(search.data.items.length,1);
 const unrelated=await call('guest','/search',{q:'Isolated Marketplace missing-destination'});assert.equal(unrelated.status,200);assert.equal(unrelated.data.items.length,0,'a common word must not return unrelated services');
 const outside=await call('guest','/search',{q:'Isolated Marketplace booking',start_date:'2090-03-01',end_date:'2090-03-15'});assert.equal(outside.data.items.length,0,'dates must filter matching titles');
 await db.exec(`INSERT INTO services(id,provider_id,title,category,details,status,moderation_status) VALUES(101,42,'ОТКАЗНОЙ ТУР НА ФУКУОК','refused_tour','{"startDate":"2091-12-19T00:00","endDate":"2091-12-26T00:00"}','published','approved'),(102,42,'ОТКАЗНОЙ ТУР НА ФУКУОК','refused_tour','{"startDate":"2092-01-07T00:00","endDate":"2092-01-13T00:00"}','published','approved'),(103,42,'ОТКАЗНОЙ ТУР НА ФУКУОК','refused_tour','{"startDate":"2091-12-12","endDate":"2091-12-22"}','published','approved');`);
 const december=await call('guest','/search',{q:'ОТКАЗНОЙ ТУР НА ФУКУОК',start_date:'2091-12-13',end_date:'2091-12-31'});assert.equal(december.status,200);assert.deepEqual(december.data.items.map(x=>x.id),[101]);
 const returned=await call('guest','/search',{q:'ОТКАЗНОЙ ТУР НА ФУКУОК',start_date:'2091-12-13',end_date:'2091-12-31',return_to:'2091-12-25'});assert.deepEqual(returned.data.items.map(x=>x.id),[]);
 const returnOnly=await call('guest','/search',{q:'ОТКАЗНОЙ ТУР НА ФУКУОК',return_from:'2092-01-01',return_to:'2092-01-15'});assert.deepEqual(returnOnly.data.items.map(x=>x.id),[102]);
 assert.equal((await call('guest','/search',{return_from:'2092-01-15',return_to:'2092-01-01'})).status,400);
 const card=await call('guest','/card/100');assert.equal(card.status,200);
 const body={service_id:100,provider_id:42,source:'marketplace',dates:['2090-02-11'],message:'Isolated B2B/B2C test',details:{pax_adult:12,pax_child:1,pax_infant:1}};
 for(const invalid of [{...body,dates:['2090-02-31']},{...body,dates:['2090-03-11']},{...body,details:{pax_adult:15}},{...body,details:{pax_adult:-1}}])assert.equal((await call('guest','/book',invalid)).status,400);
 assert.equal((await call('supplier','/book',body)).status,400);
 const b2b=await call('agent','/book',body),b2c=await call('guest','/book',body);assert.equal(b2b.status,201,JSON.stringify(b2b.data));assert.equal(b2c.status,201,JSON.stringify(b2c.data));assert.equal(Number(b2b.data.price),500);assert.equal(b2c.data.currency,'USD');
 for(let i=0;i<2;i++){const inbox=await call('supplier','/inbox');assert.equal(inbox.status,200);assert.equal(inbox.data.length,2);assert.equal(inbox.data[0].details.pax_infant,1);assert.equal(inbox.data[0].details.pax_child,1);assert.equal(inbox.data[0].details.pax_adult,12);assert.equal(new Set(inbox.data.map(r=>r.id)).size,2);assert.equal(inbox.data.find(r=>r.id===b2b.data.id).requester_provider_id,7);assert.equal(inbox.data.find(r=>r.id===b2c.data.id).client_id,7);assert.equal((await call('agent','/outbox')).data.length,1);assert.equal((await call('guest','/my')).data.length,1);assert.equal((await call('other','/inbox')).data.length,0);}
 await Promise.all(notifications);assert.equal(sent.length,2,'each booking must notify supplier');assert.ok(sent.every(r=>String(r.payload.chat_id)==='42'));assert.ok(sent.every(r=>r.url.includes('200:test-client')),'must use linked client bot');assert.ok(sent.every(r=>r.payload.text.includes('Isolated Marketplace booking')));assert.ok(sent.every(r=>r.payload.text.includes('младенцев 1')));assert.ok(sent.some(r=>r.payload.text.includes('Test buying agency')));assert.ok(sent.some(r=>r.payload.text.includes('Test traveller')));

 const {bookingDates}=await import('../../frontend/src/utils/marketplaceBookingDates.mjs');
 await db.exec(`CREATE TABLE provider_blocked_dates(provider_id int,date date);
 INSERT INTO providers(id,name,type,email,telegram_refused_chat_id) VALUES(43,'Test guide','guide','guide@example.invalid','43'),(44,'Test transport','transport','transport@example.invalid','44'),(45,'Test hotel','hotel','hotel@example.invalid','45');
 UPDATE providers SET telegram_chat_id=id::text WHERE id IN (43,44);
 INSERT INTO services(id,provider_id,title,category,price,currency,details,status,moderation_status) VALUES
 (201,45,'Date flow hotel','refused_hotel',300,'USD','{"hotel_check_in":"2090-02-10T00:00","hotel_check_out":"2090-02-16T00:00"}','published','approved'),
 (202,43,'Date flow guide','city_tour_guide',70,'USD','{"startDate":"2090-02-10T00:00","endDate":"2090-02-16T00:00"}','published','approved'),
 (203,44,'Date flow transport','city_tour_transport',90,'USD','{"startDate":"2090-02-10T00:00","endDate":"2090-02-16T00:00"}','published','approved');`);
 for(const [id,provider,category,hotel]of [[201,45,'refused_hotel',true],[202,43,'guide',false],[203,44,'transport',false]]){
  const start='2090-02-11',end='2090-02-14',days=bookingDates(start,end,hotel,true);
  assert.deepEqual(days,hotel?['2090-02-11','2090-02-12','2090-02-13']:['2090-02-11','2090-02-12','2090-02-13','2090-02-14']);
  const found=await call('guest','/search',{category,...(hotel?{stay_from:start,stay_to:end}:{service_from:start,service_to:end})});assert.equal(found.status,200);assert.ok(found.data.items.some(x=>x.id===id));
  assert.equal((await call('guest','/card/'+id)).status,200);
  const details={pax_adult:2,type:hotel?'hotel':category,...(hotel?{check_in:start,check_out:end}:{service_start:start,service_end:end})};
  for(const actor of ['agent','guest']){
   const result=await call(actor,'/book',{service_id:id,provider_id:provider,source:'marketplace',dates:days,details});assert.equal(result.status,201,JSON.stringify(result.data));assert.deepEqual(result.data.dates,days);
   for(let reload=0;reload<2;reload++){
    const inbox=await call('supplier-'+provider,'/inbox'),row=inbox.data.find(x=>x.id===result.data.id);assert.ok(row,'supplier sees request');assert.deepEqual(row.dates.map(x=>String(x).slice(0,10)),days);assert.equal(row.details[hotel?'check_out':'service_end'],end);assert.equal(row.details[hotel?'check_in':'service_start'],start);
    const mine=await call(actor,actor==='guest'?'/my':'/outbox');assert.ok(mine.data.some(x=>x.id===result.data.id));
   }
  }
  const invalidDays=bookingDates('2090-03-11','2090-03-14',hotel,true);assert.equal((await call('guest','/book',{service_id:id,provider_id:provider,source:'marketplace',dates:invalidDays,details:{...details,check_in:'2090-03-11',check_out:'2090-03-14'}})).status,400,'timestamp offer bounds cannot be bypassed');
 }
 const invalidStay=await call('guest','/book',{service_id:201,provider_id:45,source:'marketplace',dates:['2090-02-11'],details:{pax_adult:2,type:'hotel',check_in:'2090-02-11',check_out:'2090-02-17'}});assert.equal(invalidStay.status,400);
 await Promise.all(notifications);assert.equal(sent.length,8);for(const r of sent)assert.ok(r.url.includes([42,45].includes(Number(r.payload.chat_id))?'200:test-client':'100:test-main'));assert.equal(sent.filter(x=>x.payload.text.includes('Выезд:')).length,2);
 const {bookingKind}=await import('../../frontend/src/utils/marketplaceBookingDates.mjs');
 for(const category of ['airport_to_hotel_transfer','hotel_to_airport_transfer','station_to_hotel_transfer','hotel_to_station_transfer','hotel_transfer','author_21ec87e1d91c']){
   for(const provider of ['agent','hotel','transport']) assert.equal(bookingKind(category,provider),'transfer');
 }
 assert.equal(bookingKind('hotel_room','agent'),'hotel');
 assert.equal(bookingKind('refused_hotel','agent'),'hotel');
 assert.equal(bookingKind('city_tour_transport','transport'),'service');
 await db.exec(`INSERT INTO providers(id,name,type,email,telegram_chat_id) VALUES(46,'Transfer agency','agent','rides@example.invalid','46');
 INSERT INTO services(id,provider_id,title,category,price,currency,details,status,moderation_status) VALUES
 (204,46,'Трансфер Баку - Нафталан','airport_to_hotel_transfer',70,'USD','{"maxPax":"4","location":"Баку","city":"Нафталан"}','published','approved');`);
 const date='2090-12-27';
 const receiptLogs=[];
 const originalInfo=console.info;
 console.info=(...args)=>receiptLogs.push(args.join(' '));
 try {
 const ride={service_id:204,provider_id:46,source:'marketplace',dates:[date],details:{pax_adult:2,type:'transport',service_start:date,service_end:date}};
 for(const actor of ['agent','guest']){
   const found=await call(actor,'/search',{category:'transport',service_from:date,service_to:date,guests:2});
   assert.ok(found.data.items.some(x=>x.id===204),'transfer searchable as transport');
   assert.equal((await call(actor,'/card/204')).status,200);
   const result=await call(actor,'/book',ride);
   assert.equal(result.status,201,JSON.stringify(result.data));
   assert.equal(Number(result.data.price),70);
   assert.equal(result.data.currency,'USD');
   await Promise.all(notifications);
   for(let reload=0;reload<2;reload++){
     const inbox=await call('supplier-46','/inbox');
     const rows=inbox.data.filter(x=>x.id===result.data.id);
     assert.equal(rows.length,1);
     const [row]=rows;
     assert.deepEqual(row.dates.map(x=>String(x).slice(0,10)),[date]);
     assert.equal(row.details.type,'transport');
     assert.equal(row.details.service_start,date);
     assert.equal(row.details.service_end,date);
     assert.equal(row.details.pax_adult,2);
     assert.equal(row.details.published_units,1);
     assert.equal(row.details.check_out,undefined);
     const mine=await call(actor,actor==='guest'?'/my':'/outbox');
     assert.equal(mine.data.filter(x=>x.id===result.data.id).length,1);
     assert.equal(row.telegram_journal.length,1);
     assert.equal(row.telegram_journal[0].message_id,sent.length);
     assert.equal(row.telegram_journal[0].status,'accepted');
     assert.deepEqual(mine.data.find(x=>x.id===result.data.id).telegram_journal,row.telegram_journal);
   }
 }
 assert.equal((await call('guest','/book',{...ride,details:{...ride.details,pax_adult:5}})).status,400);
 assert.equal((await call('agent','/book',{...ride,dates:[date,'2090-12-28']})).status,400);
 await Promise.all(notifications);
 const notices=sent.filter(r=>String(r.payload.chat_id)==='46');
 assert.equal(notices.length,2);
 assert.equal(receiptLogs.filter(line=>line.startsWith('[booking-notification]')).length,2);
 for(const [index, notice] of notices.entries()){
   const bookingId=notice.payload.text.match(/заявка №(\d+)/)?.[1];
   assert.ok(receiptLogs.includes(`[booking-notification] booking=${bookingId} bot=main status=accepted message_id=${9+index}`));
 }
 assert.ok(notices.every(r=>r.url.includes('100:test-main')&&!r.payload.text.includes('Выезд:')));
 // An unlinked supplier connects the bot after a first, skipped notification.
 const retry=(who,id,attempt_id)=>call(who,'/book/'+id+'/telegram/retry',{attempt_id});
 const before=sent.length;
 await db.exec('UPDATE providers SET telegram_chat_id=NULL WHERE id=46');
 const failed=await call('agent','/book',ride);
 await Promise.all(notifications);
 const id=failed.data.id;
 const latest=async who=>(await call(who,who==='agent'?'/outbox':'/inbox')).data.find(b=>b.id===id).telegram_journal;
 const [initial]=await latest('agent');
 assert.equal(initial.status,'skipped');
 assert.equal((await retry('other',id,initial.id)).status,404);
 assert.equal((await retry('guest',id,initial.id)).status,404,'same numeric ID in another role');
 assert.equal((await retry('agent',id,'invalid')).status,409);
 assert.equal(sent.length,before);
 await db.exec("UPDATE providers SET telegram_chat_id='46' WHERE id=46");
 const snapshot=async()=> (await db.query('SELECT * FROM bookings ORDER BY id')).rows;
 const original=await snapshot();
 const ok=await retry('supplier-46',id,initial.id);
 assert.equal(ok.status,200,JSON.stringify(ok.data));
 assert.equal(ok.data.entries.length,2);
 const [receipt]=ok.data.entries;
 assert.equal(receipt.status,'accepted');
 assert.equal(receipt.resend,true);
 assert.equal(receipt.message_id,before+1);
 assert.equal((await retry('agent',id,initial.id)).status,409);
 assert.equal((await retry('agent',id,receipt.id)).status,409);
 assert.equal(sent.length,before+1);
 assert.deepEqual(await snapshot(),original);
 assert.deepEqual(await latest('agent'),ok.data.entries);
 assert.deepEqual(await latest('supplier-46'),ok.data.entries);
 const state=async actor=>(await call(actor,'/telegram/status')).data;
 assert.deepEqual(await state('supplier-46'),{state:'linked'});
 await db.exec("UPDATE providers SET telegram_chat_id=NULL,telegram_web_chat_id=NULL WHERE id=7");
 assert.deepEqual(await state('agent'),{state:'unlinked'});
 await tg.notifyBookingAcceptedAwaitingPayment({booking:{id}});
 const confirmed=await latest('agent');
 assert.deepEqual(confirmed,await latest('supplier-46'));
 assert.equal(confirmed.length,4);
 assert.equal(confirmed.find(e=>e.action==='confirmed' && e.target==='requester').reason,'not_linked');
 assert.equal(confirmed.find(e=>e.action==='confirmed' && e.target==='provider').message_id,before+2);
 assert.deepEqual(confirmed.slice(2),ok.data.entries);
 await db.exec("UPDATE providers SET telegram_chat_id='7' WHERE id=7");
 assert.deepEqual(await state('agent'),{state:'linked'});
 await tg.notifyRejected({booking:{id},reason:'test'});
 await tg.notifyCancelled({booking:{id},by:'provider'});
 await tg.notifyCancelledByRequester({booking:{id}});
 await tg.notifyBookingAutoCancelled({id});
 const lifecycle=await latest('agent');
 assert.deepEqual(lifecycle,await latest('supplier-46'));
 for(const [action,target] of [['rejected','requester'],['cancelled_provider','requester'],['cancelled_requester','provider'],['expired','requester'],['expired','provider']]){
   const item=lifecycle.find(e=>e.action===action && e.target===target);
   assert.equal(item?.status,'accepted',action+' '+target);
   assert.ok(item.message_id);
 }
 assert.deepEqual(await snapshot(),original);
 const count=sent.length;
 await tg.notifyBookingAcceptedAwaitingPayment({booking:{id},inBot:true});
 assert.equal((await latest('agent'))[0].target,'requester');
 await tg.notifyBookingAcceptedAwaitingPayment({booking:{id},by:'requester',inBot:true});
 assert.equal((await latest('agent'))[0].target,'provider');
 assert.equal(sent.length,count+2,'one notification per bot decision');
 const traveller=await call('guest','/book',ride);
 await Promise.all(notifications);
 await db.exec("UPDATE clients SET telegram_chat_id='77' WHERE id=7");
 assert.deepEqual(await state('guest'),{state:'linked'});
 await tg.notifyRejected({booking:traveller.data});
 const readTrip=async(actor,path)=>(await call(actor,path)).data.find(b=>b.id===traveller.data.id).telegram_journal;
 const personal=await readTrip('guest','/my');
 assert.equal(personal[0].target,'requester');
 assert.equal(personal[0].action,'rejected');
 assert.equal(personal[0].status,'accepted');
 assert.deepEqual(personal,await readTrip('supplier-46','/inbox'));
 await db.exec(require('fs').readFileSync(require.resolve('../migrations/20261220_test_booking_telegram.sql'),'utf8'));
 await db.exec(`ALTER TABLE providers ADD COLUMN is_admin boolean DEFAULT false;
   CREATE TABLE tour_test_members(kind text,account_id bigint,email text,supplier_type text);
   INSERT INTO tour_test_members SELECT 'provider',id,email,type FROM providers WHERE id=7;
   UPDATE providers SET telegram_chat_id=NULL WHERE id=7;
   UPDATE providers SET is_admin=true, telegram_chat_id='999' WHERE id=99;
   INSERT INTO tour_test_booking_telegram(owner_provider_id,bound_chat) VALUES(99,'999');`);
 const testBooking=(await call('agent','/book',ride)).data;
 await Promise.all(notifications);
 const tid=testBooking.id;
 await db.query("UPDATE bookings SET status='cancelled_unpaid' WHERE id=$1",[tid]);
 await tg.notifyBookingAutoCancelled({id:tid});
 const out=()=> (call('agent','/outbox').then(res=>res.data.find(row=>row.id===tid)));
 const attempt=(await out()).telegram_journal.find(e=>e.target==='requester');
 assert.equal(attempt.reason,'not_linked');
 const expire=(who,attempt_id=attempt.id)=>call(who,'/book/'+tid+'/telegram/retry-expiry',{attempt_id});
 assert.equal((await expire('agent')).status,409);
 const toggle=(actor,enabled)=>call(actor,'/telegram/test-inbox',{enabled});
 assert.equal((await toggle('agent',true)).status,403);
 assert.equal((await toggle('guest',true)).status,403);
 assert.equal((await toggle('other','yes')).status,400);
 assert.equal((await toggle('other',true)).status,200);
 assert.deepEqual(await state('other'),{state:'linked',testInbox:true});
 assert.equal((await state('agent')).state,'forwarded');
 assert.equal((await state('guest')).state,'linked');
 assert.equal((await out()).test_expiry_retry,true);
 assert.equal((await expire('guest')).status,404);
 assert.equal((await expire('supplier-46')).status,404);
 assert.equal((await expire('agent','wrong')).status,409);
 const sentBefore=sent.length,unchanged=await snapshot();
 const repeated=await expire('agent');
 assert.equal(repeated.status,200);
 const [copy]=repeated.data.entries;
 assert.equal(copy.via_test,true);
 assert.equal(copy.status,'accepted');
 assert.equal(copy.target,'requester');
 assert.equal((await expire('agent')).status,409);
 assert.equal((await expire('agent',copy.id)).status,409);
 assert.equal(sent.length,sentBefore+1);
 assert.equal(sent.at(-1).payload.chat_id,'999');
 assert.match(sent.at(-1).payload.text,/отменена автоматически/);
 assert.doesNotMatch(sent.at(-1).payload.text,/https|example|Оплатить/);
 assert.deepEqual(await snapshot(),unchanged);
 const supplierCopy=(await call('supplier-46','/inbox')).data.find(row=>row.id===tid);
 assert.deepEqual((await out()).telegram_journal,supplierCopy.telegram_journal);
 assert.equal(supplierCopy.test_expiry_retry,undefined);
 assert.equal(supplierCopy.telegram_journal.find(e=>e.action==='expired' && e.target==='provider').via_test,undefined);
 await tg.notifyRejected({booking:{id:tid}});
 assert.equal(sent.at(-1).payload.chat_id,'999');
 await db.exec("UPDATE providers SET telegram_chat_id='988' WHERE id=99");
 assert.equal((await state('agent')).state,'unlinked');
 await db.exec("UPDATE providers SET telegram_chat_id='999' WHERE id=99;UPDATE providers SET email='changed' WHERE id=7");
 assert.equal((await state('agent')).state,'unlinked');
 await db.exec("UPDATE providers SET email='agent@example.invalid' WHERE id=7;INSERT INTO tour_test_members SELECT 'client',id,email,NULL FROM clients WHERE id=7");
 assert.equal((await state('guest')).state,'forwarded');
 assert.equal((await toggle('other',false)).status,200);
 assert.equal((await state('guest')).state,'linked');
 assert.equal((await state('agent')).state,'unlinked');
 }finally{console.info=originalInfo;}
 }finally{await new Promise(r=>server.close(r));await db.close();for(const [p,v]of saved){if(v)require.cache[p]=v;else delete require.cache[p];}if(oldMain===undefined)delete process.env.TELEGRAM_BOT_TOKEN;else process.env.TELEGRAM_BOT_TOKEN=oldMain;if(oldClient===undefined)delete process.env.TELEGRAM_CLIENT_BOT_TOKEN;else process.env.TELEGRAM_CLIENT_BOT_TOKEN=oldClient;}
});
