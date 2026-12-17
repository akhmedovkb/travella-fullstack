const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');

test('full HTTP hotel owner -> allocation -> supplier price -> author tour survives reload without duplicates',{skip:process.env.AUTHOR_TOUR_TEST_DB!=='1'},async()=>{
 const {PGlite}=require('@electric-sql/pglite'),express=require('express'),db=new PGlite();
 await db.exec(`
      CREATE TABLE providers(id INT PRIMARY KEY,name TEXT,type TEXT,location TEXT[],city_slugs TEXT[]);
      CREATE TABLE hotels(id INT PRIMARY KEY,name TEXT,city TEXT,country TEXT,provider_id INT,currency TEXT,rooms JSONB,extra_bed_price NUMERIC,taxes JSONB,updated_at TIMESTAMP DEFAULT NOW());
      CREATE TABLE hotel_offers(id INT PRIMARY KEY,hotel_id INT,provider_id INT,currency TEXT,title TEXT,terms JSONB,is_direct BOOLEAN,status TEXT,ownership_claim_status TEXT,valid_from DATE,valid_to DATE,supplier_type TEXT,updated_at TIMESTAMP DEFAULT NOW());
      CREATE TABLE hotel_offer_rates(id INT PRIMARY KEY,offer_id INT,inventory_pool_id INT,room_type TEXT,occupancy_code TEXT,guest_count INT,meal_plan TEXT,residency TEXT,date_from DATE,date_to DATE,amount NUMERIC,min_stay INT,refundable BOOLEAN,allotment INT);
      CREATE TABLE hotel_inventory_reservations(id SERIAL PRIMARY KEY,rate_id INT,stay_date DATE,quantity INT,status TEXT,expires_at TIMESTAMP);
      CREATE TABLE hotel_inventory_overrides(rate_id INT,stay_date DATE,allotment INT,stop_sell BOOLEAN);
      CREATE TABLE hotel_room_inventory_pools(id INT PRIMARY KEY,hotel_id INT,room_type TEXT,base_inventory INT,active BOOLEAN);
      CREATE TABLE hotel_room_inventory_overrides(pool_id INT,stay_date DATE,inventory INT,stop_sell BOOLEAN);
      CREATE TABLE hotel_supplier_inventory_allocations(id INT PRIMARY KEY,hotel_id INT,provider_id INT,pool_id INT,date_from DATE,date_to DATE,allotment INT,active BOOLEAN,updated_at TIMESTAMP DEFAULT NOW());
      INSERT INTO providers VALUES(1,'Hotel owner','hotel',ARRAY['Delhi'],ARRAY['delhi']),(2,'India DMC','agent',ARRAY['Delhi'],ARRAY['delhi']),(3,'Wrong region','agent',ARRAY['Tashkent'],ARRAY['tashkent']);
      INSERT INTO hotels(id,name,city,country,provider_id,currency,taxes)VALUES(10,'Delhi Hotel','Delhi','India',1,'USD','{"vatIncluded":true}');
      INSERT INTO hotel_offers(id,hotel_id,provider_id,currency,title,terms,is_direct,status,ownership_claim_status,valid_from,valid_to,supplier_type)VALUES
       (11,10,1,'USD','Direct','{"taxes_included":true}',true,'active','approved','2027-02-01','2027-02-28','hotel'),
       (12,10,2,'USD','DMC','{}',false,'active','approved','2027-02-01','2027-02-28','agency'),
       (13,10,3,'USD','Wrong region','{}',false,'active','approved','2027-02-01','2027-02-28','agency');
      INSERT INTO hotel_room_inventory_pools VALUES(50,10,'Standard',20,true);
      INSERT INTO hotel_offer_rates VALUES(100,11,50,'Standard','DBL',2,'BB','non_resident','2027-02-01','2027-02-28',80,1,true,NULL),
       (101,12,50,'Standard','DBL',2,'BB','non_resident','2027-02-01','2027-02-28',90,1,true,NULL),
       (102,13,50,'Standard','DBL',2,'BB','non_resident','2027-02-01','2027-02-28',70,1,true,NULL);
      INSERT INTO hotel_supplier_inventory_allocations(id,hotel_id,provider_id,pool_id,date_from,date_to,allotment,active)VALUES(1,10,2,50,'2027-02-01','2027-02-28',7,true);
    `);
 await db.exec(`
  ALTER TABLE providers ADD COLUMN email TEXT DEFAULT 'test@example.com', ADD COLUMN phone TEXT DEFAULT '+998900000000',
    ADD COLUMN address TEXT DEFAULT 'Test street', ADD COLUMN languages TEXT[] DEFAULT ARRAY['en'], ADD COLUMN is_admin BOOLEAN DEFAULT false;
  INSERT INTO providers(id,name,type,is_admin) VALUES(9,'Moderator','agent',true),(10,'Guide','guide',false),(11,'Driver','transport',false),(12,'Meals','restaurant',false);
  ALTER TABLE providers ADD COLUMN telegram_web_chat_id TEXT,ADD COLUMN telegram_chat_id TEXT,ADD COLUMN tg_chat_id TEXT;
  ALTER TABLE hotel_offers ADD COLUMN rejection_reason TEXT,ADD COLUMN submitted_at TIMESTAMP,ADD COLUMN reviewed_at TIMESTAMP,ADD COLUMN reviewed_by BIGINT,ADD COLUMN last_verified_at TIMESTAMP;
  ALTER TABLE hotel_offer_rates ADD COLUMN source_rate_id INT,ADD COLUMN created_at TIMESTAMP DEFAULT NOW(),ADD COLUMN updated_at TIMESTAMP DEFAULT NOW();
  CREATE SEQUENCE test_hotel_rates START 1000; ALTER TABLE hotel_offer_rates ALTER COLUMN id SET DEFAULT nextval('test_hotel_rates');
  CREATE UNIQUE INDEX test_source_rate ON hotel_offer_rates(offer_id,source_rate_id) WHERE source_rate_id IS NOT NULL;
  ALTER TABLE hotel_room_inventory_pools ADD COLUMN created_at TIMESTAMP DEFAULT NOW(),ADD COLUMN updated_at TIMESTAMP DEFAULT NOW();
  ALTER TABLE hotel_supplier_inventory_allocations ADD COLUMN created_by INT;
  CREATE TABLE hotel_offer_events(id SERIAL PRIMARY KEY,offer_id INT,actor_id INT,actor_role TEXT,action TEXT,from_status TEXT,to_status TEXT,note TEXT,payload JSONB,created_at TIMESTAMP DEFAULT NOW());
  CREATE TABLE services(id BIGSERIAL PRIMARY KEY);
  CREATE TABLE provider_services(id BIGSERIAL PRIMARY KEY,provider_id INT,category TEXT,title TEXT,price NUMERIC,currency TEXT,is_active BOOLEAN,details JSONB);
 `);
 const pool={query:async(sql,args)=>{if(!args&&/CREATE TABLE|ALTER TABLE|CREATE INDEX/.test(sql)){await db.exec(sql);return{rows:[],rowCount:0};}const r=await db.query(sql,args);return {...r,rowCount:r.affectedRows||r.rows.length};}};pool.connect=async()=>({...pool,release(){}});
 // Load the real router with an isolated database/auth boundary and no external notifications.
 const filename=path.join(__dirname,'../routes/hotelOffers.js'),loaded=new Module(filename,module);loaded.filename=filename;loaded.paths=Module._nodeModulePaths(path.dirname(filename));
 const requireActual=loaded.require.bind(loaded),auth=(req,res,next)=>{const id=Number(req.headers['x-user']||1);req.user={id,role:'provider',type:id===1?'hotel':'agent',is_admin:id===9};next();};
 loaded.require=name=>name==='../db'?pool:name==='../middleware/authenticateToken'?auth:name==='../utils/hotelOffersSchema'?{ensureHotelOfferTables:async()=>{}}:/Notifications$/.test(name)?new Proxy({},{get:()=>async()=>({ok:true})}):requireActual(name);
 loaded._compile(fs.readFileSync(filename,'utf8'),filename);
 const app=express();app.use(express.json());app.use('/api/hotels/:id/offers',loaded.exports);app.use('/projects',require('../routes/authorTourProjectRoutes').createAuthorTourRouter({pool,authenticate:auth}));app.use((e,req,res,next)=>res.status(e.status||500).json({message:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const call=async(route,method='GET',body,user=1)=>{const r=await fetch(`http://127.0.0.1:${server.address().port}${route}`,{method,headers:{'Content-Type':'application/json','x-user':String(user)},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};};
 const ok=async(...args)=>{const r=await call(...args);assert.ok(r.status<300,JSON.stringify(r));return r.data;};
 const base='/api/hotels/10/offers',rate={id:100,inventory_pool_id:50,room_type:'Standard',occupancy_code:'DBL',guest_count:2,meal_plan:'BB',residency:'non_resident',date_from:'2027-02-01',date_to:'2027-02-28',amount:80,min_stay:1,refundable:true};
 const approve=async offer=>{await ok(`${base}/${offer}/submit`,'POST',{},offer===11?1:2);await ok(`${base}/${offer}/review`,'POST',{decision:'approve'},9);};
 try{
  for(const user of [10,11,12]){
    assert.equal((await call(base,'POST',{},user)).status,403);
    assert.equal((await call(base+'/inventory/rooms','GET',null,user)).status,403);
  }
  await ok(`${base}/inventory/rooms`,'PUT',{items:[{room_type:'Standard',base_inventory:20}]});
  assert.equal((await ok(`${base}/inventory/rooms`)).items[0].base_inventory,20);
  assert.equal((await call(`${base}/inventory/rooms`,'PUT',{items:[{room_type:'Standard',base_inventory:100}]},2)).status,403);
  await ok(`${base}/11/rates`,'PUT',{items:[rate,{...rate,id:undefined,occupancy_code:'SGL',guest_count:1,amount:65}]});
  await approve(11);
  const inherited=(await ok(`${base}/12/rates`,'GET',undefined,2)).items;
  assert.equal(inherited.length,2);
  assert.equal(inherited.find(r=>r.occupancy_code==='DBL').amount,'90');
  assert.equal(inherited.find(r=>r.occupancy_code==='SGL').amount,null,'legacy DBL price must not leak into SGL');
  const source=inherited.find(r=>r.occupancy_code==='DBL').source_rate_id;
  await ok(`${base}/inventory/allocations`,'PUT',{items:[{id:1,provider_id:2,pool_id:50,date_from:'2027-02-01',date_to:'2027-02-28',allotment:7}]});
  assert.equal((await ok(`${base}/inventory/allocations`,'GET',undefined,2)).items[0].allotment,7);
  await ok(`${base}/12/rates`,'PUT',{items:[{source_rate_id:source,amount:95,guest_count:9,room_type:'FAKE'}]},2);
  let reloaded=(await ok(`${base}/12/rates`,'GET',undefined,2)).items.find(r=>r.source_rate_id===source);
  assert.equal(Number(reloaded.amount),95);assert.equal(reloaded.room_type,'Standard');assert.equal(reloaded.guest_count,2);
  const savedRateId=reloaded.id;
  await ok(`${base}/12/rates`,'PUT',{items:[{source_rate_id:source,amount:95}]},2);
  reloaded=(await ok(`${base}/12/rates`,'GET',undefined,2)).items.find(r=>r.source_rate_id===source);
  assert.equal(reloaded.id,savedRateId);assert.equal(Number((await db.query('SELECT COUNT(*) AS n FROM hotel_offer_rates WHERE offer_id=12')).rows[0].n),1);

  assert.equal(Number((await ok(`${base}/11/rates`)).items.find(r=>r.id===100).amount),80);
  assert.equal((await call(`${base}/11/rates`,'PUT',{items:[rate]},2)).status,403);
  await ok(`${base}/12`,'PUT',{currency:'USD',valid_from:'2027-02-01',valid_to:'2027-02-28',terms:{is_net:true,taxes_included:true,quote_valid_until:'2027-01-31',rate_terms:'Two nights BB, all taxes, cancellation until 72 hours.'}},2);
  await approve(12);
  const seed={title:'Seven couples',country:'India',currency:'USD',pax:14,markup_type:'percent',markup_value:10,days:[{city:'Delhi',daytime:'Arrival'},{city:'Delhi',daytime:'Tour'},{city:'Agra',daytime:'Taj Mahal'}],included:'Отель'};
  let p=await ok('/projects','POST',seed,3);
  const details={startDate:'2027-02-11',endDate:'2027-02-14'},plan=await ok('/projects/request-plan','POST',{project:seed,card_details:details},3),item=plan.find(r=>r.kind==='hotel');
  const payload={project:seed,card_details:details,element_key:item.key};
  const offers=await ok(`/projects/${p.id}/hotel-offers`,'POST',payload,3),offer=offers.find(r=>r.provider_id===2);
  assert.ok(offer);assert.equal(offers.filter(r=>r.provider_id===2).length,1);

  await ok(`${base}/inventory/rooms`,'PUT',{items:[{room_type:'Standard',base_inventory:6}]});
  const insufficient=await call(`/projects/${p.id}/hotel-offers`,'POST',{...payload,selection:{id:offer.id,rooms:7}},3);
  assert.equal(insufficient.status,409);assert.match(insufficient.data.message,/room_stock_exceeded/);
  await ok(`${base}/inventory/rooms`,'PUT',{items:[{room_type:'Standard',base_inventory:20}]});
  let price=await ok(`/projects/${p.id}/hotel-offers`,'POST',{...payload,selection:{id:offer.id,rooms:7}},3);
  assert.equal(price.total,1330);assert.equal(price.quote.lines.length,2);
  let save={element_key:item.key,card_details:details,revision:p.revision,currency:'USD',supplier_name:'India DMC · Delhi Hotel',net_price:price.total,price_basis:'group',terms:'Seven DBL rooms for two nights, BB and all taxes, 72-hour cancellation.',valid_until:'2027-01-31',confirmed:true,include_in_calculation:true,hotel_selection:price.selection};
  await ok(`/projects/${p.id}/manual-quote`,'POST',save,3);p=await ok(`/projects/${p.id}`,'GET',undefined,3);
  assert.equal(p.calculation.supplier_net,1330);assert.equal(p.calculation.markup,133);assert.equal(p.calculation.per_person,104.5);assert.equal(p.requests.length,1);assert.equal(p.calculation.ready,true);
  await ok(`/projects/${p.id}/manual-quote`,'POST',{...save,revision:p.revision},3);p=await ok(`/projects/${p.id}`,'GET',undefined,3);
  assert.equal(p.requests.length,1);assert.equal(p.calculation.supplier_net,1330);assert.equal(p.requests[0].request_context.hotel_quote.offer.id,12);
  const direct=offers.find(r=>r.provider_id===1&&r.occupancy_code==='DBL');
  const directPrice=await ok(`/projects/${p.id}/hotel-offers`,'POST',{...payload,selection:{id:direct.id,rooms:7}},3);
  await ok(`/projects/${p.id}/manual-quote`,'POST',{...save,revision:p.revision,supplier_name:'Hotel owner · Delhi Hotel',net_price:directPrice.total,hotel_selection:directPrice.selection},3);
  p=await ok(`/projects/${p.id}`,'GET',undefined,3);assert.equal(p.requests.length,2);assert.equal(p.requests.filter(r=>r.selected).length,1);assert.equal(p.calculation.supplier_net,1120);assert.equal(Number(p.requests.find(r=>r.external_supplier_name.startsWith('India')).net_price),1330);
  await ok(`${base}/inventory/allocations`,'PUT',{items:[{id:1,provider_id:2,pool_id:50,date_from:'2027-02-01',date_to:'2027-02-28',allotment:6}]});
  const blocked=await call(`/projects/${p.id}/hotel-offers`,'POST',{...payload,selection:{id:offer.id,rooms:7}},3);assert.equal(blocked.status,409);assert.match(blocked.data.message,/supplier_allocation_exceeded/);
  assert.equal(Number((await db.query('SELECT COUNT(*) AS n FROM hotel_inventory_reservations')).rows[0].n),0);
 }finally{await new Promise(r=>server.close(r));await db.close();}
});

