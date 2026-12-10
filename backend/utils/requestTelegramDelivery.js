const schemaSql = `
CREATE TABLE IF NOT EXISTS request_telegram_deliveries (
 id BIGSERIAL PRIMARY KEY, request_id BIGINT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
 provider_id BIGINT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','failed','unconfirmed')),
 bot_key TEXT, bot_id TEXT, telegram_message_id BIGINT, error_code TEXT, error_description TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), sent_at TIMESTAMPTZ,
 UNIQUE(request_id)
);
CREATE TABLE IF NOT EXISTS request_telegram_delivery_attempts (
 id BIGSERIAL PRIMARY KEY, delivery_id BIGINT NOT NULL REFERENCES request_telegram_deliveries(id) ON DELETE CASCADE,
 bot_key TEXT NOT NULL, bot_id TEXT, chat_id TEXT NOT NULL,
 stage TEXT NOT NULL DEFAULT 'getChat', status TEXT NOT NULL DEFAULT 'checking',
 telegram_message_id BIGINT, error_code TEXT, error_description TEXT,
 started_at TIMESTAMPTZ NOT NULL DEFAULT now(), finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_request_telegram_attempts_delivery ON request_telegram_delivery_attempts(delivery_id,id);
CREATE INDEX IF NOT EXISTS idx_request_telegram_provider ON request_telegram_deliveries(provider_id,created_at DESC);
`;

function botCandidates(bindings, category, env) {
 const main=String(env.TELEGRAM_BOT_TOKEN||'').trim();
 const client=String(env.TELEGRAM_CLIENT_BOT_TOKEN||'').trim();
 const provider=String(env.TELEGRAM_PROVIDER_BOT_TOKEN||env.TELEGRAM_LOGIN_BOT_TOKEN||main||client).trim();
 const refused={key:'refused',token:client,chat:bindings.telegram_refused_chat_id};
 const web={key:'provider',token:provider,chat:bindings.telegram_web_chat_id};
 const legacy={key:'main',token:main,chat:bindings.telegram_chat_id};
 const ordered=String(category||'').startsWith('refused_')?[refused,web,legacy]:[web,legacy,refused];
 const seen=new Set();
 return ordered.filter(row=>{
   if(!row.token||!row.chat||!/^\d+:/.test(row.token)||! /^-?\d+$/.test(String(row.chat)))return false;
   row.chat=String(row.chat);const key=row.token+'|'+row.chat;
   if(seen.has(key))return false;seen.add(key);row.botId=row.token.split(':')[0];return true;
 });
}
function safeError(error, tokens=[]) {
 const body=error?.response?.data||error?.telegram||{};
 let description=String(body.description||'Telegram response was not received').slice(0,500);
 for(const token of tokens)if(token)description=description.split(token).join('[redacted]');
 const code=String(body.error_code||error?.code||'network_error').slice(0,60);
 return {code,description,definitive:body.ok===false&&Number(body.error_code)>=400};
}
function createRequestTelegramDelivery({db,http,env=process.env}) {
 const ensure=async(requestId,providerId)=>{
   const r=await db.query(`INSERT INTO request_telegram_deliveries(request_id,provider_id) VALUES($1,$2) ON CONFLICT(request_id) DO UPDATE SET request_id=EXCLUDED.request_id RETURNING *`,[requestId,providerId]);
   return r.rows[0];
 };
 const send=async({requestId,providerId,bindings,category,text})=>{
   const delivery=await ensure(requestId,providerId);
   // A recorded send or an uncertain send is never automatically repeated.
   const claim=await db.query("UPDATE request_telegram_deliveries SET status='sending',updated_at=now() WHERE id=$1 AND status='pending' RETURNING *",[delivery.id]);
   if(!claim.rowCount)return delivery;
   const candidates=botCandidates(bindings,category,env);
   const finish=async(status,extra={})=>{
     const r=await db.query(`UPDATE request_telegram_deliveries SET status=$2,bot_key=$3,bot_id=$4,telegram_message_id=$5,error_code=$6,error_description=$7,updated_at=now(),sent_at=CASE WHEN $2='sent' THEN now() ELSE NULL END WHERE id=$1 RETURNING *`,[delivery.id,status,extra.bot||null,extra.botId||null,extra.messageId||null,extra.code||null,extra.description||null]);return r.rows[0];
   };
   if(!candidates.length)return finish('failed',{code:'no_linked_bot',description:'No configured Telegram bot is linked to this provider'});
   let lastError;
   for(const candidate of candidates){
     const attempt=(await db.query(`INSERT INTO request_telegram_delivery_attempts(delivery_id,bot_key,bot_id,chat_id) VALUES($1,$2,$3,$4) RETURNING id`,[delivery.id,candidate.key,candidate.botId,candidate.chat])).rows[0];
     let stage='getChat',sendStarted=false;
     const update=async(status,extra={})=>db.query(`UPDATE request_telegram_delivery_attempts SET stage=$2,status=$3,telegram_message_id=$4,error_code=$5,error_description=$6,finished_at=now() WHERE id=$1`,[attempt.id,stage,status,extra.messageId||null,extra.code||null,extra.description||null]);
     try{
       const base='https://api.telegram.org/bot'+candidate.token;
       const check=await http.post(base+'/getChat',{chat_id:candidate.chat},{timeout:3500});
       if(check.data?.ok!==true)throw {telegram:check.data};
       if(String(check.data?.result?.id)!==candidate.chat)throw {telegram:{ok:false,error_code:400,description:'Telegram chat identity does not match the linked account'}};
       stage='sendMessage';
       await db.query("UPDATE request_telegram_delivery_attempts SET stage='sendMessage',status='sending' WHERE id=$1",[attempt.id]);
       sendStarted=true;
       const result=await http.post(base+'/sendMessage',{chat_id:candidate.chat,text,parse_mode:'HTML',disable_web_page_preview:true},{timeout:6000});
       if(result.data?.ok!==true)throw {telegram:result.data};
       const messageId=result.data?.result?.message_id;
       if(!Number.isSafeInteger(messageId)||messageId<=0){
         await update('unconfirmed',{code:'missing_message_id',description:'Telegram did not return a message ID'});
         return finish('unconfirmed',{bot:candidate.key,botId:candidate.botId,code:'missing_message_id',description:'Telegram did not return a message ID'});
       }
       await update('sent',{messageId});
       return finish('sent',{bot:candidate.key,botId:candidate.botId,messageId});
     }catch(error){
       const failure=safeError(error,candidates.map(row=>row.token));
       const uncertain=sendStarted&&!failure.definitive;
       await update(uncertain?'unconfirmed':'failed',failure);
       lastError={...failure,bot:candidate.key,botId:candidate.botId};
       // A timeout may mean Telegram accepted the message. Switching bots could duplicate it.
       if(uncertain)return finish('unconfirmed',lastError);
     }
   }
   return finish('failed',lastError);
 };
 return {ensure,send};
}
function publicDelivery(row) {
 if(!row)return {status:'unconfirmed',historical:true,attempts:[]};
 const stale=['pending','sending'].includes(row.status)&&Date.now()-new Date(row.updated_at).getTime()>120000;
 return {status:stale?'unconfirmed':row.status,historical:false,bot_key:row.bot_key,bot_id:row.bot_id,telegram_message_id:row.telegram_message_id,sent_at:row.sent_at,error_code:row.error_code,error_description:row.error_description,updated_at:row.updated_at};
}
module.exports={schemaSql,botCandidates,safeError,createRequestTelegramDelivery,publicDelivery};
