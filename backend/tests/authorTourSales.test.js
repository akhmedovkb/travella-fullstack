const test=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('crypto');
const sales=require('../utils/authorTourSales');
test('departure validates explicit FX, capacity, supplier deadline and real calendar dates',()=>{
 const snap={currency:'USD',price:100,pax:14,valid_until:'2099-01-01'};
 const b={start_date:'2027-02-11',sales_until:'2027-02-01',capacity:14,uzs_rate:13000,terms:'Confirmed services, cancellation 100% within 14 days.',confirmed:true};
 assert.equal(sales.departureInput(b,snap,'2026-11-30').unit,1300000);
 for(const patch of [{uzs_rate:0},{capacity:15},{start_date:'2027-02-31'},{confirmed:false},{sales_until:'2099-02-01'}])assert.throws(()=>sales.departureInput({...b,...patch},snap,'2026-11-30'));
 assert.deepEqual(sales.paymentConfig({}),{payme:false});assert.throws(()=>sales.payUrl(1,100,'https://example.com',{}));
});
test('full HTTP tour sale: manual NET and margin, approved departure, inventory, roles, bank payment, Payme callbacks and refunds',{skip:process.env.AUTHOR_TOUR_TEST_DB!=='1'},async()=>{
 const {PGlite}=require('@electric-sql/pglite'),express=require('express');const db=new PGlite();
 await db.exec(`CREATE TABLE providers(id BIGINT PRIMARY KEY,name TEXT,type TEXT);INSERT INTO providers VALUES(1,'TRAVELLA','agent'),(2,'Buying agency','agent'),(3,'Other agency','agent');
 CREATE TABLE services(id BIGSERIAL PRIMARY KEY,provider_id BIGINT,title TEXT,description TEXT,price NUMERIC,category TEXT,images JSONB,availability JSONB,details JSONB,status TEXT,moderation_status TEXT,submitted_at TIMESTAMPTZ,updated_at TIMESTAMPTZ,deleted_at TIMESTAMPTZ);
 CREATE TABLE topup_orders(id BIGSERIAL PRIMARY KEY,client_id BIGINT NOT NULL,amount BIGINT,amount_tiyin BIGINT,provider TEXT,status TEXT,purpose TEXT,order_type TEXT,created_at TIMESTAMPTZ DEFAULT NOW());`);
 const pool={query:async(sql,args)=>{if(!args&&/CREATE TABLE|ALTER TABLE|CREATE INDEX/.test(sql)){await db.exec(sql);return {rows:[],rowCount:0};}const r=await db.query(sql,args);return {...r,rowCount:r.rows.length||r.affectedRows||0};}};pool.connect=async()=>({...pool,release(){}});
 const auth=(req,res,next)=>{if(!req.headers['x-test-user'])return res.sendStatus(401);req.user={id:Number(req.headers['x-test-user']),role:req.headers['x-test-role']||'provider'};next();};
 const env={PAYME_MERCHANT_ID:'test-merchant',PAYME_MERCHANT_LOGIN:'test',PAYME_MERCHANT_KEY:'test-key',SITE_URL:'https://example.com'};
 const app=express();app.use(express.json());app.use('/projects',require('../routes/authorTourProjectRoutes').createAuthorTourRouter({pool,authenticate:auth}));app.use('/sales',require('../routes/authorTourSalesRoutes').createAuthorTourSalesRouter({pool,authenticate:auth,env}));
 // Load the real Payme handlers with an isolated database; no merchant or external API is contacted.
 const dbPath=require.resolve('../db'),tgPath=require.resolve('../utils/telegram'),eventPath=require.resolve('../utils/paymeEvents'),unlockPath=require.resolve('../utils/contactUnlock');
 const saved=new Map();for(const [p,exports] of [[dbPath,pool],[tgPath,{}],[eventPath,{recordPaymeEvent:async()=>{}}],[unlockPath,{unlockContactSafe:async()=>{throw Error('Tour must not unlock contacts');}}]]){saved.set(p,require.cache[p]);require.cache[p]={id:p,filename:p,loaded:true,exports};}
 const payme=require('../controllers/paymeMerchantController');const oldEnv={};for(const [k,v]of Object.entries(env)){oldEnv[k]=process.env[k];process.env[k]=v;}
 app.post('/merchant',payme.handlePaymeMerchant);
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base=`http://127.0.0.1:${server.address().port}`;
 async function call(user,path,method='GET',body,status=200){const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(user?{'x-test-user':String(user)}:{})},body:body===undefined?undefined:JSON.stringify(body)}),t=await r.text();assert.equal(r.status,status,`${path}: ${t}`);try{return JSON.parse(t);}catch{return t;}}
 async function rpc(method,params,unauth=false){return (await fetch(base+'/merchant',{method:'POST',headers:{'Content-Type':'application/json',authorization:unauth?'Basic invalid':`Basic ${Buffer.from('test:test-key').toString('base64')}`},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})).json();}
 try{
  await call(null,'/sales/departures','GET',undefined,401);
  const p=await call(1,'/projects','POST',{title:'India Valentine',country:'India',currency:'USD',pax:14,days:[{city:'Delhi',daytime:'Humayun tomb',evening:'Bollywood dinner'}],images:['https://example.com/taj.jpg'],markup_type:'percent',markup_value:20},201);
  const source=(await db.query("INSERT INTO services(provider_id,title,category,details,status,moderation_status) VALUES(1,'Second India tour','author_tour',$1::jsonb,'draft','draft') RETURNING id",[JSON.stringify({hotel:'Keep this hotel',proofImages:['https://example.com/proof.jpg']})])).rows[0];
  await call(2,`/projects/for-service/${source.id}`,'POST',{...p},404);
  const linked=await call(1,`/projects/for-service/${source.id}`,'POST',{...p},201);
  assert.equal((await call(1,`/projects/for-service/${source.id}`,'POST',{...p},201)).id,linked.id,'Linking the form twice must not create duplicate projects');
  assert.equal((await call(1,`/projects/for-service/${source.id}`)).id,linked.id);
  const unbound=await call(1,'/projects','POST',{...p,title:'Unsaved form calculation'},201);
  const newSource=(await db.query("INSERT INTO services(provider_id,title,category,details,status,moderation_status) VALUES(1,'New draft','author_tour','{}','draft','draft') RETURNING id")).rows[0];
  assert.equal((await call(1,`/projects/for-service/${newSource.id}`,'POST',{project_id:unbound.id},201)).id,unbound.id,'Saving a new card must retain its existing calculation');
  await call(1,`/projects/for-service/${source.id}`,'POST',{project_id:unbound.id},400);
  await call(2,`/sales/projects/${linked.id}/workspace`,'GET',undefined,404);
  const q=await call(1,`/projects/${p.id}/manual-quote`,'POST',{revision:1,currency:'USD',supplier_name:'Delhi DMC',component_key:'land',title:'Land package',day_number:1,period:'day',net_price:1400,price_basis:'group',terms:'Supplier email: package and cancellation confirmed',valid_until:'2099-01-01',confirmed:true},201);
  await call(1,`/projects/${p.id}/requests/${q.id}/select`,'POST',{});const detail=await call(1,`/projects/${p.id}`);assert.equal(detail.calculation.gross,1680);
  const linkedQuote=await call(1,`/projects/${linked.id}/manual-quote`,'POST',{revision:1,currency:'USD',supplier_name:'DMC',component_key:'land',title:'Package',day_number:1,period:'day',net_price:1400,price_basis:'group',terms:'Confirmed quote with scope and cancellation conditions',valid_until:'2099-01-01',confirmed:true},201);
  await call(1,`/projects/${linked.id}/requests/${linkedQuote.id}/select`,'POST',{});
  const linkedCard=await call(1,`/projects/${linked.id}/marketplace-draft`,'POST',{card_details:{guideLanguage:'Russian'}});
  assert.equal(Number(linkedCard.service_id),Number(source.id),'Apply to the same service rather than create a duplicate');
  const preserved=(await db.query('SELECT details FROM services WHERE id=$1',[source.id])).rows[0].details;
  assert.equal(preserved.hotel,'Keep this hotel');assert.equal(preserved.guideLanguage,'Russian');assert.equal(preserved.proofImages.length,1);
  const card=await call(1,`/projects/${p.id}/marketplace-draft`,'POST',{});
  const depInput={revision:detail.revision,start_date:'2098-02-11',sales_until:'2098-02-01',capacity:14,uzs_rate:13000,terms:'Services subject to confirmation. Cancellation 100% within 14 days.',bank_details:'TEST BANK beneficiary/account for isolated tests',confirmed:true};
  await call(1,`/sales/projects/${p.id}/departures`,'POST',depInput,400);
  await db.query("UPDATE services SET status='published',moderation_status='approved' WHERE id=$1",[card.service_id]);
  const d=await call(1,`/sales/projects/${p.id}/departures`,'POST',depInput,201);assert.equal(Number(d.unit_uzs),1560000);assert.equal((await call(2,'/sales/departures'))[0].remaining,14);
  assert.equal((await call(2,'/sales/departures'))[0].snapshot.own_cost,undefined);
  const input={request_key:randomUUID(),pax:2,travelers:['Guest One','Guest Two'],contact:'agent@example.com',accept_terms:true};
  const b=await call(2,`/sales/departures/${d.id}/bookings`,'POST',input,201);assert.equal(Number(b.total_uzs),3120000);
  assert.equal((await call(1,`/sales/projects/${p.id}/workspace`)).bookings.length,1);
  assert.equal((await call(1,`/sales/projects/${linked.id}/workspace`)).bookings.length,0,'Embedded form must not show bookings for another tour');
  assert.equal((await call(2,`/sales/departures/${d.id}/bookings`,'POST',input,201)).id,b.id,'idempotent submission');
  assert.equal((await call(2,'/sales/departures'))[0].remaining,12);
  await call(3,`/sales/departures/${d.id}/bookings`,'POST',{...input,request_key:randomUUID(),pax:13,travelers:Array(13).fill('Other Guest')},409);
  assert.equal((await call(3,'/sales/bookings')).length,0);
  await call(2,`/sales/bookings/${b.id}/payment-order`,'POST',{},400);
  await call(2,`/sales/bookings/${b.id}/action`,'POST',{action:'confirm',reference:'fake'},409);
  await call(1,`/sales/bookings/${b.id}/action`,'POST',{action:'confirm',reference:'DMC CONF-123'});
  await call(2,`/sales/bookings/${b.id}/action`,'POST',{action:'bank-payment',reference:'BANK TEST TRANSFER'});
  await call(1,`/sales/bookings/${b.id}/action`,'POST',{action:'verify-bank',reference:'BANK STATEMENT',received:true,amount_uzs:1},400);
  await call(1,`/sales/bookings/${b.id}/action`,'POST',{action:'verify-bank',reference:'BANK STATEMENT',received:true,amount_uzs:3120000});
  assert.equal((await call(2,'/sales/bookings'))[0].status,'paid');
  await call(2,`/sales/bookings/${b.id}/action`,'POST',{action:'request-refund',reference:'Traveler cancellation'});
  await call(1,`/sales/bookings/${b.id}/action`,'POST',{action:'bank-refunded',reference:'REFUND TRANSFER',received:true});assert.equal((await call(2,'/sales/departures'))[0].remaining,14);
  const online=await call(2,`/sales/departures/${d.id}/bookings`,'POST',{...input,request_key:randomUUID()},201);
  await call(1,`/sales/bookings/${online.id}/action`,'POST',{action:'confirm',reference:'DMC CONF-456'});
  const order=await call(2,`/sales/bookings/${online.id}/payment-order`,'POST',{});assert.match(order.pay_url,/checkout.paycom.uz/);
  assert.equal((await call(2,`/sales/bookings/${online.id}/payment-order`,'POST',{})).order_id,order.order_id);
  const account={order_id:order.order_id},amount=312000000;
  assert.ok((await rpc('CheckPerformTransaction',{account,amount:1})).error);
  assert.equal((await rpc('CheckPerformTransaction',{account,amount})).result.allow,true);
  assert.ok((await rpc('CheckPerformTransaction',{account,amount},true)).error);
  assert.equal((await rpc('CreateTransaction',{id:'test-tour-transaction',time:Date.now(),account,amount})).result.state,1);
  assert.equal((await rpc('PerformTransaction',{id:'test-tour-transaction'})).result.state,2);
  assert.equal((await rpc('PerformTransaction',{id:'test-tour-transaction'})).result.state,2);
  assert.equal((await call(2,'/sales/bookings')).find(x=>x.id===online.id).status,'paid');
  assert.equal(Number((await db.query("SELECT COUNT(*) AS n FROM author_tour_sales_events WHERE booking_id=$1 AND event='payme_paid'",[online.id])).rows[0].n),1);
  assert.equal((await rpc('CancelTransaction',{id:'test-tour-transaction',reason:1})).result.state,-2);
  assert.equal((await rpc('CancelTransaction',{id:'test-tour-transaction',reason:1})).result.state,-2);
  assert.equal((await call(2,'/sales/bookings')).find(x=>x.id===online.id).status,'refunded');
  assert.equal((await call(2,'/sales/departures'))[0].remaining,14);
  // No topup/contact-balance tables are present: the real callbacks must not credit a wallet.
  const expired=await call(2,`/sales/departures/${d.id}/bookings`,'POST',{...input,request_key:randomUUID()},201);
  await call(1,`/sales/bookings/${expired.id}/action`,'POST',{action:'confirm',reference:'DMC CONF-789'});
  const expiredOrder=await call(2,`/sales/bookings/${expired.id}/payment-order`,'POST',{});
  await rpc('CreateTransaction',{id:'expired-tour',time:Date.now(),account:{order_id:expiredOrder.order_id},amount});
  await db.query("UPDATE author_tour_sales_bookings SET hold_until=NOW()-INTERVAL '1 minute' WHERE id=$1",[expired.id]);
  assert.ok((await rpc('PerformTransaction',{id:'expired-tour'})).error);assert.equal((await call(2,'/sales/bookings')).find(x=>x.id===expired.id).status,'expired');
  await call(1,`/sales/departures/${d.id}`,'PATCH',{active:false});assert.equal((await call(2,'/sales/departures')).length,0);
 }finally{await new Promise(r=>server.close(r));await db.close();for(const[k,v]of Object.entries(oldEnv)){if(v===undefined)delete process.env[k];else process.env[k]=v;}for(const[p,entry]of saved){if(entry)require.cache[p]=entry;else delete require.cache[p];}}
});
