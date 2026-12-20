const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { PGlite } = require('@electric-sql/pglite');

test('airport transfer matches city and supplier handle without exposing Telegram to guests', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE TABLE providers(id int,name text,type text,location text[],city_slugs text[],phone text,email text,photo text,languages text[],social text);
    CREATE TABLE provider_services(provider_id int,category text,price numeric,is_active boolean,details jsonb);
    CREATE TABLE bookings(id int,provider_id int,status text);
    CREATE TABLE booking_dates(booking_id int,date date);
    CREATE TABLE provider_blocked_dates(provider_id int,date date);
    INSERT INTO providers VALUES(1,'Test supplier','agent','{Naftalan}','{naftalan}',null,null,null,'{ru}','@Test_Agent');
    INSERT INTO provider_services VALUES(1,'airport_to_hotel_transfer',70,true,'{"city_slug":"Naftalan","seats":4}');
  `);
  const mod = {exports:{}};
  const deps = {'../db':db,'../utils/cities':require('../utils/cities'),
    '../utils/providerServiceCatalog':require('../utils/providerServiceCatalog'),
    jsonwebtoken:{verify:()=>({role:'provider',id:2})}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../controllers/providerController'),'utf8'),
    {module:mod,require:key=>deps[key] || {},console,process:{env:{JWT_SECRET:'test'}}});
  async function search(q, provider = true) {
    const req={headers:provider?{authorization:'Bearer test'}:{},query:{q,type:'transport',location:'Нафталан',date:'2026-12-27'}};
    let result;
    await mod.exports.availableProvidersPublic(req,{json:x=>{result=x.items;}});
    return result;
  }
  assert.equal((await search('@test_agent')).length,1);
  assert.equal((await search('Test_Agent')).length,1);
  assert.equal((await search('@TestXAgent')).length,0);
  assert.equal((await search('@test_agent',false)).length,0);
  assert.equal((await search('',false))[0].telegram,null);
  await db.exec("INSERT INTO provider_blocked_dates VALUES(1,'2026-12-27')");
  assert.equal((await search('@test_agent')).length,0);
});
