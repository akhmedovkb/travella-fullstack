const test=require('node:test'),assert=require('node:assert/strict');
const {stayDates,hotelOffers,hotelSelection}=require('../utils/authorTourHotelOffers');
const {quoteHotelWithDb}=require('../utils/hotelQuote');

const item={key:'hotel-delhi',kind:'hotel',city:'Delhi',date:'2027-02-11',context:{kind:'hotel',city:'Delhi',start_date:'2027-02-11',end_date:'2027-02-13',selected_values:['Отель']}};
const project={country:'India',pax:14,currency:'USD'};
test('stay dates exclude checkout and require a valid stay',()=>{
  assert.deepEqual(stayDates(item),['2027-02-11','2027-02-12']);
  assert.deepEqual(stayDates({...item,context:{end_date:'2027-02-11'}}),[]);
});

test('hotel source, supplier allotment, calculation and reload use one shared set of rates',{skip:process.env.AUTHOR_TOUR_TEST_DB!=='1'},async()=>{
  const {PGlite}=require('@electric-sql/pglite'),db=new PGlite();
  try{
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
      INSERT INTO providers VALUES(1,'Hotel owner','hotel',ARRAY['Delhi'],ARRAY['delhi']),(2,'India DMC','agent',ARRAY['Delhi'],ARRAY['delhi']),(3,'Wrong region','agent',ARRAY['Tashkent'],ARRAY['tashkent']),(4,'Organising agency','agent',ARRAY['Delhi'],ARRAY['delhi']);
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
    const executor={query:async(sql,args)=>{const r=await db.query(sql,args);return {...r,rowCount:r.rows.length};}};
    let offers=await hotelOffers(executor,item,project);
    assert.equal(offers.length,2);assert.equal(offers.filter(o=>o.provider_id===2).length,1);
    const direct=offers.find(o=>o.is_direct),dmc=offers.find(o=>o.provider_id===2);
    let result=await hotelSelection(executor,item,project,{}, {id:direct.id,rooms:7},quoteHotelWithDb);
    assert.equal(result.total,1120);assert.equal(result.quote.lines.length,2);assert.equal(result.taxesConfirmed,true);
    result=await hotelSelection(executor,item,project,{}, {id:dmc.id,rooms:7},quoteHotelWithDb);
    assert.equal(result.total,1260);assert.equal(result.taxesConfirmed,false);
    assert.equal(result.quote.lines[0].supplier_available,7);
    await db.exec(`UPDATE hotels SET taxes='{"vatRate":20,"vatIncluded":false,"tourism_fee_nonresident":10}'`);
    assert.equal((await hotelSelection(executor,item,project,{}, {id:direct.id,rooms:7},quoteHotelWithDb)).total,1120);
    assert.equal((await hotelSelection(executor,item,project,{}, {id:dmc.id,rooms:7},quoteHotelWithDb)).total,1792);
    await db.exec(`UPDATE hotels SET taxes='{"vatIncluded":true}'`);

    await assert.rejects(()=>hotelSelection(executor,item,project,{}, {id:dmc.id,rooms:8},quoteHotelWithDb),/supplier_allocation_exceeded/);
    await assert.rejects(()=>hotelSelection(executor,item,project,{}, {id:dmc.id,rooms:6},quoteHotelWithDb),/capacity/);
    await db.exec(`INSERT INTO hotel_inventory_reservations(rate_id,stay_date,quantity,status)VALUES(101,'2027-02-11',1,'confirmed')`);
    await assert.rejects(()=>hotelSelection(executor,item,project,{}, {id:dmc.id,rooms:7},quoteHotelWithDb),/supplier_allocation_exceeded/);
    await db.exec(`DELETE FROM hotel_inventory_reservations; UPDATE hotel_offers SET currency='INR' WHERE id=12; UPDATE hotel_offer_rates SET amount=8000 WHERE id=101;`);
    result=await hotelSelection(executor,item,project,{}, {id:dmc.id,rooms:7,fx:0.012},quoteHotelWithDb);
    assert.equal(result.total,1344);assert.equal(result.quote.currency,'INR');
    await db.exec(`UPDATE hotel_offer_rates SET date_to='2027-02-11' WHERE id=101`);
    offers=await hotelOffers(executor,item,project);assert.equal(offers.some(o=>o.provider_id===2),false);
    // Exercise the real project HTTP flow and persist the structured hotel source.
    await db.exec(`UPDATE hotel_offers SET currency='USD' WHERE id=12; UPDATE hotel_offer_rates SET amount=90,date_to='2027-02-28' WHERE id=101;
      CREATE TABLE services(id BIGSERIAL PRIMARY KEY);
      CREATE TABLE provider_services(id BIGSERIAL PRIMARY KEY,provider_id INT,category TEXT,title TEXT,price NUMERIC,currency TEXT,is_active BOOLEAN,details JSONB);`);
    const express=require('express');
    const pool={query:async(sql,args)=>{if(!args&&/CREATE TABLE|ALTER TABLE|CREATE INDEX/.test(sql)){await db.exec(sql);return{rows:[],rowCount:0};}const r=await db.query(sql,args);return {...r,rowCount:r.affectedRows||r.rows.length};}};
    pool.connect=async()=>({...pool,release(){}});
    const app=express();app.use(express.json());app.use(require('../routes/authorTourProjectRoutes').createAuthorTourRouter({pool,authenticate:(req,res,next)=>{req.user={id:Number(req.headers['x-user']||1),role:'provider'};next();}}));
    const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
    const call=async(path,body,user=4)=>{const r=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','x-user':String(user)},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};};
    try{
      const seed={title:'India',country:'India',currency:'USD',pax:14,days:[{city:'Delhi',daytime:'Arrival'},{city:'Delhi',daytime:'City tour'},{city:'Agra',daytime:'Taj Mahal'}],included:'Отель'};
      const details={startDate:'2027-02-11',endDate:'2027-02-14'};
      assert.equal((await call('/',seed,1)).status,403);
      const created=await call('/',seed);assert.equal(created.status,201);
      let p=created.data;assert.equal(Number(p.owner_provider_id),4);
      const plan=(await call('/request-plan',{project:seed,card_details:details})).data,hotel=plan.find(i=>i.kind==='hotel');
      const body={project:seed,card_details:details,element_key:hotel.key};
      const listed=await call(`/${p.id}/hotel-offers`,body);assert.equal(listed.status,200);assert.equal(listed.data.length,2);
      const priced=await call(`/${p.id}/hotel-offers`,{...body,selection:{id:dmc.id,rooms:7}});assert.equal(priced.data.total,1260);
      const save={element_key:hotel.key,card_details:details,revision:p.revision,currency:'USD',supplier_name:'India DMC · Delhi Hotel',net_price:1260,price_basis:'group',terms:'Hotel offer, BB, seven DBL rooms for two nights. Taxes to be confirmed.',validity_unconfirmed:true,confirmed:true,include_in_calculation:true,hotel_selection:priced.data.selection};
      assert.equal((await call(`/${p.id}/manual-quote`,{...save,net_price:1})).status,400);
      assert.equal((await call(`/${p.id}/manual-quote`,save)).status,201);
      p=(await call(`/${p.id}`)).data;assert.equal(p.requests.length,1);assert.equal(p.requests[0].request_context.hotel_quote.offer.id,12);assert.equal(p.requests[0].request_context.hotel_selection.rooms,7);assert.equal(p.requests[0].request_context.taxes_unconfirmed,true);assert.equal(p.calculation.supplier_net,1260);assert.equal(p.calculation.per_person,90);assert.equal(p.calculation.ready,false);
      await db.query(`UPDATE author_tour_projects SET images=$2::jsonb,publication_snapshot=$3::jsonb WHERE id=$1`,[p.id,JSON.stringify(['kept original image']),JSON.stringify({price:1260,valid_until:'2027-01-31',images:['kept publication image']})]);
      const compact=(await call(`/${p.id}?compact=1`)).data;
      assert.deepEqual(compact.images,[]);assert.equal(compact.images_in_service,true);assert.equal(compact.calculation.supplier_net,1260);assert.equal(compact.requests[0].request_context.hotel_selection.rooms,7);assert.equal(compact.publication_snapshot.price,1260);assert.deepEqual(compact.publication_snapshot.images,[]);
      const full=(await call(`/${p.id}`)).data;assert.deepEqual(full.images,['kept original image']);assert.deepEqual(full.publication_snapshot.images,['kept publication image']);
      assert.equal((await call(`/${p.id}?compact=1`,undefined,3)).status,404);
      // Saving the same selection twice is an update, not a second charge.
      assert.equal((await call(`/${p.id}/manual-quote`,{...save,revision:p.revision})).status,201);
      p=(await call(`/${p.id}`)).data;assert.equal(p.requests.length,1);assert.equal(p.calculation.supplier_net,1260);
      const capability=await call('/suppliers?city=Delhi&country=India&kind=hotel&q=DMC');assert.equal(capability.data[0].id,2);
      assert.equal((await call(`/${p.id}/hotel-offers`,body,3)).status,404);
      assert.equal((await db.query('SELECT COUNT(*) AS n FROM hotel_inventory_reservations')).rows[0].n,0);
    }finally{await new Promise(resolve=>server.close(resolve));}
  }finally{await db.close();}
});
