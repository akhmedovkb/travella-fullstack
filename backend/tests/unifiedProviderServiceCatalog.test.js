const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const aliases=require('../config/providerServiceAliases.json'),groups=require('../config/authorTourSupplierCatalog.json');
const rules=require('../config/supplierRules.json');
const retired=new Set([...Object.values(rules.traits),...rules.transportOptions]);
function catalog(){const module={exports:{}};let source=fs.readFileSync(require('node:path').join(__dirname,'../../frontend/src/config/providerServiceCatalog.js'),'utf8').replace(/^import .*;\r?\n/gm,'').replace(/export const /g,'const ').replace(/export function /g,'function ');source+='\nmodule.exports={canonicalServiceCategory,unifiedProviderServiceGroups,UNIFIED_PROVIDER_SERVICE_GROUPS,GUIDE_SERVICE_GROUPS,TRANSPORT_SERVICE_GROUPS,HOTEL_SERVICE_GROUPS};';vm.runInNewContext(source,{module,rules,AUTHOR_SUPPLIER_GROUPS:groups,SERVICE_ALIASES:aliases,HOTEL_SERVICE_CATEGORIES:require("../config/hotelServiceCategories.json")});return module.exports;}
test('one catalogue contains each canonical service exactly once and keeps legacy options out of new offers',()=>{const c=catalog(),unified=c.unifiedProviderServiceGroups('agent'),ids=unified.flatMap(g=>g.services.map(s=>s.id));assert.equal(ids.length,new Set(ids).size);for(const old of [...groups,...c.GUIDE_SERVICE_GROUPS,...c.TRANSPORT_SERVICE_GROUPS].flatMap(g=>g.services)){const key=c.canonicalServiceCategory(old.id);assert.equal(ids.includes(key),!retired.has(key),old.id);}for(const g of unified){assert.ok(!/авторск|author tours/i.test(g.label));assert.ok(g.labels.ru&&g.labels.en&&g.labels.uz);}assert.equal(unified.filter(g=>/Транспорт/.test(g.label)).length,1);assert.equal(unified.filter(g=>/Гиды/.test(g.label)).length,1);});
test('legacy and author-tour categories share a catalogue option without mutating original data',()=>{const before=JSON.stringify(groups),c=catalog();for(const [old,canonical] of Object.entries(aliases)){assert.equal(c.canonicalServiceCategory(old),canonical);assert.equal(c.UNIFIED_PROVIDER_SERVICE_GROUPS.filter(g=>g.services.some(s=>s.id===canonical)).length,retired.has(canonical)?0:1);}assert.equal(JSON.stringify(groups),before);});
test('canonical options remain permitted for existing supplier account types',()=>{const c=catalog(),{isProviderServiceCategoryAllowed}=require('../utils/providerServiceCatalog');for(const type of ['agent','guide','transport','hotel','restaurant','media','activity'])for(const group of c.unifiedProviderServiceGroups(type))for(const service of group.services)assert.ok(isProviderServiceCategoryAllowed(type,service.id),`${type}: ${service.id}`);});
test('matching recognises local-guide aliases in both old and unified services',()=>{const {serviceSupports}=require('../utils/authorTourSupplierMatching');for(const category of ['author_aae1b977b5bc','author_7f974ae1c566'])for(const value of ['Услуги гида','Локальный гид'])assert.equal(serviceSupports({category},value,'guide'),true);for(const category of ['translation','author_bcd9cc74471b'])assert.equal(serviceSupports({category},'Переводчик','guide'),true);});

test('restaurant frontend exposes only the meals group',()=>{const items=catalog().unifiedProviderServiceGroups('restaurant');assert.equal(items.length,1);assert.equal(items[0].id,'catalog_meals');assert.ok(items[0].services.length>0);});

test('hotel catalogue contains no unrelated categories and matches backend allowlist',()=>{
 const c=catalog(),actual=c.unifiedProviderServiceGroups('hotel'),ids=actual.flatMap(g=>g.services.map(s=>s.id));
 const expected=[...new Set(require('../config/hotelServiceCategories.json').map(c.canonicalServiceCategory))];
 assert.deepEqual([...ids].sort(),expected.sort());
 for(const id of ['catalog_guides','catalog_tickets','catalog_excursions','catalog_media'])assert.ok(!actual.some(g=>g.id===id));
});
test('Marketplace and Tour Builder match for specialist roles, including all restaurant meals',()=>{
 const {marketplaceAllowed}=require('../utils/marketplaceAccess');
 const products=require('../config/marketplaceCategories.json');
 const c=catalog();
 const module={exports:{}};
 const source=fs.readFileSync(require('node:path').join(__dirname,'../../frontend/src/config/marketplaceProducts.js'),'utf8')
   .replace(/^import .*;\r?\n/gm,'').replace(/export function /g,'function ');
 vm.runInNewContext(source+'\nmodule.exports=marketplaceGroups;', {module, products, unifiedProviderServiceGroups:c.unifiedProviderServiceGroups, HOTEL_SERVICE_GROUPS:c.HOTEL_SERVICE_GROUPS, TRANSPORT_SERVICE_GROUPS:c.TRANSPORT_SERVICE_GROUPS});
 const roles=['agent','tour_agent','hotel','transport','restaurant','guide','media','activity','client','unknown'];
 const ids=role=>Array.from(module.exports(role).flatMap(g=>g.services.map(s=>s.id)));
 const all=new Set([...roles.flatMap(ids),'event_coordinator','translation','unknown','author_tour','hotel_room','refused_tour','__proto__']);
 for(const role of roles){
   const services=ids(role);
   assert.equal(services.length,new Set(services).size);
   for(const id of all)assert.equal(marketplaceAllowed(role,id),services.includes(id),role+' '+id);
 }
 assert.deepEqual(ids('guide'),['city_tour_guide','city_tour_guide_with_transport']);
 assert.deepEqual(ids('hotel'),['hotel_room','hotel_transfer','hall_rent']);
 assert.equal(ids('transport').length,19);
 assert.equal(ids('restaurant').length,14);
 assert.equal(ids('activity').length,18);
 assert.equal(ids('media').length,2);
 for(const role of ['agent','tour_agent']) {
   for(const id of ['refused_tour','airport_to_hotel_transfer','city_tour_guide','hotel_room']) assert.ok(ids(role).includes(id),role+' '+id);
   assert.ok(!ids(role).includes('extra_waiting'));
 }
 assert.equal(ids('client').length,0);
});
test('hotel management checks the current profile, including when opening direct URLs',async()=>{
 const {requireAccommodation}=require('../utils/marketplaceAccess');
 for(const type of ['hotel','agent','guide','transport','restaurant',null]){
   const guard=requireAccommodation({query:async()=>({rows:[{type}]})});
   let code=0;
   await guard({user:{id:9,role:'provider',type:'hotel'}},{status(c){code=c;return this;},json(){}},()=>{code=200;});
   assert.equal(code,['hotel','agent'].includes(type)?200:403);
 }
});
