const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../../frontend/src/utils/supplierExperience.js'),'utf8').replace(/export function /g,'function ');
const context={module:{exports:{}}};vm.runInNewContext(source+'\nmodule.exports={profileProgress,tariffStatus,calculationRows,cityIdentity};',context);
const {profileProgress,tariffStatus,calculationRows}=context.module.exports;
test('required UI progress matches the backend gate across supplier roles',()=>{
  const ready={name:'Supplier',email:'supplier@example.com',phone:'+998901234567',address:'Tashkent',location:['Tashkent'],languages:['ru']};
  const backend=require('../utils/providerProfileReadiness').providerProfileReadiness;
  for(const type of ['agent','guide','transport','hotel','restaurant'])for(const field of [null,...Object.keys(ready)]){
    const p={...ready,type,...(field?{[field]:null}:{})};assert.equal(profileProgress(p).ready,backend(p).ready);assert.equal(JSON.stringify(profileProgress(p).missing),JSON.stringify(backend(p).missing));
  }
});
test('tariff status separates expiry, on-request quotes, missing locations and missing price',()=>{
  const rate={is_active:true,price:20,details:{city:'Tashkent'}};
  assert.equal(tariffStatus(rate,'2026-12-10'),'active');
  assert.equal(tariffStatus({...rate,is_active:false}),'paused');
  assert.equal(tariffStatus({...rate,details:{city:'Tashkent',quote_valid_until:'2026-12-09'}},'2026-12-10'),'expired');
  assert.equal(tariffStatus({...rate,price:0}),'unpriced');
  assert.equal(tariffStatus({...rate,details:{}}),'incomplete');
  assert.equal(tariffStatus({...rate,price:0,details:{city:'Tashkent',price_on_request:true}}),'on_request');
});
test('day/category displays count a selected bundle once and omit alternatives and covered charges',()=>{
  const project={component_items:[{key:'package',day_numbers:[2,3,4],coverage_keys:['package','photo-day2','photo-day3']}],requests:[
    {id:1,component_key:'package',selected:true,net_price:1000,price_basis:'group'},
    {id:2,component_key:'photo-day2',selected:true,net_price:500},
    {id:3,component_key:'package',selected:false,net_price:1500},
    {id:4,component_key:'lunch',day_number:2,selected:true,net_price:10,price_basis:'person'},
    {id:5,component_key:'obsolete',selected:true,request_context:{obsolete:true},net_price:800},
  ],calculation:{missing_details:[{key:'photo-day3'},{key:'dinner',day_number:2}]}};
  const model=calculationRows(project);assert.equal(model.chosen.length,2);assert.equal(model.missing.length,1);assert.equal(model.dayFor(model.chosen[0]),'package');assert.equal(model.dayFor(model.chosen[1]),'2');
  assert.equal(model.chosen.reduce((sum,row)=>sum+row.net_price*(row.price_basis==='person'?14:1),0),1140);
  assert.equal(project.requests.length,5);assert.equal(project.component_items[0].coverage_keys.length,3);
});

test('localised city aliases share the existing canonical service location',()=>{const {cityIdentity}=context.module.exports;for(const name of ['New Delhi','Дели','Delhi','Нью-Дели'])assert.equal(cityIdentity(name),'delhi');for(const name of ['Tashkent','Ташкент','Toshkent'])assert.equal(cityIdentity(name),'tashkent');});
