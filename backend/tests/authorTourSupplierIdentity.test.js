const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('supplier identity migration preserves old services and permits distinct named meal options',{skip:process.env.AUTHOR_TOUR_TEST_DB!=='1'},async()=>{
 const {PGlite} =require('@electric-sql/pglite'),db=new PGlite();
 await db.exec(`CREATE TABLE provider_services(id BIGSERIAL PRIMARY KEY,provider_id BIGINT,category TEXT,details JSONB,vehicle_model TEXT);INSERT INTO provider_services(provider_id,category,details) VALUES(1,'author_meals','{"city_slug":"delhi"}');CREATE UNIQUE INDEX ux_provider_services_business_identity ON provider_services(provider_id,category,(details->>'city_slug'),(CASE WHEN category='author_custom' THEN details->>'author_value_name' ELSE '' END));`);
 const pool={query:async(sql,args)=>{const r=await db.query(sql,args);return{...r,rowCount:r.affectedRows||r.rows.length};}};
 const source=fs.readFileSync(require.resolve('../scripts/ensure-provider-service-identity'),'utf8'),module={exports:{}};
 vm.runInNewContext(source.slice(0,source.indexOf('\nmain()'))+'\nmodule.exports={main};',{module,require:id=>{if(id==='../db')return pool;throw Error(id);},console});
 try{
  const {ensureAuthorSupplierCatalog}=require('../scripts/ensure-author-supplier-catalog');
  await db.exec(fs.readFileSync(require.resolve('../migrations/20261130_author_supplier_services.sql'),'utf8'));
  await assert.rejects(db.query("INSERT INTO provider_services(category) VALUES('driver_hire')"));
  await ensureAuthorSupplierCatalog(pool);
  await module.exports.main();
  const insert=(category,d={})=>db.query('INSERT INTO provider_services(provider_id,category,details) VALUES(2,$1,$2)',[category,JSON.stringify(d)]);
  for (const category of ['author_romantic_dinner','author_banquet','author_catering','author_group_menu','author_private_area','hall_rent']) await insert(category);
  const hire=duration=>insert('driver_hire',{service_options:{vehicle:'minivan',duration}});
  await hire('half_day');
  await hire('full_day');
  await assert.rejects(hire('full_day'), e=>e.code==='23505');
  await assert.rejects(insert('invalid_code'), e=>e.code==='23514');
  await ensureAuthorSupplierCatalog(pool);
  await module.exports.main();
  assert.equal((await db.query('SELECT COUNT(*) AS n FROM provider_services WHERE provider_id=2')).rows[0].n,8);
  for(const name of ['Lunch A','Dinner B'])await db.query('INSERT INTO provider_services(provider_id,category,details) VALUES(1,\'author_group_menu\',$1)',[JSON.stringify({city_slug:'delhi',service_name:name})]);assert.equal((await db.query('SELECT COUNT(*) AS n FROM provider_services WHERE provider_id=1')).rows[0].n,3);await assert.rejects(db.query('INSERT INTO provider_services(provider_id,category,details) VALUES(1,\'author_group_menu\',$1)',[JSON.stringify({city_slug:'delhi',service_name:'Lunch A'})]));}finally{await db.close();}
});
