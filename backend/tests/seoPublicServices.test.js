const test=require('node:test');const assert=require('node:assert/strict');const {publicService,createSeoPublicServices}=require('../utils/seoPublicServices');
const row={id:123,title:'Public offer',category:'refused_tour',status:'published',moderation_status:'approved',details:{grossPrice:'4180',netPrice:'4010',phone:'secret',proof:['private'],startDate:'2099-12-01',endDate:'2099-12-08',hotel:'Hotel'},images:['https://example.com/photo.jpg'],updated_at:'2026-11-25'};
test('only approved current public offers',()=>{assert.ok(publicService(row));for(const patch of [{status:'draft'},{moderation_status:'pending'},{deleted_at:'2026-01-01'},{details:{...row.details,startDate:'2000-01-01'}},{details:{...row.details,expiration:'2000-01-01'}}])assert.equal(publicService({...row,...patch}),null);});
test('public field whitelist never includes colleague price, contacts or proof',()=>{const item=publicService(row);assert.equal(item.price,4180);assert.equal(item.hotel,'Hotel');for(const secret of ['4010','secret','private','netPrice','proof'])assert.ok(!JSON.stringify(item).includes(secret));assert.equal(publicService({...row,details:{netPrice:900}}).price,null);});
test('pagination advances past filtered rows',async()=>{const pool={query:async(sql)=>sql.includes('MAX(id)')?{rows:[{id:125}]}:{rows:[{...row,id:124,status:'draft'},{...row,id:125}]}};const result=await createSeoPublicServices(pool).list({limit:2});assert.equal(result.nextCursor,125);assert.equal(result.items.length,1);});

test('provider SEO data contains identity and approved offers, never contacts or drafts',async()=>{
 const pool={query:async sql=>sql.includes('FROM providers')?{rows:[{id:53,name:'Different Supplier',type:'guide',location:{city:'Tashkent'},languages:[{code:'en'}],phone:'PRIVATE_PHONE',email:'PRIVATE_EMAIL',social:'PRIVATE_SOCIAL'}]}:{rows:[row,{...row,id:124,status:'draft'}]}};
 const item=await createSeoPublicServices(pool).provider(53);
 assert.equal(item.name,'Different Supplier');assert.equal(item.location,'Tashkent');assert.deepEqual(item.languages,['en']);assert.equal(item.services.length,1);
 assert.doesNotMatch(JSON.stringify(item),/PRIVATE_|4010|private|proof/);
 assert.equal(await createSeoPublicServices({query:async()=>({rows:[]})}).provider(999),null);
});
test('excursion SEO retains public characteristics and redacts contact and internal program lines',()=>{
 const item=publicService({...row,category:'author_tour',details:{...row.details,location:'Tashkent',duration:'1 day',guideLanguage:'English',program:'Old city walk\nTelegram @private\nNetto 4010 USD\nVisit the museum'}});
 assert.equal(item.location,'Tashkent');assert.equal(item.duration,'1 day');assert.equal(item.guideLanguage,'English');assert.match(item.program,/Old city walk/);assert.match(item.program,/Visit the museum/);assert.doesNotMatch(item.program,/private|4010|Telegram|Netto/);
});
