const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('supplier identity migration preserves old services and permits distinct named meal options',{skip:process.env.AUTHOR_TOUR_TEST_DB!=='1'},async()=>{
 const {PGlite}=require('@electric-sql/pglite'),db=new PGlite();
 await db.exec(`CREATE TABLE provider_services(id BIGSERIAL PRIMARY KEY,provider_id BIGINT,category TEXT,details JSONB,vehicle_model TEXT);INSERT INTO provider_services(provider_id,category,details) VALUES(1,'author_meals','{"city_slug":"delhi"}');CREATE UNIQUE INDEX ux_provider_services_business_identity ON provider_services(provider_id,category,(details->>'city_slug'),(CASE WHEN category='author_custom' THEN details->>'author_value_name' ELSE '' END));`);
 const pool={query:async(sql,args)=>{const r=await db.query(sql,args);return{...r,rowCount:r.affectedRows||r.rows.length};}};
 const source=fs.readFileSync(require.resolve('../scripts/ensure-provider-service-identity'),'utf8'),module={exports:{}};
 vm.runInNewContext(source.slice(0,source.indexOf('\nmain()'))+'\nmodule.exports={main};',{module,require:id=>{if(id==='../db')return pool;throw Error(id);},console});
 try{await module.exports.main();for(const name of ['Lunch A','Dinner B'])await db.query('INSERT INTO provider_services(provider_id,category,details) VALUES(1,\'author_meals\',$1)',[JSON.stringify({city_slug:'delhi',service_name:name})]);assert.equal((await db.query('SELECT COUNT(*) AS n FROM provider_services')).rows[0].n,3);await assert.rejects(db.query('INSERT INTO provider_services(provider_id,category,details) VALUES(1,\'author_meals\',$1)',[JSON.stringify({city_slug:'delhi',service_name:'Lunch A'})]));}finally{await db.close();}
});
