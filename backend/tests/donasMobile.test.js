const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const V=require('../utils/donasMobileValidation');
test('mobile validation: strict money, schedules in Tashkent and safe publication',()=>{
 for(const n of ['1e5',-1,1.2,Infinity,null])assert.throws(()=>V.integer(n,'Цена'));
 assert.equal(V.phone('90 123 45 67'),'+998901234567');assert.throws(()=>V.phone('123'));
 const s={accepting_orders:true,pickup_address:'Test',pickup_phone:'+998901234567',hours:Array.from({length:7},()=>({enabled:true,open:'10:00',close:'22:00'}))};
 assert.equal(V.openNow(s,new Date('2026-11-28T05:00:00Z')),true);assert.equal(V.openNow(s,new Date('2026-11-28T17:00:00Z')),false);
 assert.equal(V.openNow({...s,accepting_orders:false},new Date('2026-11-28T10:00:00Z')),false);
 assert.throws(()=>V.settings({...s,city:'T',prep_minutes:20,pickup_address:''}));
});
test('mobile SQL and API: isolation, checkout, roles, immutable snapshots and state machine',{skip:!process.env.DONAS_TEST_PGLITE},async t=>{
 const engine=new(require('@electric-sql/pglite').PGlite)();let queue=Promise.resolve(),server;
 const pool={async connect(){const previous=queue;let release;queue=new Promise(r=>release=r);await previous;return{query:(s,p)=>engine.query(s,p),release};},async query(s,p){const c=await this.connect();try{return await c.query(s,p);}finally{c.release();}}};
 try{
 await engine.exec(`CREATE TABLE providers(id integer PRIMARY KEY,name text,email text,is_admin boolean,account_status text);
 INSERT INTO providers VALUES(1,'Owner','owner@test.local',true,'active'),(2,'Cook','cook@test.local',false,'active'),(3,'Manager','manager@test.local',false,'active'),(4,'Stranger','x@test.local',false,'active');
 CREATE TABLE donas_sales(id integer,amount integer);INSERT INTO donas_sales VALUES(1,12345);
 CREATE TABLE donas_inventory_ledger(id integer,qty integer);INSERT INTO donas_inventory_ledger VALUES(1,70);
 CREATE TABLE donas_finance_months(id integer,profit integer);INSERT INTO donas_finance_months VALUES(1,999);
 CREATE TABLE donas_menu_items(id integer,price integer);INSERT INTO donas_menu_items VALUES(1,50000);`);
 const existing=['providers','donas_sales','donas_inventory_ledger','donas_finance_months','donas_menu_items'],before={};for(const table of existing)before[table]=(await pool.query(`SELECT * FROM ${table}`)).rows;
 const migration=fs.readFileSync(path.join(__dirname,'../migrations/20261128_donas_mobile.sql'),'utf8');await engine.exec(migration);await engine.exec(migration);
 // Database-enforced boundary: the module gets no write permissions to operational tables.
 await engine.exec(`CREATE ROLE tikka_test;GRANT USAGE ON SCHEMA public TO tikka_test;GRANT SELECT ON ALL TABLES IN SCHEMA public TO tikka_test;${['settings','products','guests','orders','order_items','order_events','staff','staff_events','rate_limits'].map(n=>`GRANT INSERT,UPDATE,DELETE ON donas_mobile_${n} TO tikka_test;`).join('')}GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO tikka_test;`);
 const limited={async connect(){const c=await pool.connect();await c.query('SET ROLE tikka_test');return{query:(s,p)=>c.query(s,p),release:()=>{c.query('RESET ROLE').finally(c.release);}};},async query(s,p){const c=await this.connect();try{return await c.query(s,p);}finally{c.release();}}};
 let clock=new Date('2026-11-28T10:00:00Z');const store=require('../utils/donasMobileStore').createStore(limited,{now:()=>clock});
 let product,setting,guest,order;const owner={id:'1',role:'owner'},cook={id:'2',role:'kitchen'};
 const input=()=>({request_id:crypto.randomUUID(),customer_name:'Test guest',customer_phone:'+998901234567',kitchen_note:'Test only',items:[{product_id:String(product.id),product_revision:product.revision,quantity:2,selected:{flavor:['original'],sauce:['mint']}}],total:1});
 await t.test('preopening defaults, idempotent draft seed and private catalog',async()=>{
 assert.equal((await store.catalog()).business.can_order,false);await store.seedDrafts();await store.seedDrafts();const products=await store.products();assert.equal(products.length,6);assert.ok(products.every(p=>!p.is_published));assert.deepEqual((await store.catalog()).products,[]);product=products[0];guest=await store.createGuest();
 await assert.rejects(store.createOrder(guest.token,input()),{code:'ordering_closed'});assert.equal((await pool.query('SELECT count(*)::int n FROM donas_mobile_orders')).rows[0].n,0);
 });
 await t.test('staff scope, exact lookup and revocation never change global roles',async()=>{
 assert.equal((await store.staffAccess('1')).role,'owner');await assert.rejects(store.staffAccess('4'),{status:403});assert.equal((await store.findStaff('COOK@test.local')).id,2);
 await store.assignStaff('1',{provider_id:'2',role:'kitchen',enabled:true});await store.assignStaff('1',{provider_id:'3',role:'manager',enabled:true});assert.equal((await store.staffAccess('2')).role,'kitchen');await store.assignStaff('1',{provider_id:'2',role:'kitchen',enabled:false});await assert.rejects(store.staffAccess('2'),{status:403});await store.assignStaff('1',{provider_id:'2',role:'kitchen',enabled:true});
 });
 await t.test('publish and checkout use server prices; stale catalog and missing choices fail',async()=>{
 product=await store.updateProduct(product.id,{...product,is_published:true,expected_revision:product.revision});assert.equal((await store.catalog()).products.length,1);assert.equal((await store.catalog()).products[0].internal_note,undefined);
 await assert.rejects(store.updateProduct(product.id,{...product,expected_revision:1}),{code:'stale_revision'});
 setting=await store.getSettings();setting=await store.updateSettings({...setting,expected_revision:setting.revision,accepting_orders:true,pickup_address:'TEST address',pickup_phone:'+998901234567',hours:Array.from({length:7},()=>({enabled:true,open:'10:00',close:'22:00'}))});
 await assert.rejects(store.createOrder(guest.token,{...input(),items:[{...input().items[0],product_revision:1}]}),{code:'menu_changed'});
 await assert.rejects(store.createOrder(guest.token,{...input(),items:[{...input().items[0],selected:{}}]}),{status:400});
 const body=input(),results=await Promise.all([store.createOrder(guest.token,body),store.createOrder(guest.token,body)]);order=results[0];assert.equal(results[1].id,order.id);assert.equal(order.total,product.base_price*2);assert.equal(order.items[0].unit_price,product.base_price);
 await assert.rejects(store.createOrder(guest.token,{...body,customer_name:'Different'}),{code:'request_reused'});
 setting=await store.updateSettings({...setting,expected_revision:setting.revision,accepting_orders:false});assert.equal((await store.createOrder(guest.token,body)).id,order.id);
 product=await store.updateProduct(product.id,{...product,base_price:product.base_price+123,expected_revision:product.revision});assert.equal((await store.customerOrder(guest.token,order.id)).total,order.total);
 await assert.rejects(pool.query('UPDATE donas_mobile_order_items SET title=$1 WHERE order_id=$2',['Changed',order.id]),/immutable/);await assert.rejects(pool.query('DELETE FROM donas_mobile_order_events WHERE order_id=$1',[order.id]),/immutable/);
 });
 await t.test('guest ownership, kitchen redaction, state transitions and cancellation race',async()=>{
 const other=await store.createGuest();await assert.rejects(store.customerOrder(other.token,order.id),{status:404});await assert.rejects(store.customerOrders('bad'),{status:401});assert.equal((await store.customerOrders(other.token)).length,0);
 assert.equal((await store.staffOrders('kitchen')).items[0].customer_phone,undefined);assert.equal((await store.staffOrders('owner')).items[0].customer_phone,'+998901234567');
 await assert.rejects(store.changeStatus(cook,order.id,{status:'accepted',expected_revision:1}),{status:403});await assert.rejects(store.changeStatus(owner,order.id,{status:'ready',expected_revision:1}),{status:409});
 order=await store.changeStatus(owner,order.id,{status:'accepted',expected_revision:1});await assert.rejects(store.customerCancel(guest.token,order.id,1),{status:409});
 order=await store.changeStatus(cook,order.id,{status:'preparing',expected_revision:order.revision});order=await store.changeStatus(cook,order.id,{status:'ready',expected_revision:order.revision});await assert.rejects(store.changeStatus(cook,order.id,{status:'completed',expected_revision:order.revision}),{status:403});order=await store.changeStatus(owner,order.id,{status:'completed',expected_revision:order.revision});assert.equal(order.events.length,5);assert.equal((await store.staffOrders('owner')).items.length,0);
 setting=await store.updateSettings({...setting,expected_revision:setting.revision,accepting_orders:true});const second=await store.createOrder(guest.token,input());assert.equal((await store.customerCancel(guest.token,second.id,1)).status,'cancelled');await assert.rejects(store.changeStatus(owner,second.id,{status:'accepted',expected_revision:1}),{status:409});
 clock=new Date('2026-11-28T17:00:00Z');await assert.rejects(store.createOrder(guest.token,input()),{code:'ordering_closed'});clock=new Date('2027-11-28T10:00:00Z');await assert.rejects(store.customerOrders(guest.token),{code:'guest_expired'});clock=new Date('2026-11-28T10:00:00Z');
 });
 await t.test('API rejects customer JWT with colliding staff ID, enforces roles and no-store',async()=>{
 const dbPath=require.resolve('../db');const prior=require.cache[dbPath];require.cache[dbPath]={id:dbPath,filename:dbPath,loaded:true,exports:limited};const {createRouter}=require('../routes/donasMobileRoutes');if(prior)require.cache[dbPath]=prior;else delete require.cache[dbPath];
 const app=require('express')();app.use(require('express').json());app.use('/api/tikka',createRouter(store,{secret:'mobile-test',rateSecret:'test-rate'}));server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const origin=`http://127.0.0.1:${server.address().port}/api/tikka`;
 const jwt=require('jsonwebtoken'),token=(id,role='provider')=>jwt.sign({id,role},'mobile-test');
 const get=(route,auth)=>fetch(origin+route,{headers:auth?{Authorization:'Bearer '+auth}:{}});
 assert.equal((await get('/admin/orders')).status,401);assert.equal((await get('/admin/orders',token(1,'client'))).status,403);assert.equal((await get('/admin/orders',token(4))).status,403);assert.equal((await get('/admin/orders',token(2))).status,200);assert.equal((await get('/admin/settings',token(2))).status,403);assert.equal((await get('/admin/staff',token(3))).status,403);assert.equal((await get('/admin/settings',token(1))).status,200);
 const response=await get('/catalog');assert.equal(response.headers.get('cache-control'),'no-store');for(let i=0;i<3;i++){const p=store.limit('test',2);if(i===2)await assert.rejects(p,{status:429});else await p;}
 });
 for(const table of existing)assert.deepEqual((await pool.query(`SELECT * FROM ${table}`)).rows,before[table],table+' unchanged');
 }finally{if(server)await new Promise(r=>server.close(r));await engine.close();}
});
