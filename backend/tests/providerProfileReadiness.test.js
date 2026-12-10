const test = require('node:test');
const assert = require('node:assert/strict');
const { providerProfileReadiness, createRequireServiceProfile } = require('../utils/providerProfileReadiness');
const complete = { name:'Supplier',email:'test@example.com',phone:'+998901234567',address:'Tashkent',location:['Tashkent'],languages:['ru','en'] };
test('all supplier roles require contacts, service geography and languages',()=>{
  for(const type of ['agent','guide','transport','hotel','restaurant']) {
    assert.equal(providerProfileReadiness({...complete,type}).ready,true);
    for(const field of Object.keys(complete)) assert.deepEqual(providerProfileReadiness({...complete,type,[field]:null}).missing,[field]);
  }
});
test('empty lists and invalid contact data cannot satisfy profile readiness',()=>{
  assert.equal(providerProfileReadiness({...complete,location:['  '],city_slugs:['tashkent']}).ready,false);
  assert.equal(providerProfileReadiness({...complete,languages:['  ','invalid']}).ready,false);
  assert.equal(providerProfileReadiness({...complete,phone:'abc',email:'invalid'}).ready,false);
  assert.equal(providerProfileReadiness({...complete,location:'["Tashkent"]',languages:'["ru"]'}).ready,true);
});
test('service writes are blocked with actionable missing fields; reads and deletes are preserved',async()=>{
  const profile={...complete,location:[],languages:[]};
  const pool={query:async()=>({rows:[profile]})};
  const guard=createRequireServiceProfile(pool);let code,body,passed=false;
  const res={status:c=>(code=c,res),json:b=>(body=b)};
  await guard({method:'POST',user:{id:1}},res,()=>{passed=true;});
  assert.equal(code,409);assert.equal(body.code,'provider_profile_incomplete');assert.deepEqual(body.missing,['location','languages']);assert.equal(passed,false);
  for(const method of ['GET','DELETE']){passed=false;await guard({method,user:{id:1}},res,()=>{passed=true;});assert.equal(passed,true);}
  Object.assign(profile,complete);passed=false;
  await guard({method:'PATCH',user:{id:1}},res,()=>{passed=true;});assert.equal(passed,true);
});
