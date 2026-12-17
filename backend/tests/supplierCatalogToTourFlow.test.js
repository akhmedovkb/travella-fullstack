const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {AUTHOR_SUPPLIER_SERVICES}=require('../utils/providerServiceCatalog');
function supplierController(pool){const module={exports:{}};const dependencies=new Set(['../utils/providerServiceCatalog','../utils/authorTourSupplierMatching','../utils/providerServicePricing']);vm.runInNewContext(fs.readFileSync(require.resolve('../controllers/providerController'),'utf8'),{module,require:id=>id==='../db'?pool:dependencies.has(id)?require(id):{},console,process:{env:{JWT_SECRET:'isolated-flow-test'}}});return module.exports;}
test('supplier creates and updates catalogue tariffs; organiser imports, replaces and reloads without double counting',{skip:process.env.AUTHOR_TOUR_TEST_DB!=='1'},async()=>{
 const {PGlite}=require('@electric-sql/pglite'),express=require('express'),db=new PGlite();
 await db.exec(`CREATE TABLE services(id BIGSERIAL PRIMARY KEY);CREATE TABLE providers(id BIGINT PRIMARY KEY,name TEXT,type TEXT,location TEXT[],city_slugs TEXT[]);CREATE TABLE provider_services(id BIGSERIAL PRIMARY KEY,provider_id BIGINT,category TEXT,title TEXT,price NUMERIC,currency TEXT,is_active BOOLEAN,details JSONB,vehicle_model TEXT,created_at TIMESTAMPTZ DEFAULT NOW(),updated_at TIMESTAMPTZ DEFAULT NOW());INSERT INTO providers VALUES(1,'Tour organiser','agent',ARRAY['Delhi'],ARRAY['delhi']),(2,'India DMC','agent',ARRAY['Delhi'],ARRAY['delhi']),(3,'Uzbek DMC','agent',ARRAY['Tashkent'],ARRAY['tashkent']);`);
 const pool={query:async(sql,args)=>{if(!args&&/CREATE TABLE|ALTER TABLE|CREATE INDEX/.test(sql)){await db.exec(sql);return{rows:[],rowCount:0};}const r=await db.query(sql,args);return{...r,rowCount:r.affectedRows||r.rows.length};}};pool.connect=async()=>({...pool,release(){}});
 const controller=supplierController(pool),app=express();app.use(express.json());app.use((req,res,next)=>{req.user={id:Number(req.headers['x-user']||1),role:'provider'};next();});
 app.post('/providers/:providerId/services',controller.createProviderService);app.patch('/providers/:providerId/services/:id',controller.patchProviderService);app.get('/providers/:providerId/services',controller.listProviderServices);
 app.use(require('../routes/authorTourProjectRoutes').createAuthorTourRouter({pool,authenticate:(req,res,next)=>next()}));app.use((e,req,res,next)=>res.status(e.status||500).json({message:e.message}));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const call=async(path,body,user=1,method=body?'POST':'GET')=>{const r=await fetch(`http://127.0.0.1:${server.address().port}`+path,{method,headers:{'Content-Type':'application/json','x-user':String(user)},...(body?{body:JSON.stringify(body)}:{})});return{status:r.status,data:await r.json()};};
 try{
  const category=AUTHOR_SUPPLIER_SERVICES.find(s=>s.label==='Входные билеты').id;
  const details={city_slug:'delhi',service_name:'Sunder Nursery',price_unit:'person',is_net:true,taxes_included:true,quote_valid_until:'2027-01-31',rate_terms:'Sunder Nursery admission; all taxes included. Cancellation 48 hours.'};
  const fee={category,title:'Sunder Nursery',price:2,currency:'USD',is_active:true,details};
  const {tariffOffer}=require('../utils/authorTourTariffOffers');
  const {getAllowedProviderServiceCategories}=require('../utils/providerServiceCatalog');
  const {optionsWhere}=require('../utils/serviceOptions');
  for (const [id,type] of [[4,'activity'],[5,'media'],[6,'restaurant'],[7,'transport']]) {
    await db.query("INSERT INTO providers VALUES ($1,$2,$3,ARRAY['Delhi'],ARRAY['delhi'])",[id,type,type]);
    const category=type==='restaurant'?'author_banquet':type==='transport'?'airport_to_hotel_transfer':getAllowedProviderServiceCategories(type)[0];
    const service_options=type==='transport'?{vehicle:'minivan',duration:'half_day',extras:['sign']}:{traits:{halal:0,vegetarian:3}};
    const payload={...fee,title:type,category,details:{...details,service_name:type,service_options}};
    const r=await call('/providers/'+id+'/services',payload,id);
    assert.equal(r.status,201,JSON.stringify(r.data));
    const query=type==='transport'?{vehicle:'minivan',duration:'half_day',extras:'sign'}:{traits:'halal,vegetarian'};
    const params=[id],filters=optionsWhere(query,params);
    const service=(await db.query('SELECT * FROM provider_services s WHERE provider_id=$1 AND '+filters.join(' AND '),params)).rows[0];
    assert.deepEqual(service.details.service_options,service_options);
    const offer=tariffOffer({id,type,city_slugs:['delhi']},service,{context:{service_category:category,city:'Delhi',start_date:'2027-01-01'}},{pax:2},{},'2026-12-01');
    assert.deepEqual(offer.service_options,service_options);
    assert.equal(offer.price,2);
    assert.equal((await call('/providers/'+id+'/services',payload,id)).status,409);
    if(type==='transport'){
      payload.details.service_options.duration='full_day';
      assert.equal((await call('/providers/'+id+'/services',payload,id)).status,201);
    }
  }
  const created=await call('/providers/2/services',fee,2);assert.equal(created.status,201,JSON.stringify(created.data));const feeId=created.data.id;
  assert.equal((await call('/providers/2/services',fee,2)).status,409);
  const wrong=await call('/providers/3/services',fee,3);assert.equal(wrong.status,400);
  const otherRegion=await call('/providers/3/services',{...fee,details:{...details,city_slug:'tashkent'}},3);assert.equal(otherRegion.status,201);
  const bus=await call('/providers/2/services',{category:'city_tour_transport',title:'Delhi city transport',price:100,currency:'USD',details:{...details,service_name:'Delhi city transport',price_unit:'group',vehicle_model:'Minibus',seats:14,rate_terms:'One group vehicle in Delhi; all taxes included.'}},2);assert.equal(bus.status,201,JSON.stringify(bus.data));
  const catalogue=await call('/providers/2/services',null,2);assert.equal(catalogue.status,200);assert.equal(catalogue.data.length,2);assert.equal(Number(catalogue.data.find(s=>s.id===feeId).price),2);
  const seed={title:'India flow check',country:'India',currency:'USD',pax:14,markup_type:'percent',markup_value:10,days:[{city:'Delhi',daytime:'City transport and visit to Sunder Nursery',evening:'Free time'}],included:'Входные билеты\nТранспорт по городу'};
  const card={startDate:'2027-02-12',endDate:'2027-02-13'},p=(await call('/',seed)).data;
  const plan=(await call('/request-plan',{project:seed,card_details:card})).data,entry=plan.find(i=>i.kind==='entry_fees'),transport=plan.find(i=>i.kind==='transport');assert.ok(entry&&transport);
  const offers=await call('/'+p.id+'/service-offers',{project:seed,card_details:card,element_key:entry.key});assert.equal(offers.status,200);assert.equal(offers.data.length,1);assert.equal(offers.data[0].provider_id,2);assert.equal(offers.data[0].total,28);
  const save=async(item,offer)=>{const current=(await call('/'+p.id)).data;return call('/'+p.id+'/manual-quote',{element_key:item.key,card_details:card,revision:current.revision,currency:'USD',supplier_name:offer.provider_name+' · '+offer.title,net_price:offer.total,price_basis:'group',valid_until:offer.valid_until,terms:`Supplier catalogue service #${offer.id}. ${offer.terms}`,confirmed:true,include_in_calculation:true});};
  const first=await save(entry,offers.data[0]);assert.equal(first.status,201,JSON.stringify(first.data));const repeated=await save(entry,offers.data[0]);assert.equal(repeated.status,201);assert.equal(repeated.data.id,first.data.id);
  let loaded=(await call('/'+p.id)).data;assert.equal(loaded.requests.length,1);assert.equal(loaded.calculation.supplier_net,28);
  const vehicles=(await call('/'+p.id+'/service-offers',{project:seed,card_details:card,element_key:transport.key})).data;assert.equal(vehicles.length,1);assert.equal(vehicles[0].total,100);assert.equal((await save(transport,vehicles[0])).status,201);
  loaded=(await call('/'+p.id)).data;assert.equal(loaded.requests.length,2);assert.equal(loaded.calculation.supplier_net,128);assert.equal(loaded.calculation.gross,140.8);
  const changed=await call('/providers/2/services/'+feeId,{price:3},2,'PATCH');assert.equal(changed.status,200,JSON.stringify(changed.data));
  loaded=(await call('/'+p.id)).data;assert.equal(loaded.calculation.supplier_net,128,'Existing tour price is a snapshot until explicitly replaced');
  const fresh=(await call('/'+p.id+'/service-offers',{project:seed,card_details:card,element_key:entry.key})).data[0];assert.equal(fresh.total,42);assert.equal((await save(entry,fresh)).status,201);
  loaded=(await call('/'+p.id)).data;assert.equal(loaded.requests.length,2);assert.equal(loaded.calculation.supplier_net,142);assert.equal(loaded.requests.find(r=>r.component_key===transport.key).terms,`Supplier catalogue service #${vehicles[0].id}. ${vehicles[0].terms}`);
  assert.equal((await call('/providers/2/services',null,3)).status,403);
 }finally{await new Promise(r=>server.close(r));await db.close();}
});

