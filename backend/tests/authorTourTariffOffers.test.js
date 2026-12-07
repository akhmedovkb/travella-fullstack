const test=require('node:test'),assert=require('node:assert/strict');
const {tariffOffer}=require('../utils/authorTourTariffOffers');
const {AUTHOR_SUPPLIER_SERVICES}=require('../utils/providerServiceCatalog');
const category=AUTHOR_SUPPLIER_SERVICES.find(s=>s.label==='Входные билеты').id;
const provider={id:2,name:'India DMC',location:['Delhi'],city_slugs:['delhi']};
const item={kind:'entry_fees',date:'2027-02-12',context:{city:'Delhi',start_date:'2027-02-12',end_date:'2027-02-12',selected_values:['Входные билеты']}};
const project={country:'India',pax:14};
const service={id:12,category,price:2,currency:'USD',is_active:true,details:{city_slug:'delhi',price_unit:'person',is_net:true,taxes_included:true,quote_valid_until:'2027-01-31',rate_terms:'Admission only; refundable until 48 hours before arrival.'}};
const offer=(s=service,p=provider,i=item)=>tariffOffer(p,s,i,project,{},'2026-12-07');
test('supplier admission at 2 USD per guest totals 28 USD for 14 without changing source',()=>{const before=JSON.stringify(service);assert.equal(offer().total,28);assert.equal(offer().can_use,true);assert.equal(JSON.stringify(service),before);});
test('wrong region, inactive service and insufficient capacity never appear',()=>{assert.equal(offer(service,{...provider,location:['Agra'],city_slugs:['agra']}),null);assert.equal(offer({...service,is_active:false}),null);assert.equal(offer({...service,details:{...service.details,max_guests:10}}),null);});
test('unconfirmed, expired and nonmatching seasonal prices require supplier confirmation',()=>{for(const [change,reason] of [[{taxes_included:false},'taxes_unconfirmed'],[{is_net:false},'net_unconfirmed'],[{quote_valid_until:'2026-12-01'},'expired'],[{price_unit:''},'unit_required'],[{price_on_request:true},'price_on_request'],[{rate_variants:[{valid_from:'2027-03-01',price:5}]},'rate_not_applicable']]){const result=offer({...service,details:{...service.details,...change}});assert.equal(result.can_use,false);assert.equal(result.reason,reason);}});
test('applicable seasonal rate replaces base price and room counts require explicit quantity',()=>{assert.equal(offer({...service,details:{...service.details,rate_variants:[{id:'feb',valid_from:'2027-02-01',valid_to:'2027-02-28',price:3}]}}).total,42);assert.equal(offer({...service,details:{...service.details,price_unit:'room_night'}}).quantity,null);});

test('every non-accommodation catalogue service can supply its matching tour component',()=>{for(const entry of AUTHOR_SUPPLIER_SERVICES.filter(s=>s.kind!=='hotel'&&s.id!=='author_custom')){const candidate={...service,category:entry.id};const component={...item,kind:entry.kind,context:{...item.context,kind:entry.kind,selected_values:[entry.label]}};const result=offer(candidate,provider,component);assert.ok(result,entry.label+' must match its catalogue tariff');assert.equal(result.total,28,entry.label);assert.equal(result.can_use,true,entry.label);}});
