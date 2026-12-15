const test=require('node:test');
const assert=require('node:assert/strict');
const {chronologicalOffers,groupCatalogueView}=require('../ai/groupAssistantCatalogue');
const {createGroupAssistantModel}=require('../ai/groupAssistantModel');
const {searchGroupOffers}=require('../ai/groupAssistantSearch');
const {formatOffers}=require('../telegram/handlers/groupAssistantFlow');
test('all refused tours clears previous limits and does not ask the model to invent a date range',async()=>{
 const model=createGroupAssistantModel({env:{OPENAI_API_KEY:'test-only'},fetchImpl:async()=>assert.fail('No model call for exact all-tours request')});
 for(const text of ['дай все отказные туры','Покажи мне все отказные туры','все отказные туры','дай все отказы','Дай мне все отказы!','покажи все отказные']){
 const intent=await model.interpret(text,{destination:['Дубай'],start:'2099-12-01',end:'2099-12-07',budget:100});assert.equal(intent.kind,'search');assert.equal(intent.filters.category,'refused_tour');assert.equal(intent.filters.anyDestination,true);assert.deepEqual(intent.filters.destination,[]);assert.equal(intent.filters.start,null);assert.equal(intent.filters.end,null);assert.equal(intent.filters.budget,null);
 }
});
test('unknown dates are last and duplicate ids never appear twice',()=>{
 const items=[{id:3,start:''},{id:2,start:'2099-01-03'},{id:1,start:'2099-01-01'},{id:2,start:'2099-01-03'}];assert.deepEqual(chronologicalOffers(items).map(o=>o.id),[1,2,3]);assert.equal(items.length,4);
});
test('all public matches beyond thirty survive, unavailable rows are excluded, normalized date is displayed',async()=>{
 const rows=Array.from({length:46},(_,i)=>({id:i+1,title:'TEST',category:'refused_tour',matched_start:'2099-12-01',matched_end:'2099-12-10',public_price:500,currency:'USD',details:{startDate:'2099-12-01',endDate:'2099-12-10',...(i===45?{active:'false'}:{})}}));let query;
 const offers=await searchGroupOffers({query:async(sql)=>{query=sql;return {rows};}},{anyDestination:true,category:'refused_tour'});assert.equal(offers.length,45);assert.doesNotMatch(query,/LIMIT 30/);assert.equal(offers[0].start,'2099-12-01');
 for(const language of ['ru','uz','en']){const view=groupCatalogueView(offers,{page:8,language,token:'a'.repeat(16),url:'https://t.me/test',formatOffers});assert.equal(view.page,8);assert.equal(view.extra.reply_markup.inline_keyboard.flat().filter(b=>b.url?.includes('marketplace')).length,5);assert.ok(view.text.length<4096);}
});

test('SQL runs on a services table without optional date columns and returns every future date in order',{skip:!process.env.GROUP_SQL_PGLITE_MODULE},async()=>{
 const {PGlite}=require(process.env.GROUP_SQL_PGLITE_MODULE);const db=new PGlite();
 try{
 await db.exec('CREATE TABLE services(id int,title text,category text,status text,moderation_status text,deleted_at timestamptz,expiration_at timestamptz,currency text,details jsonb)');
 for(let i=0;i<42;i++)await db.query('INSERT INTO services VALUES($1,$2,$3,$4,$5,NULL,NULL,$6,$7)',[i+1,'TEST '+i,'refused_tour','published','approved','USD',JSON.stringify({startFlightDate:'2099-12-'+String(1+i%28).padStart(2,'0'),endFlightDate:'2100-01-03',grossPrice:500})]);
 await db.query("INSERT INTO services VALUES(100,'OLD','refused_tour','published','approved',NULL,NULL,'USD',$1)",[JSON.stringify({startDate:'2000-01-01'})]);
 const offers=await searchGroupOffers({query:(sql,args)=>db.query(sql,args)},{anyDestination:true,category:'refused_tour'});
 assert.equal(offers.length,42);assert.equal(offers[0].start,'2099-12-01');assert.equal(offers.at(-1).start,'2099-12-28');assert.deepEqual(offers.map(o=>o.start),offers.map(o=>o.start).sort());
 }finally{await db.close();}
});
