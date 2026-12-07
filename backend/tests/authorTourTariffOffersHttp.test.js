const test=require('node:test'),assert=require('node:assert/strict');
const {AUTHOR_SUPPLIER_SERVICES}=require('../utils/providerServiceCatalog');
test('HTTP supplier tariff lookup, selection and reload preserve a separate 28 USD component',{skip:process.env.AUTHOR_TOUR_TEST_DB!=='1'},async()=>{
 const {PGlite}=require('@electric-sql/pglite'),express=require('express'),db=new PGlite();
 await db.exec(`CREATE TABLE services(id BIGSERIAL PRIMARY KEY); CREATE TABLE providers(id BIGINT PRIMARY KEY,name TEXT,type TEXT,location TEXT[],city_slugs TEXT[]); CREATE TABLE provider_services(id BIGSERIAL PRIMARY KEY,provider_id BIGINT,category TEXT,title TEXT,price NUMERIC,currency TEXT,is_active BOOLEAN,details JSONB); INSERT INTO providers VALUES(1,'Owner','agent',ARRAY['Delhi'],ARRAY['delhi']),(2,'India DMC','agent',ARRAY['Delhi'],ARRAY['delhi']),(3,'Uzbek DMC','agent',ARRAY['Tashkent'],ARRAY['tashkent']);`);
 const category=AUTHOR_SUPPLIER_SERVICES.find(s=>s.label==='Входные билеты').id;
 for(const id of [2,3])await db.query('INSERT INTO provider_services(provider_id,category,title,price,currency,is_active,details)VALUES($1,$2,$3,2,\'USD\',true,$4)',[id,category,'Sunder Nursery',JSON.stringify({city_slug:'delhi',price_unit:'person',is_net:true,taxes_included:true,quote_valid_until:'2027-01-31',rate_terms:'Admission only, all taxes included. Refundable up to 48 hours.'})]);
 const pool={query:async(sql,args)=>{if(!args&&/CREATE TABLE|ALTER TABLE|CREATE INDEX/.test(sql)){await db.exec(sql);return{rows:[],rowCount:0};}const r=await db.query(sql,args);return{...r,rowCount:r.affectedRows||r.rows.length};}};pool.connect=async()=>({...pool,release(){}});
 const app=express();app.use(express.json());app.use(require('../routes/authorTourProjectRoutes').createAuthorTourRouter({pool,authenticate:(req,res,next)=>{req.user={id:Number(req.headers['x-user']||1),role:'provider'};next();}}));app.use((e,req,res,next)=>res.status(e.status||500).json({message:e.message}));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const call=async(path,body,user=1)=>{const r=await fetch(`http://127.0.0.1:${server.address().port}`+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','x-user':String(user)},...(body?{body:JSON.stringify(body)}:{})});return{status:r.status,data:await r.json()};};
 try{
  const seed={title:'India',country:'India',currency:'USD',pax:14,days:[{city:'Delhi',daytime:'Sunder Nursery visit',evening:'Dinner'}],included:'Входные билеты'};
  const details={startDate:'2027-02-12',endDate:'2027-02-13'};
  const p=(await call('/',seed)).data,plan=(await call('/request-plan',{project:seed,card_details:details})).data,item=plan[0];
  const result=await call('/'+p.id+'/service-offers',{project:seed,card_details:details,element_key:item.key});assert.equal(result.status,200);assert.equal(result.data.length,1);assert.equal(result.data[0].provider_id,2);assert.equal(result.data[0].total,28);
  assert.equal((await call('/'+p.id+'/service-offers',{project:seed,card_details:details,element_key:item.key},3)).status,404);
  const offer=result.data[0];const saved=await call('/'+p.id+'/manual-quote',{element_key:item.key,card_details:details,revision:p.revision,currency:'USD',supplier_name:'India DMC · Sunder Nursery',net_price:offer.total,price_basis:'group',valid_until:offer.valid_until,terms:offer.terms,confirmed:true,include_in_calculation:true});assert.equal(saved.status,201,JSON.stringify(saved.data));
  const loaded=(await call('/'+p.id)).data;assert.equal(loaded.requests.length,1);assert.equal(Number(loaded.requests[0].net_price),28);assert.equal(loaded.requests[0].component_key,item.key);assert.equal(loaded.calculation.supplier_net,28);
 }finally{await new Promise(r=>server.close(r));await db.close();}
});
