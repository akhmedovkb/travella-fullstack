const test=require('node:test');
const assert=require('node:assert/strict');
const {retailPlan,agentNet}=require('../utils/tourRetail');
const {calculateProject,normalizeProject}=require('../utils/authorTourProject');
test('normal pricing and browser agree, including rounded commissions and zero rates',async()=>{
  const ui=await import('../../frontend/src/utils/tourRetail.mjs');
  for(const currency of ['UZS','USD','INR','EUR']){
    for(const [cost,pax,markup,fee] of [[60370000,14,10,7],[1000,3,0,0],[347.38,4,12.5,7.25],[0.99,3,0,50],[17,5,10,99.99]]){
      const q=retailPlan(cost,pax,markup,fee,currency);
      assert.deepEqual(ui.retailPlan(cost,pax,markup,fee,currency),q);
      assert.equal(agentNet(q.salePerPerson,fee,currency),q.agentPerPerson);
      assert.ok(q.grossProfit+1e-8>=cost*markup/100);
      assert.ok(Math.abs(q.saleTotal-pax*q.salePerPerson)<1e-6);
    }
  }
});
test('ordinary projects preserve legacy percent and fixed pricing unless explicitly enabled',()=>{
  const raw={title:'Test',currency:'UZS',pax:14,days:[],own_cost:60370000,markup_value:10};
  const calc=patch=>calculateProject(normalizeProject({...raw,...patch}));
  assert.equal(calc({}).gross,66407000);
  assert.equal(calc({markup_type:'fixed'}).gross,60370010);
  assert.equal(calc({commission_pct:7}).pricing.grossProfit,6037012);
  assert.equal(calc({commission_pct:7}).gross,71405390);
  for(const commission_pct of [-1,100,'',NaN,7.555])assert.throws(()=>calc({commission_pct}));
});
