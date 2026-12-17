const {test}=require('node:test');
const assert=require('node:assert/strict');
const {validOptions,optionsWhere,validateServiceOptions}=require('../utils/serviceOptions');
const {marketplaceAllowed}=require('../utils/marketplaceAccess');
const {isProviderServiceCategoryAllowed:allowed}=require('../utils/providerServiceCatalog');
const rules=require('../config/supplierRules.json');
test('new roles and legacy options have explicit scope on each sales channel',()=>{
  for (const id of rules.agentTravel) {
    assert.equal(allowed('agent',id),true);
    assert.equal(allowed('transport',id),false);
    assert.equal(marketplaceAllowed('transport',id),false);
  }
  for(const check of [marketplaceAllowed,allowed]) {
    for(const id of rules.rides) {
      assert.equal(check('activity',id),true);
      assert.equal(check('transport',id),false);
      assert.equal(check('media',id),false);
    }
    for(const id of rules.hotelMeals) assert.equal(check('restaurant',id),false);
    for(const id of ['author_banquet','author_romantic_dinner','author_group_menu','author_catering','author_private_area']){
      assert.equal(check('restaurant',id),true);
      assert.equal(check('media',id),false);
    }
    assert.equal(check('hotel','hall_rent'),true);
    assert.equal(check('transport','driver_hire'),true);
    for(const id of [...rules.transportOptions,...Object.values(rules.traits)])assert.equal(check('transport',id),false);
  }
});
test('filter values are bound and zero fees remain searchable',()=>{
 const params=[12],where=optionsWhere({traits:'halal,vegan,halal',vehicle:'bus',duration:'half_day',extras:'sign'},params);
 assert.deepEqual(params,[12,'halal','vegan','bus','half_day','sign']);
 assert.equal(where.length,5);
 assert.deepEqual(optionsWhere({traits:'__proto__',vehicle:'bad',extras:'?'},[]),[]);
 assert.equal(validOptions({vehicle:'minivan',duration:'half_day',traits:{halal:0,pets:3.5},extras:['sign']}),true);
 assert.equal(validOptions(undefined),true);
 for (const invalid of [{traits:{pets:-1}},{traits:{vegan:'1'}},{traits:{unknown:0}},{extras:['x']},{vehicle:'test'},{duration:4}]) {
    assert.equal(validOptions(invalid),false);
    let code;
    validateServiceOptions({body:{items:[{details:{service_options:invalid}}]}},{status(n){code=n;return this},json(){}},()=>assert.fail());
    assert.equal(code,400);
 }
});
