const test=require('node:test');const assert=require('node:assert/strict');const {publicService,createSeoPublicServices}=require('../utils/seoPublicServices');
const row={id:123,title:'Public offer',category:'refused_tour',status:'published',moderation_status:'approved',details:{grossPrice:'4180',netPrice:'4010',phone:'secret',proof:['private'],startDate:'2099-12-01',endDate:'2099-12-08',hotel:'Hotel'},images:['https://example.com/photo.jpg'],updated_at:'2026-11-25'};
test('only approved current public offers',()=>{assert.ok(publicService(row));for(const patch of [{status:'draft'},{moderation_status:'pending'},{deleted_at:'2026-01-01'},{details:{...row.details,startDate:'2000-01-01'}},{details:{...row.details,expiration:'2000-01-01'}}])assert.equal(publicService({...row,...patch}),null);});
test('public field whitelist never includes colleague price, contacts or proof',()=>{const item=publicService(row);assert.equal(item.price,4180);assert.equal(item.hotel,'Hotel');for(const secret of ['4010','secret','private','netPrice','proof'])assert.ok(!JSON.stringify(item).includes(secret));assert.equal(publicService({...row,details:{netPrice:900}}).price,null);});
test('pagination advances past filtered rows',async()=>{const pool={query:async(sql)=>sql.includes('MAX(id)')?{rows:[{id:125}]}:{rows:[{...row,id:124,status:'draft'},{...row,id:125}]}};const result=await createSeoPublicServices(pool).list({limit:2});assert.equal(result.nextCursor,125);assert.equal(result.items.length,1);});

test('Telegram selection lists only current public package tours departing from Tashkent',async()=>{
 const tour=(id,origin,startDate)=>({...row,id,details:{...row.details,directionFrom:origin,startDate}});
 const pool={query:async sql=>{
  assert.match(sql,/category='refused_tour'/);
  return {rows:[tour(1,'Ташкент','2099-11-03'),tour(2,'TAS','2099-11-01'),tour(3,'Самарканд','2099-11-01'),tour(4,'Toshkent','2000-01-01'),{...tour(5,'Tashkent','2099-11-01'),moderation_status:'pending'}]};
 }};
 const tours=await createSeoPublicServices(pool).tashkentRefusedTours();
 assert.deepEqual(tours.map(item=>item.id),[2,1]);
 assert.doesNotMatch(JSON.stringify(tours),/4010|netPrice/);
});

test('provider SEO data contains identity and approved offers, never contacts or drafts',async()=>{
 const pool={query:async sql=>sql.startsWith('SELECT id,name')?{rows:[{id:53,name:'Different Supplier',type:'guide',location:{city:'Tashkent'},languages:[{code:'en'}],phone:'PRIVATE_PHONE',email:'PRIVATE_EMAIL',social:'PRIVATE_SOCIAL'}]}:{rows:[row,{...row,id:124,status:'draft'}]}};
 const item=await createSeoPublicServices(pool).provider(53);
 assert.equal(item.name,'Different Supplier');assert.equal(item.location,'Tashkent');assert.deepEqual(item.languages,['en']);assert.equal(item.services.length,1);
 assert.doesNotMatch(JSON.stringify(item),/PRIVATE_|4010|private|proof/);
 assert.equal(await createSeoPublicServices({query:async()=>({rows:[]})}).provider(999),null);
});
test('excursion SEO retains public characteristics and redacts contact and internal program lines',()=>{
 const item=publicService({...row,category:'author_tour',details:{...row.details,location:'Tashkent',duration:'1 day',guideLanguage:'English',program:'Old city walk\nTelegram @private\nNetto 4010 USD\nVisit the museum'}});
 assert.equal(item.location,'Tashkent');assert.equal(item.duration,'1 day');assert.equal(item.guideLanguage,'English');assert.match(item.program,/Old city walk/);assert.match(item.program,/Visit the museum/);assert.doesNotMatch(item.program,/private|4010|Telegram|Netto/);
});

