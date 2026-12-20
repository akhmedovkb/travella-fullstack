const test=require('node:test'),assert=require('node:assert/strict');
const telegram=require('../utils/telegram');
async function verify(t, photoFallback){
 const old=process.env.TELEGRAM_CLIENT_BOT_TOKEN;process.env.TELEGRAM_CLIENT_BOT_TOKEN='local-test-token';
 t.after(()=>{if(old===undefined)delete process.env.TELEGRAM_CLIENT_BOT_TOKEN;else process.env.TELEGRAM_CLIENT_BOT_TOKEN=old;});
 const sent=[];const photos=[];
 t.mock.method(telegram,'tgSend',async(id,text,opts,token)=>{assert.equal(token,'local-test-token');sent.push({id,text});return true;});
 t.mock.method(telegram,'tgSendPhoto',async(id,url,text)=>{photos.push({id,text});return {ok:false};});
 delete require.cache[require.resolve('../utils/serviceApprovalBroadcast')];
 const {broadcastApprovedService}=require('../utils/serviceApprovalBroadcast');
 const service={id:99999,title:'TEST ROLES',category:'refused_tour',status:'published',moderation_status:'approved',images:photoFallback?['https://example.invalid/test.jpg']:[],details:{netPrice:6500,price:6500,grossPrice:6600,adt:3,accommodation:'TRPL'}};
 const db={query:async(sql)=>{
  if(sql.includes('SELECT s.*'))return {rows:[service]};
  if(sql.includes('FROM providers'))return {rows:[{chat_id:'101'},{chat_id:'202'},{chat_id:'202'}]};
  if(sql.includes('FROM clients'))return {rows:[{chat_id:'202'},{chat_id:'303'},{chat_id:'303'}]};
  if(sql.includes('UPDATE services'))return {rows:[],rowCount:1};
  throw Error('Unexpected query');
 }};
 const result=await broadcastApprovedService(99999,{db});
 assert.equal(result.recipients,3);assert.equal(result.delivered,3);assert.equal(sent.length,3);assert.equal(new Set(sent.map(x=>x.id)).size,3);
 for(const id of [101,202]){const text=sent.find(x=>x.id===id).text;assert.match(text,/6500 USD/);assert.match(text,/цена для коллег/);}
 const client=sent.find(x=>x.id===303).text;assert.match(client,/6600 USD/);assert.doesNotMatch(client,/6500|цена для коллег/);
 if(photoFallback){assert.equal(photos.length,3);assert.match(photos.find(x=>x.id===202).text,/6500 USD/);}
}
test('author tour announcement uses only Travella and links directly to the tour', async t=>{
 const old={...process.env};
 process.env.TELEGRAM_CLIENT_BOT_TOKEN='refused';
 process.env.TELEGRAM_BOT_TOKEN='main';
 t.after(()=>{for(const key of ['TELEGRAM_CLIENT_BOT_TOKEN','TELEGRAM_BOT_TOKEN']){if(old[key]===undefined)delete process.env[key];else process.env[key]=old[key];}});
 const sent=[];
 t.mock.method(telegram,'tgSend',async(id,text,opts,token)=>{sent.push({id,token,url:opts.reply_markup.inline_keyboard[0][0].url});return true;});
 delete require.cache[require.resolve('../utils/serviceApprovalBroadcast')];
 const {broadcastApprovedService}=require('../utils/serviceApprovalBroadcast');
 const db={query:async sql=>{
  if(sql.includes('SELECT s.*'))return {rows:[{id:1313,title:'India',category:'author_tour',status:'published',moderation_status:'approved',images:[],details:{}}]};
  if(sql.includes('FROM providers')){assert.match(sql,/telegram_web_chat_id/);return {rows:[{chat_id:'101'}]};}
  if(sql.includes('FROM clients'))return {rows:[{chat_id:'101'},{chat_id:'303'}]};
  if(sql.includes('UPDATE services'))return {rows:[],rowCount:1};
  throw Error('Unexpected query');
 }};
 await broadcastApprovedService(1313,{db});
 assert.equal(sent.length,2);
 assert.ok(sent.every(x=>x.token==='main' && x.url.endsWith('/author-tours/1313')));
});
test('dual-role accounts get one provider broadcast; client-only accounts never receive colleague price',t=>verify(t,false));
test('photo failure keeps provider priority in text fallback without duplicate messages',t=>verify(t,true));
