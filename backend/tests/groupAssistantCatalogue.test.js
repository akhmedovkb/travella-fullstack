const test=require('node:test');
const assert=require('node:assert/strict');
const {chronologicalOffers,groupCatalogueView}=require('../ai/groupAssistantCatalogue');
const {createGroupAssistantModel}=require('../ai/groupAssistantModel');
const {searchGroupOffers}=require('../ai/groupAssistantSearch');
const {formatOffers}=require('../telegram/handlers/groupAssistantFlow');
test('all refused tours clears previous limits and does not ask the model to invent a date range',async()=>{
 const model=createGroupAssistantModel({env:{OPENAI_API_KEY:'test-only'},fetchImpl:async()=>assert.fail('No model call for exact all-tours request')});
 for(const text of ['дай все отказные туры','Покажи мне все отказные туры','все отказные туры']){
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