test('public pricing calculates tourist supplements without leaking colleague prices or assuming a total',()=>{
 const d={...row.details,priceBasis:'total',pricePeriod:'full',surchargesStatus:'known',adt:2,chd:1,surcharges:[{name:'Transfer',amount:20,currency:'USD',required:true,basis:'total',period:'once'},{name:'Excursion',amount:50,currency:'USD',required:false,basis:'total',period:'once'}]};
 const item=publicService({...row,provider_id:53,provider_name:'Public Supplier',details:d});
 assert.equal(item.total,4200);assert.equal(item.adults,2);assert.equal(item.children,1);assert.equal(item.providerId,53);assert.equal(item.providerName,'Public Supplier');assert.equal(item.surcharges.length,2);assert.doesNotMatch(JSON.stringify(item),/4010|netPrice|proof|secret|private/);
 assert.equal(publicService({...row,details:{...d,surcharges:[{...d.surcharges[0],currency:'EUR'}]}}).total,null);
 assert.equal(publicService({...row,details:{...d,surchargesStatus:'unknown'}}).total,null);
 assert.equal(publicService({...row,details:{...d,pricePeriod:'night'}}).total,29280);
 for(const status of ['none','unknown'])assert.equal(publicService({...row,details:{...d,galaDinner:{status}}}).gala,null);
 assert.equal(publicService({...row,details:{...d,galaDinner:{status:'mandatory',adultPrice:100,currency:'USD'}}}).total,null);
});

test('hotel nightly and flight full-trip prices use only explicit public units',()=>{
 const base={...row.details,priceBasis:'room',pricePeriod:'night',grossPrice:'100',surchargesStatus:'none',roomCategory:'Deluxe',food:'BB'};
 const hotel=publicService({...row,category:'refused_hotel',details:base});assert.equal(hotel.total,700);assert.equal(hotel.food,'BB');
 const flight=publicService({...row,category:'refused_flight',details:{...base,priceBasis:'person',pricePeriod:'full'}});assert.equal(flight.total,100);
 assert.equal(publicService({...row,category:'refused_flight',details:base}).total,null);
});

test('legacy explicit price units are public but guest counts never invent a unit or period',()=>{
 const base={...row.details,priceFor:'за пакет',pricePeriod:'full',surchargesStatus:'none',adt:2};
 const item=publicService({...row,details:base});assert.equal(item.priceBasis,'total');assert.equal(item.total,4180);
 assert.equal(publicService({...row,details:{...base,priceBasis:'person'}}).priceBasis,'person');
 for(const priceFor of [undefined,'два туриста','уточнить']){
  const unknown=publicService({...row,details:{...base,priceFor,pricePeriod:undefined}});
  assert.equal(unknown.priceBasis,null);assert.equal(unknown.pricePeriod,null);assert.equal(unknown.total,null);
 }
 assert.equal(publicService({...row,details:{...base,priceFor:'per person'}}).priceBasis,'person');
 assert.doesNotMatch(JSON.stringify(item),/4010|secret|proof/);
});

test('tour gallery and timed legs expose only structured public facts',()=>{
 const item=publicService({...row,verified:true,stars:'4.5',reviews:'2',images:[...row.images,...row.images,'https://example.com/proof/x.jpg',{type:'proof',url:'https://example.com/private.jpg'},'https://example.com/b.jpg'],details:{...row.details,flightDetails:'HY 123 TAS 07:50 → MLE 14:10\nБагаж: 20 kg\nsecret 998901231234'}});
 assert.deepEqual(item.photos,[...row.images,'https://example.com/b.jpg']);
 assert.deepEqual(item.segments,[{from:'TAS',to:'MLE',depart:'07:50',arrive:'14:10',number:'HY123',kg:20}]);
 assert.equal(item.rating,4.5);assert.equal(item.verified,true);assert.doesNotMatch(JSON.stringify(item),/secret|998901231234/);
});
