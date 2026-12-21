const test=require('node:test');
const assert=require('node:assert/strict');
const {parse}=require('../ai/groupTourText');
const {summary,clarification,find}=require('../ai/groupTourView');
const {createGroupAssistantModel}=require('../ai/groupAssistantModel');
const {buildSearch}=require('../ai/groupAssistantSearch');
const today='2026-12-21';
test('Фукок на Новый год retains destination and party, requires New Year overnight',async()=>{
 const q=parse('Коллеги доброго дня, есть ли у кого Фукок на Новый год отказной на 6 человек',today);
 assert.match(summary(q),/Фукуок/);assert.equal(q.party.total,6);assert.doesNotMatch(clarification(q),/Куда/);
 const adults=parse('все взрослые',today,q);
 const trip={start:'2026-12-29',end:'2027-01-05',adults:6};
 assert.deepEqual(await find(adults,async()=>[trip,{...trip,end:'2026-12-31'},{...trip,adults:2}],today),[trip]);
});
test('nearest Phu Quoc departures have no cutoff but exact dates remain strict',async()=>{
 const model=createGroupAssistantModel({env:{OPENAI_API_KEY:'fake'},now:()=>Date.parse(today),fetchImpl:()=>assert.fail()});
 const {filters}=await model.interpret('дай все туры в Фукуок, на ближайшие даты');
 assert.equal(filters.nearest,true);
 assert.equal(buildSearch(filters).args.filter(x=>x===today).length,1);
 assert.equal(buildSearch({...filters,nearest:false}).args.filter(x=>x===today).length,2);
});

test('unknown destination keeps holiday and six guests when corrected',()=>{
 const q=parse('Есть ли у кого Фккк на Новый год отказной на 6 человек',today);
 assert.match(clarification(q),/Ответьте на это сообщение/);
 const fixed=parse('Фукуок',today,q);
 assert.match(summary(fixed),/Фукуок/);
 assert.equal(fixed.party.total,6);
 assert.equal(fixed.newYear,'2026-12-31');
 assert.match(clarification(fixed),/взрослых/);
});
