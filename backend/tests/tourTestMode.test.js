const test=require('node:test'),assert=require('node:assert/strict');
const {calculate}=require('../services/tourTestMode');
const {ensure}=require('../scripts/ensure-tour-test-mode');
const offer={id:'tb-1',source:'tb',supplierId:1683,category:'city_tour_guide',role:'guide',title:'Guide',
  city:'tashkent',inRegion:true,unit:'group',capacity:14,currency:'UZS',price:600000,languages:['ru'],
  details:{rate_variants:[{valid_from:'2027-01-01',valid_to:'2027-05-31',price:600000}]}};
const input={pax:14,start:'2027-02-11',language:'ru',days:[{city:'tashkent',ids:['tb-1']}]};
test('test quote blocks duplicates, unknown IDs, invalid regions, capacities, dates and languages',()=>{
  const quote=(changes={},o=offer)=>calculate([o],{...input,...changes}).quote;
  assert.equal(quote().total,600000);
  for(const ids of [['tb-1','tb-1'],['tb-2']]) assert.throws(()=>quote({days:[{city:'tashkent',ids}]}));
  for(const x of [{language:'uz'},{start:'2027-06-01'},{pax:15}]) assert.equal(quote(x).total,null);
  assert.equal(quote({},{...offer,inRegion:false}).total,null);
  assert.equal(quote({},{...offer,category:'driver_hire',capacity:6}).total,1800000);
  assert.equal(quote({pax:16},{...offer,category:'hotel_room',capacity:2}).total,null);
});
test('restaurant lunch and dinner use separate slots, with per-table pricing and capacity',()=>{
  const lunch={...offer,role:'restaurant',category:'author_040210776e17',unit:'person',mealSlot:'обед',
    price:150000,details:{},capacity:30};
  const dinner={...lunch,id:'tb-2',category:'author_d6f4be3982b5',mealSlot:'ужин'};
  const couple={...dinner,id:'tb-3',category:'author_romantic_dinner',unit:'group',price:680000,
    capacity:2,pairTables:7,details:{rate_variants:[
      {valid_from:'2027-01-01',valid_to:'2027-02-28',price:680000,max_guests:2},
      {valid_from:'2027-03-01',valid_to:'2027-05-31',price:790000,max_guests:2}]}};
  const quote=(pax,ids=['tb-1','tb-3'],start=input.start,tables=couple.pairTables)=>
    calculate([lunch,dinner,{...couple,pairTables:tables}],{...input,pax,start,days:[{city:'tashkent',ids}]}).quote;
  assert.equal(quote(14).total,6860000);
  assert.deepEqual(quote(14).items.map(x=>x.qty),[14,7]);
  assert.equal(quote(12).total,5880000);
  assert.equal(quote(14,undefined,'2027-04-14').total,7630000);
  for(const pax of [13,16])assert.equal(quote(pax).total,null);
  assert.equal(quote(14,['tb-2','tb-3']).total,null);
  assert.equal(quote(14,['tb-3'],input.start,null).total,null);
});
test('weekend admissions, eligibility, rounding and markup are priced on the server',()=>{
  const sites=[{id:3,title:'A',city:'tashkent',wk_nrs_adult:70000,we_nrs_adult:100000,we_res_adult:15000},
    {id:9,title:'B',city:'tashkent',we_nrs_adult:75000}];
  const tour={...input,start:'2027-02-13',markupPercent:10,
    days:[{city:'tashkent',ids:['tb-1'],siteIds:[3,9]}]};
  const run=changes=>calculate([{...offer,details:{},price:57920000}],{...tour,...changes},sites).quote;
  const q=run({});
  assert.deepEqual([q.admissionTotal,q.total,q.perPerson,q.saleTotal,q.salePerPerson,q.grossProfit],
    [2450000,60370000,4312143,66407000,4743357,6037000]);
  const auto=run({commissionPercent:7});
  assert.deepEqual([auto.salePerPerson,auto.commissionPerPerson,auto.agentPerPerson,auto.grossProfit,
    auto.saleTotal,auto.directProfit],[5100385,357027,4743358,6037012,71405390,11035390]);
  for(const commissionPercent of [-1,100,7.001,'7',null])assert.throws(()=>run({commissionPercent}));
  for(const fee of [0,0.01,5,7,12.5,50,99.99]){
    const result=run({commissionPercent:fee});
    assert.equal(result.commissionPerPerson,Math.round(result.salePerPerson*Math.round(fee*100)/10000));
    assert.ok(result.grossProfit>=6037000);
  }
  assert.equal(run({residentType:'res'}).total,null);
  const one={days:[{...tour.days[0],siteIds:[3]}]};
  assert.equal(run({...one,residentType:'res'}).admissionTotal,210000);
  assert.equal(run({...one,start:'2027-02-12'}).admissionTotal,980000);
  assert.throws(()=>run({markupPercent:-1}));
  assert.throws(()=>run({days:[{...tour.days[0],siteIds:[3,3]}]}));
  assert.throws(()=>run({days:[{...tour.days[0],siteIds:[88]}]}));
  sites[1].city='samarkand';assert.equal(run({}).total,null);
});
test('private accounts, catalogue, drafts, duplicate send and isolated confirmation', {skip:process.env.AUTHOR_TOUR_TEST_DB!=='1'},async t=>{
  const {PGlite}=require('@electric-sql/pglite'),express=require('express'),db=new PGlite();
  t.after(()=>db.close());
  const pool={query:async(s,params)=>{
    if(!params) return (await db.exec(s)).at(-1);
    const r=await db.query(s,params);
    return {...r,rowCount:r.rows.length||r.affectedRows};
  },connect:async()=>({...pool,release(){}})};
  await db.exec(`CREATE TABLE clients(id int PRIMARY KEY,email text,name text);
    CREATE TABLE topup_orders(id bigserial primary key,client_id bigint NOT NULL);
    CREATE TABLE entry_sites(id int,city text,name_ru text,name_en text,name_uz text,currency text,
      wk_nrs_adult numeric,we_nrs_adult numeric,wk_res_adult numeric,we_res_adult numeric);
    INSERT INTO entry_sites VALUES(1,'Tashkent','Музей',null,null,'UZS',40000,50000,15000,15000);
    CREATE TABLE providers(id int PRIMARY KEY,email text,type text,name text,city_slugs text[],languages jsonb);
    CREATE TABLE services(id serial PRIMARY KEY,provider_id int,title text,category text,price numeric,details jsonb,status text,moderation_status text,deleted_at timestamp,description text,images jsonb,availability jsonb,updated_at timestamp);
    CREATE TABLE provider_services(id int,provider_id int,title text,category text,price numeric,details jsonb,is_active boolean,currency text);
    INSERT INTO providers VALUES(1682,'test.agent.20261210@example.com','agent','A','{tashkent}','["ru"]'),
      (1683,'test.guide.20261210@example.com','guide','G','{tashkent}','["ru"]'),
      (1708,'test.agent2.20261217@example.com','agent','Buyer','{tashkent}','["ru"]'),
      (50,'real@example.com','guide','Real','{tashkent}','["ru"]');
    INSERT INTO clients VALUES (756,'test.client.20261217@example.com');`);
  await ensure(pool);await ensure(pool);
  await db.exec(`INSERT INTO provider_services VALUES
    (1,1683,'[TEST] Guide','city_tour_guide',600000,'{"city_slug":"tashkent","languages":["ru"],"max_guests":14,"price_unit":"group"}',true,'UZS'),
    (2,50,'[TEST] Real','city_tour_guide',10,'{}',true,'UZS');
    INSERT INTO services VALUES(99,1683,'Private','guide',10,'{}','draft','draft');`);
  assert.deepEqual((await db.query('SELECT provider_id FROM provider_services WHERE is_active')).rows,[{provider_id:50}]);
  await assert.rejects(db.query("UPDATE services SET status='published'"));
  const app=express();app.use(express.json());
  const people={b:[1708,'test.agent2.20261217@example.com'],a:[1682,'test.agent.20261210@example.com'],g:[1683,'test.guide.20261210@example.com'],
    r:[50,'real@example.com'],t:[756,'test.client.20261217@example.com','client'],x:[1682,'real@example.com']};
  const authenticate=(req,res,next)=>{
    const [id,email,role='provider']=people[req.headers.who];req.user={id,email,role};next();
  };
  app.use('/sales',require('../routes/authorTourSalesRoutes').createAuthorTourSalesRouter({
    pool,authenticate,env:{PAYME_MERCHANT_ID:'dummy',PAYME_LOGIN:'dummy',PAYME_KEY:'dummy'}
  }));
  app.use(require('../routes/tourTestMode')(pool,authenticate));
  const server=app.listen(0,'127.0.0.1');t.after(()=>server.close());
  await new Promise(r=>server.once('listening',r));
  async function check(who,path='',body,expected=200){
    const r=await fetch('http://127.0.0.1:'+server.address().port+'/'+path,{method:body?'POST':'GET',
      headers:{who,'content-type':'application/json'},body:JSON.stringify(body)});
    const json=await r.json();assert.equal(r.status,expected,JSON.stringify(json));return json;
  }
  for(const who of ['r','x']) await check(who,'',undefined,403);
  const c=await check('t');assert.equal(c.builder.length,1);assert.equal(c.marketplace.length,0);
  await check('t','draft',{},403);
  const base={...input,start:'2099-02-11'};
  const quote=await check('a','quote',base);
  const save={plan:base,quote,revision:0};
  await check('a','draft',{...save,quote:{...quote,total:1}},409);
  await check('a','draft',save);await check('a','draft',save,409);
  assert.deepEqual((await check('a')).draft.quote,quote);
  for(let i=0;i<2;i++)await check('a','send',{revision:1});
  assert.equal((await check('g')).inbox.length,1);
  assert.equal((await check('t')).inbox.length,0);
  await check('a','publish',{revision:1},409);
  await check('a','confirm',{revision:1,agentId:1682},404);
  await check('g','confirm',{revision:1,agentId:1682});
  assert.ok((await check('a')).replies[0].confirmed);
  const plan={...base,markupPercent:10,days:[{...input.days[0],siteIds:[1]}]};
  const priced=await check('a','quote',plan);
  assert.equal(priced.saleTotal,1276000);
  const saved=await check('a','draft',{revision:1,plan,quote:priced});
  assert.equal(saved.sent,true);
  assert.equal((await check('a')).draft.quote.saleTotal,1276000);
  const {inbox}=await check('g');
  assert.equal(inbox.length,1);assert.equal(inbox[0].revision,2);assert.ok(inbox[0].confirmed);
  assert.deepEqual(inbox[0].items,quote.items);
  await check('t','publish',{revision:2},403);
  const publication=await check('a','publish',{revision:2});
  assert.deepEqual(await check('a','publish',{revision:2}),publication);
  const dep=publication.departure_id;
  assert.equal((await check('b')).tours[0].id,dep);
  assert.deepEqual(await check('r','sales/public/departures'),[]);
  assert.deepEqual(await check('r','sales/departures'),[]);
  const path='sales/departures/'+dep+'/bookings';
  const make=()=>({request_key:require('crypto').randomUUID(),pax:2,travelers:['Test One','Test Two'],
    contact:'qa@example.com',accept_terms:true});
  await check('r',path,make(),400);
  await check('a',path,make(),400);
  const terms={departure:dep,commission:4500,previous:priced.salePerPerson};
  await check('b','commission',terms,409);
  await check('t','commission',terms,403);
  await check('a','commission',{...terms,commission:-1},422);
  await check('a','commission',{...terms,commission:terms.previous},409);
  const net=terms.previous-terms.commission;
  assert.equal((await check('a','commission',terms)).agent_uzs,net);
  await check('a','commission',terms,409);
  const offer=(await check('b')).tours[0],retail=(await check('t')).tours[0];
  assert.equal(offer.unit_uzs,net);assert.equal(offer.commission_uzs,terms.commission);
  assert.equal(retail.unit_uzs,terms.previous);assert.ok(!('commission_uzs' in retail));
  await check('b',path,{...make(),expected_unit_uzs:terms.previous},400);
  const request={...make(),expected_unit_uzs:net};
  const b2b=await check('b',path,request,201);
  assert.equal((await check('b',path,request,201)).id,b2b.id);
  const b2c=await check('t',path,make(),201);
  assert.equal(b2b.snapshot.commission_uzs,2*terms.commission);
  assert.equal(+b2b.total_uzs+b2b.snapshot.commission_uzs,+b2c.total_uzs);
  assert.ok(!('commission_uzs' in b2c.snapshot)&&!('agent_price' in b2c.snapshot));
  await check('a','commission',{...terms,commission:0,previous:net});
  assert.equal(+(await check('b','sales/bookings'))[0].total_uzs,2*net);
  assert.equal((await check('t')).tours[0].remaining,10);
  assert.equal((await check('a','sales/bookings')).length,2);
  assert.equal((await check('b','sales/bookings')).length,1);
  const filtered='sales/bookings?departure_id=';
  assert.equal((await check('a',filtered+dep)).length,2);
  assert.equal((await check('b',filtered+dep)).length,1);
  assert.equal((await check('t',filtered+dep)).length,1);
  assert.equal((await check('a',filtered+'dd33aeaa-fde7-40a4-b288-3ae19e35b2af')).length,0);
  for(const [who,b] of [['b',b2b],['t',b2c]]){
    assert.equal(b.snapshot.rehearsal,true);
    assert.equal(+b.total_uzs,2*(who==='b'?net:priced.salePerPerson));
    assert.equal(b.snapshot.grossProfit,undefined);
    const url='sales/bookings/'+b.id;
    await check('a',url+'/action',{action:'confirm',reference:'test'});
    await check(who,url+'/payment-order',{},400);
    await check(who,url+'/action',{action:'bank-payment',reference:'test-bank'},400);
    assert.equal((await check(who,'sales/bookings'))[0].status,'awaiting_payment');
  }
  assert.equal((await db.query('SELECT * FROM topup_orders')).rows.length,0);
  await check('t','sales/bookings/'+b2c.id+'/action',{action:'cancel',reference:'test'});
  assert.equal((await check('b')).tours[0].remaining,12);
  const auto=await check('a','quote',{...plan,commissionPercent:7});
  const update={departure:dep,previous:terms.previous,revision:2,markupPercent:10,commissionPercent:7,quote:auto};
  await check('t','reprice',update,403);
  await check('b','reprice',update,409);
  await check('a','reprice',{...update,previous:1},409);
  await check('a','reprice',{...update,quote:{...auto,agentPerPerson:5}},409);
  await check('a','reprice',update);
  await check('a','reprice',update,409);
  await check('a','commission',{...terms,previous:auto.agentPerPerson},409);
  const refreshed=await check('a');
  assert.equal(refreshed.draft.revision,3);assert.ok(refreshed.replies[0].confirmed);
  assert.equal(refreshed.tours.length,1);assert.equal(refreshed.tours[0].remaining,12);
  assert.equal((await check('a','publish',{revision:3})).departure_id,dep);
  assert.equal(+(await check('b','sales/bookings'))[0].total_uzs,2*net);
  assert.equal((await check('t')).tours[0].unit_uzs,auto.salePerPerson);
  assert.equal((await check('b')).tours[0].unit_uzs,auto.agentPerPerson);
  await check('b',path,{...make(),expected_unit_uzs:net},400);
  const via=await check('b',path,{...make(),expected_unit_uzs:auto.agentPerPerson},201);
  const direct=await check('t',path,{...make(),expected_unit_uzs:auto.salePerPerson},201);
  assert.equal(+via.total_uzs,auto.agentPerPerson*2);
  assert.equal(+direct.total_uzs,auto.salePerPerson*2);
  assert.equal(via.snapshot.commission_uzs+Number(via.total_uzs),+direct.total_uzs);
  assert.equal(direct.snapshot.agent_uzs,undefined);
  const changed={...plan,pax:12};
  const revised=await check('a','draft',{revision:3,plan:changed,quote:await check('a','quote',changed)});
  assert.equal(revised.sent,false);assert.equal((await check('g')).inbox.length,0);
});
