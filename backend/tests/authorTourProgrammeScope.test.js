const test=require('node:test'),assert=require('node:assert/strict');
const {buildRequestPlan}=require('../utils/authorTourRequestPlan');
const {calculateProject}=require('../utils/authorTourProject');
function tour(){return {title:'Seven stories',pax:14,currency:'USD',own_cost:0,reserve_cost:0,markup_type:'percent',markup_value:10,included:'Отель\nПолный пансион (FB)\nТрансфер отель → аэропорт\nТрансфер аэропорт → отель\nМеждугородние переезды\nТранспорт по городу\nУслуги гида\nВходные билеты\nВидеограф\nФотограф\nСтраховка\nВиза\nHalal питание\nШоу / мероприятия\nМастер-классы',days:[
 {city:'Tashkent-Delhi',daytime:'Arrival at airport. Transfer, light lunch. Walk Lodhi Garden.',evening:'Welcome dinner Indian Accent'},
 {city:'Delhi',daytime:'Visit Humayun’s Tomb and Sunder Nursery. Lunch, photographs.',evening:'Private Bollywood evening at Haveli Dharampura. Choreographer, dance and dinner Lakhori.'},
 {city:'Delhi-Agra',daytime:'Drive to Agra. Mustard fields photo shoot, lunch Mughal Pavilion.',evening:'Visit Mehtab Bagh and photographs. Dinner Peshawri.'},
 {city:'Agra-Delhi',daytime:'Visit Taj Mahal, photographs, breakfast, lunch and return to Delhi.',evening:'Valentine dinner Sevilla.'},
 {city:'Delhi-Tashkent',daytime:'Hotel breakfast. Airport transfer and flight.',evening:'At home look through your photographs and remember your first glimpse of the Taj Mahal. Free personal time; no organised dinner.'}
 ]};}
test('programme scope excludes replicated services on departure/free days without changing keys',()=>{
 const p=tour(),plan=buildRequestPlan(p),required=plan.filter(x=>x.selected);
 assert.ok(!required.some(x=>x.kind==='entry_fees'&&[1,5].includes(x.day_number)));
 assert.deepEqual(required.filter(x=>x.kind==='photo').map(x=>x.day_number),[2,3,4,2,3,4]);
 assert.deepEqual(required.filter(x=>x.kind==='guide').map(x=>x.day_number),[1,2,3,4]);
 assert.ok(!required.some(x=>/Halal|Мастер-классы/.test(x.title)));
 assert.deepEqual(required.filter(x=>/Шоу/.test(x.title)).map(x=>x.day_number),[2]);
 assert.deepEqual(required.filter(x=>/Междугород/.test(x.title)).map(x=>x.day_number),[3,4]);
 assert.deepEqual(required.filter(x=>/Транспорт по городу/.test(x.title)).map(x=>x.day_number),[1,2,3,4]);
 for(const lang of ['en','uz'])assert.deepEqual(buildRequestPlan(p,{requestLanguage:lang}).filter(x=>x.selected).map(x=>x.key),required.map(x=>x.key));
});
test('conditional meals and alternatives stay saved but do not block calculation; chosen prices survive',()=>{
 const p=tour(),base=buildRequestPlan(p),meal=base.find(x=>x.kind==='meals'&&x.day_number===5),entry=base.find(x=>x.kind==='entry_fees'&&x.day_number===2);
 p.component_items=[{key:meal.key,parent_key:meal.key,label:'M10 — Breakfast boxes, только при необходимости',period:'day',draft_quote:{supplier_name:'DMC',terms:'Keep these conditions'}},{key:'tour:item:alternative',parent_key:meal.key,label:'OPTION — The Conservatory (альтернатива)',period:'evening'}];
 const plan=buildRequestPlan(p);assert.equal(plan.find(x=>x.key===meal.key).applicability,'optional');assert.equal(plan.find(x=>x.key===meal.key).draft_quote.terms,'Keep these conditions');
 const row={component_key:entry.key,title:'Humayun',request_context:{source:'tour_elements'},selected:true,cost_included:true,status:'quoted',confirmed:true,net_price:7,price_basis:'person',valid_until:'2099-01-01',terms:'Original terms'};
 const ghost=base.find(x=>x.kind==='entry_fees'&&x.day_number===5);
 const c=calculateProject(p,[row,{...row,component_key:ghost.key,selected:false,net_price:null}]);
 assert.equal(c.supplier_net,98);assert.ok(!c.missing.includes(meal.key));assert.ok(!c.missing.includes('tour:item:alternative'));assert.ok(!c.missing.includes(ghost.key));assert.equal(row.terms,'Original terms');
 const preserved=calculateProject(p,[row,{...row,component_key:ghost.key,net_price:2}]);assert.equal(preserved.supplier_net,126,'Never discard a saved selected price when classifying templates');
});
