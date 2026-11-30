const test=require('node:test'),assert=require('node:assert/strict');
const {requirementFor,supplierMatches,validateAuthorServiceProfile}=require('../utils/authorTourSupplierMatching');
const {AUTHOR_SUPPLIER_SERVICES}=require('../utils/providerServiceCatalog');
const category=label=>AUTHOR_SUPPLIER_SERVICES.find(s=>s.label===label).id;
const offering=(label,city='delhi',active=true)=>({category:category(label),is_active:active,details:{city_slug:city}});
const provider=(offerings,location=['Delhi','Agra'])=>({location,offerings});
const req=(values=['Услуги гида'],city='Delhi',kind='guide')=>requirementFor({kind,context:{city,selected_values:values}},{country:'India'});
test('matching requires explicit profile geography AND active service capability',()=>{
 const r=req();assert.equal(supplierMatches(provider([offering('Услуги гида')]),r),true);
 for(const p of [provider([offering('Услуги гида')],['Tashkent']),provider([],['Delhi']),provider([offering('Услуги гида')],[]),provider([offering('Услуги гида','delhi',false)]),provider([offering('Отель')]),provider([offering('Услуги гида','agra')])])assert.equal(supplierMatches(p,r),false);
 assert.equal(supplierMatches({location:['Delhi'],offerings:[{category:'city_tour_guide',details:{}}]},r),true);
});
test('aliases, arrival city, route endpoints and whole-tour extras use service locations',()=>{
 assert.deepEqual(req(undefined,'Tashkent-Delhi').places,['delhi']);
 assert.equal(supplierMatches(provider([offering('Услуги гида')],['New Delhi']),req()),true);
 const route=req(['Автобус'],'Delhi-Agra','transport');assert.deepEqual(route.places,['delhi','agra']);
 assert.equal(supplierMatches(provider([offering('Автобус')]),route),false);
 assert.equal(supplierMatches(provider([offering('Автобус'),offering('Автобус','agra')]),route),true);
 const whole=requirementFor({kind:'guide',context:{city:'Delhi',day_numbers:[1,2],selected_values:['Услуги гида']}},{country:'India',days:[{city:'Delhi'},{city:'Agra'}]});assert.deepEqual(whole.places,['delhi','agra']);
 assert.equal(supplierMatches(provider([offering('Услуги гида')]),whole),false);
});
test('all selected values are covered, hotel alternatives and custom declarations remain specific',()=>{
 assert.equal(supplierMatches(provider([offering('Услуги гида')]),req(['Услуги гида','Переводчик'])),false);
 assert.equal(supplierMatches(provider([offering('Услуги гида'),offering('Переводчик')]),req(['Услуги гида','Переводчик'])),true);
 assert.equal(supplierMatches(provider([{category:'author_custom',details:{city_slug:'delhi',author_value_name:'Private ceremony'}}]),req(['Private ceremony'],'Delhi','extras')),true);
 assert.equal(supplierMatches(provider([{category:'author_custom',details:{city_slug:'delhi',author_value_name:'Other'}}]),req(['Private ceremony'],'Delhi','extras')),false);
});
test('catalog covers every Value item and registrations require an explicit profile city',()=>{
 for(const group of require('../config/authorTourInclusions.json'))for(const label of group.items)assert.ok(AUTHOR_SUPPLIER_SERVICES.some(s=>s.label===label),label);
 assert.equal(validateAuthorServiceProfile({location:['Delhi']},category('Отель'),{city_slug:'delhi'}),null);
 assert.ok(validateAuthorServiceProfile({location:['Tashkent']},category('Отель'),{city_slug:'delhi'}));
});
test('real HTTP search and assignment reject wrong regions or services',{skip:process.env.AUTHOR_TOUR_TEST_DB!=='1'},async()=>{
 const {PGlite}=require('@electric-sql/pglite'),express=require('express'),db=new PGlite();
 await db.exec(`CREATE TABLE services(id BIGSERIAL PRIMARY KEY);CREATE TABLE providers(id BIGINT PRIMARY KEY,name TEXT,type TEXT,location TEXT[],city_slugs TEXT[]);CREATE TABLE provider_services(id BIGSERIAL PRIMARY KEY,provider_id BIGINT,category TEXT,is_active BOOLEAN,details JSONB);INSERT INTO providers VALUES(1,'Owner','agent',ARRAY['Delhi'],ARRAY['delhi']),(2,'Bek India','agent',ARRAY['Delhi'],ARRAY['delhi']),(3,'Bek Uzbekistan','agent',ARRAY['Tashkent'],ARRAY['tashkent']),(4,'Bek Hotels','agent',ARRAY['Delhi'],ARRAY['delhi']);`);
 for(const [id,label,city] of [[2,'Услуги гида','delhi'],[3,'Услуги гида','tashkent'],[4,'Отель','delhi']])await db.query('INSERT INTO provider_services(provider_id,category,is_active,details)VALUES($1,$2,true,$3)',[id,category(label),JSON.stringify({city_slug:city})]);
 const pool={query:async(sql,args)=>{if(!args&&/CREATE TABLE|ALTER TABLE|CREATE INDEX/.test(sql)){await db.exec(sql);return{rows:[],rowCount:0};}const r=await db.query(sql,args);return{...r,rowCount:r.affectedRows||r.rows.length};}};pool.connect=async()=>({...pool,release(){}});
 const app=express();app.use(express.json());app.use(require('../routes/authorTourProjectRoutes').createAuthorTourRouter({pool,authenticate:(req,res,next)=>{req.user={id:1,role:'provider'};next();}}));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const call=async(path,body)=>{const r=await fetch(`http://127.0.0.1:${server.address().port}`+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return{status:r.status,data:await r.json()};};
 try{const project={title:'India',country:'India',currency:'USD',pax:14,days:[{city:'Delhi',daytime:'Gardens',evening:'Dinner'}],included:'Услуги гида'},plan=(await call('/request-plan',{project})).data,keys=[plan[0].key];
 assert.deepEqual((await call('/supplier-matches',{project,keys,q:'Bek'})).data.map(p=>p.id),[2]);
 assert.deepEqual((await call('/supplier-matches',{project,keys,provider_id:3})).data,[]);
 const bad=await call('/sourcing-requests',{project,revision:0,project_id:require('crypto').randomUUID(),assignments:[{key:keys[0],supplier_provider_id:3}]});assert.equal(bad.status,400);
 assert.equal((await db.query('SELECT COUNT(*) AS n FROM author_tour_projects')).rows[0].n,0);
 await db.exec('UPDATE provider_services SET is_active=false WHERE provider_id=2');assert.deepEqual((await call('/supplier-matches',{project,keys,q:'Bek'})).data,[]);
 }finally{await new Promise(r=>server.close(r));await db.close();}
});

test('Value groups classify transfers before hotel words and supplementary transport cannot cover a route',()=>{const {kindOf}=require('../utils/authorTourRequestPlan');for(const [value,expected] of [['Трансфер аэропорт → отель','transport'],['Вилла','hotel'],['Полупансион (HB)','meals'],['Треккинг','activities'],['Шоу / мероприятия','excursions']])assert.equal(kindOf(value),expected);const route=req(['Транспорт по маршруту тура'],'Delhi','transport');for(const category of ['extra_waiting','meet_with_sign','airport_to_hotel_transfer'])assert.equal(supplierMatches(provider([{category,details:{city_slug:'delhi'}}]),route),false);});
