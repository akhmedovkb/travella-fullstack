const test=require('node:test'),assert=require('node:assert/strict');
const {botCandidates,createRequestTelegramDelivery,safeError,publicDelivery}=require('../utils/requestTelegramDelivery');
const env={TELEGRAM_BOT_TOKEN:'100:main',TELEGRAM_CLIENT_BOT_TOKEN:'200:client'};
const bindings={telegram_chat_id:'42',telegram_refused_chat_id:'42'};
test('only the designated sender and chat are eligible',()=>{
 const vars={...env,TELEGRAM_PROVIDER_BOT_TOKEN:'200:client',TELEGRAM_LOGIN_BOT_TOKEN:'300:login'};
 const both={telegram_chat_id:'42',telegram_refused_chat_id:'56'};
 for(const type of ['author_tour','tour_builder','city_tour_guide','city_tour_transport','restaurant','hotel']){
  assert.deepEqual(botCandidates(both,type,vars),[{key:'main',token:'100:main',chat:'42',botId:'100'}]);
  assert.deepEqual(botCandidates(both,type,{...vars,TELEGRAM_BOT_TOKEN:''}),[]);
  assert.deepEqual(botCandidates({telegram_refused_chat_id:'56'},type,vars),[]);
 }
 for(const type of ['refused_tour','refused_hotel','refused_flight','refused_ticket','refused_event_ticket']){
  assert.deepEqual(botCandidates(both,type,vars),[{key:'refused',token:'200:client',chat:'56',botId:'200'}]);
  assert.deepEqual(botCandidates(both,type,{...vars,TELEGRAM_CLIENT_BOT_TOKEN:''}),[]);
  assert.deepEqual(botCandidates({telegram_chat_id:'42'},type,vars),[]);
 }
});
function fixture(post){let receipt={id:1,status:'pending'},attempt=0;const db={query:async(sql,p)=>{if(sql.startsWith('INSERT INTO request_telegram_deliveries'))return {rows:[{...receipt}]};if(sql.includes("AND status='pending'")){if(receipt.status!=='pending')return {rows:[],rowCount:0};receipt.status='sending';return {rows:[{...receipt}],rowCount:1};}if(sql.startsWith('INSERT INTO request_telegram_delivery_attempts'))return {rows:[{id:++attempt}]};if(sql.startsWith('UPDATE request_telegram_deliveries SET status=$2')){receipt={...receipt,status:p[1],bot_key:p[2],telegram_message_id:p[4],error_code:p[5]};return {rows:[{...receipt}]};}return {rows:[],rowCount:1};}};return createRequestTelegramDelivery({db,http:{post},env});}
test('refused requests prefer their linked client bot and deduplicate identities',()=>{assert.equal(botCandidates(bindings,'refused_tour',env)[0].key,'refused');assert.equal(botCandidates({...bindings,telegram_web_chat_id:'42'},'tour',{...env,TELEGRAM_CLIENT_BOT_TOKEN:'100:main'}).length,1);});
test('confirmed send stores message ID and is not repeated',async()=>{let sends=0;const service=fixture(async(url)=>({data:{ok:true,result:url.endsWith('getChat')?{id:42}:{message_id:++sends}}}));const args={requestId:1,providerId:2,bindings,category:'refused_tour',text:'test'};assert.equal((await service.send(args)).status,'sent');assert.equal((await service.send(args)).telegram_message_id,1);assert.equal(sends,1);});
test('unreachable bot fails without changing sender',async()=>{const sent=[];const service=fixture(async(url)=>{if(url.includes('200:client'))throw {response:{data:{ok:false,error_code:400,description:'chat not found'}}};if(url.endsWith('sendMessage'))sent.push(url);return {data:{ok:true,result:url.endsWith('getChat')?{id:42}:{message_id:9}}};});assert.equal((await service.send({requestId:1,providerId:2,bindings,category:'refused_tour'})).status,'failed');assert.equal(sent.length,0);});
test('send timeout stays unconfirmed without switching bots',async()=>{let sends=0;const service=fixture(async(url)=>{if(url.endsWith('getChat'))return {data:{ok:true,result:{id:42}}};sends++;throw {code:'ETIMEDOUT'};});assert.equal((await service.send({requestId:1,providerId:2,bindings,category:'refused_tour'})).status,'unconfirmed');assert.equal(sends,1);});
test('missing receipt and missing binding never claim success',async()=>{assert.equal(publicDelivery(null).status,'unconfirmed');const service=fixture(async()=>assert.fail('must not call Telegram'));assert.equal((await service.send({requestId:1,providerId:2,bindings:{}})).status,'failed');assert.ok(!safeError({response:{data:{description:'100:main'}}},['100:main']).description.includes('100:main'));});
