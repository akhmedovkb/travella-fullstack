const test=require('node:test'),assert=require('node:assert/strict');
const {AUTHOR_SUPPLIER_SERVICES}=require('../utils/providerServiceCatalog');
test('daily programme services preview, save, reload and re-save preserve separate prices without duplicates',{skip:process.env.AUTHOR_TOUR_TEST_DB!=='1'},async()=>{
 const {PGlite}=require('@electric-sql/pglite'),express=require('express'),db=new PGlite();
 await db.exec(`CREATE TABLE services(id BIGSERIAL PRIMARY KEY,provider_id BIGINT,title TEXT,description TEXT,price NUMERIC,category TEXT,images JSONB,availability JSONB,details JSONB,status TEXT,moderation_status TEXT,submitted_at TIMESTAMPTZ,updated_at TIMESTAMPTZ DEFAULT NOW(),deleted_at TIMESTAMPTZ); CREATE TABLE providers(id BIGINT PRIMARY KEY,name TEXT,type TEXT,location TEXT[],city_slugs TEXT[]); CREATE TABLE provider_services(id BIGSERIAL PRIMARY KEY,provider_id BIGINT,category TEXT,title TEXT,price NUMERIC,currency TEXT,is_active BOOLEAN,details JSONB); INSERT INTO providers VALUES(1,'Owner','agent',ARRAY['Delhi'],ARRAY['delhi']),(2,'India DMC','agent',ARRAY['Delhi'],ARRAY['delhi']),(3,'Uzbek DMC','agent',ARRAY['Tashkent'],ARRAY['tashkent']);`);
 const category=AUTHOR_SUPPLIER_SERVICES.find(s=>s.label==='Входные билеты').id;
 for(const id of [2,3])await db.query('INSERT INTO provider_services(provider_id,category,title,price,currency,is_active,details)VALUES($1,$2,$3,2,\'USD\',true,$4)',[id,category,'Sunder Nursery',JSON.stringify({city_slug:'delhi',price_unit:'person',is_net:true,taxes_included:true,quote_valid_until:'2027-01-31',rate_terms:'Admission only, all taxes included. Refundable up to 48 hours.'})]);
 const pool={query:async(sql,args)=>{if(!args&&/CREATE TABLE|ALTER TABLE|CREATE INDEX/.test(sql)){await db.exec(sql);return{rows:[],rowCount:0};}const r=await db.query(sql,args);return{...r,rowCount:r.affectedRows||r.rows.length};}};pool.connect=async()=>({...pool,release(){}});
 const app=express();app.use(express.json());app.use(require('../routes/authorTourProjectRoutes').createAuthorTourRouter({pool,authenticate:(req,res,next)=>{req.user={id:Number(req.headers['x-user']||1),role:'provider'};next();}}));app.use((e,req,res,next)=>res.status(e.status||500).json({message:e.message}));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const call=async(path,body,user=1)=>{const r=await fetch(`http://127.0.0.1:${server.address().port}`+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','x-user':String(user)},...(body?{body:JSON.stringify(body)}:{})});return{status:r.status,data:await r.json()};};
 try{
  const seed={title:'India',country:'India',currency:'USD',pax:14,days:[{city:'Delhi',daytime:'Sunder Nursery visit',evening:'Dinner'}],included:'Входные билеты'};
  const details={startDate:'2027-02-12',endDate:'2027-02-13'};
  const {randomUUID}=require('crypto'),first=randomUUID(),second=randomUUID(),lunch=randomUUID(),dinner=randomUUID();
  const meals=AUTHOR_SUPPLIER_SERVICES.find(s=>s.kind==='meals'&&s.label!=='Halal питание');
  details.programDays=[{location:'Delhi',items:['Sunder Nursery visit'],services:[{id:first,category,label:'Sunder Nursery',period:'day',selection:{id:1,quantity:14,fx:1}},{id:second,category,label:'Other admission',period:'day',selection:{id:1,quantity:14,fx:1}},{id:lunch,category:meals.id,label:'Lunch',period:'day'},{id:dinner,category:meals.id,label:'Dinner',period:'evening'}]}];
  const preview=await call('/programme-preview/service-offers',{project:seed,card_details:details,element_key:'tour:item:'+first});assert.equal(preview.status,200,JSON.stringify(preview.data));assert.equal(preview.data[0].total,28);
  const id=randomUUID();const save=revision=>call('/calculation',{save_draft:true,draft_step:2,project_id:id,revision,project:{...seed,days:[{city:'Delhi',daytime:'Sunder Nursery visit',evening:''}]},card_details:details});
  const saved=await save(0);assert.equal(saved.status,200,JSON.stringify(saved.data));
  let loaded=(await call('/'+id)).data;assert.equal(loaded.requests.length,4);assert.equal(loaded.calculation.supplier_net,56);assert.equal(loaded.calculation.missing.length,2);assert.equal(loaded.sourcing_context.programDays[0].services.length,4);
  assert.equal((await save(loaded.revision)).status,200);loaded=(await call('/'+id)).data;assert.equal(loaded.requests.length,4);assert.equal(loaded.calculation.supplier_net,56);
  const card=(await db.query('SELECT details FROM services WHERE id=$1',[saved.data.service_id])).rows[0];assert.equal(card.details.programDays[0].services.length,4);
  details.programDays[0].services=details.programDays[0].services.filter(s=>s.id!==second);assert.equal((await save(loaded.revision)).status,200);loaded=(await call('/'+id)).data;assert.equal(loaded.calculation.supplier_net,28);assert.equal(loaded.requests.length,4,'Removed quote retained as history');

  const legacy=(await call('/',seed)).data,legacyDetails={startDate:'2027-02-12',endDate:'2027-02-13'};
  const legacyItem=(await call('/request-plan',{project:seed,card_details:legacyDetails})).data.find(x=>x.kind==='entry_fees');
  const originalTerms='Existing supplier conditions: all original payment and cancellation clauses remain unchanged.';
  const existingQuote=await call('/'+legacy.id+'/manual-quote',{new_item_id:randomUUID(),item_label:'Legacy Sunder Nursery',item_period:'day',element_key:legacyItem.key,card_details:legacyDetails,revision:legacy.revision,currency:'USD',supplier_name:'Original supplier',net_price:7,price_basis:'person',valid_until:'2027-01-31',terms:originalTerms,confirmed:true,include_in_calculation:true});assert.equal(existingQuote.status,201);
  const legacyCurrent=(await call('/'+legacy.id)).data;
  const newDetails={...legacyDetails,programDays:[{location:'Delhi',items:['Visit'],services:[{id:randomUUID(),category,label:'Additional admission',period:'day'}]}]};
  const preserved=await call('/calculation',{save_draft:true,project_id:legacy.id,revision:legacyCurrent.revision,project:seed,card_details:newDetails});assert.equal(preserved.status,200,JSON.stringify(preserved.data));
  const legacyReload=(await call('/'+legacy.id)).data,old=legacyReload.requests.find(x=>x.id===existingQuote.data.id);
  assert.equal(old.terms,originalTerms);assert.equal(old.selected,true);assert.notEqual(old.cost_included,false);assert.equal(Number(old.net_price),7);assert.equal(legacyReload.calculation.supplier_net,98);assert.equal(legacyReload.calculation.missing.length,1);

 }finally{await new Promise(r=>server.close(r));await db.close();}
});
