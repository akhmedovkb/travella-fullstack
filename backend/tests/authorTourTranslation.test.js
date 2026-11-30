
const test=require('node:test'),assert=require('node:assert/strict');
const {createAuthorTourTranslator}=require('../ai/authorTourTranslation');
const response=fields=>({ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({fields})}}]})});
test('translation preserves source, all three languages, field keys and cache without sending private fields',async()=>{
 let calls=0,request;const translate=createAuthorTourTranslator({env:{OPENAI_API_KEY:'fixture'},fetchImpl:async(_url,init)=>{calls++;request=JSON.parse(init.body);return response([{key:'title',sourceLanguage:'ru',ru:'changed original',en:'Seven Love Stories 14',uz:'Yetti sevgi hikoyasi 14'}]);}});
 const source={fields:[{key:'title',text:'Семь историй любви 14',language:'ru'}]};const r=await translate(source,1);assert.equal(r.fields[0].translations.ru,source.fields[0].text);assert.equal(r.fields[0].translations.en,'Seven Love Stories 14');assert.equal(request.store,false);assert.equal(JSON.parse(request.messages[1].content).fields[0].key,'title');await translate(source,1);assert.equal(calls,1);
 await assert.rejects(translate({fields:[{key:'own_cost',text:'Private supplier NET',language:'ru'}]},1),e=>e.status===400);await assert.rejects(translate({fields:[{key:'title',text:'a'.repeat(5001)}]},1),e=>e.status===400);assert.equal(calls,1);
});
test('changed numeric facts, incomplete outputs and unavailable credentials never replace a source',async()=>{
 const missing=createAuthorTourTranslator({env:{}});await assert.rejects(missing({fields:[{key:'title',text:'Hello'}]},1),e=>e.status===503);
 const changed=createAuthorTourTranslator({env:{OPENAI_API_KEY:'fixture'},fetchImpl:async()=>response([{key:'detail.cancellationPolicy',sourceLanguage:'ru',ru:'14 дней',en:'7 days',uz:'14 kun'}])});await assert.rejects(changed({fields:[{key:'detail.cancellationPolicy',text:'14 дней',language:'ru'}]},1),/numeric/);
 const wrong=createAuthorTourTranslator({env:{OPENAI_API_KEY:'fixture'},fetchImpl:async()=>response([])});await assert.rejects(wrong({fields:[{key:'title',text:'Hello'}]},1),e=>e.status===502);
});
