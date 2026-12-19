const {randomUUID}=require('node:crypto');
const {buildSearch}=require('../ai/groupAssistantSearch');
const {isServiceActual}=require('../telegram/helpers/serviceActual');
const logic=require('./wishMatching');
const today=()=>new Date(Date.now()+18000000).toISOString().slice(0,10);
const active="until_day + CASE WHEN prefs->>'flex'='true' THEN 3 ELSE 0 END >= (now() AT TIME ZONE 'Asia/Tashkent')::date";
const schema=`
CREATE TABLE IF NOT EXISTS offer_wishes(
 id bigserial primary key, owner_role text not null, owner_id bigint not null,
 category text not null, destination text not null, origin text not null,
 from_day date not null, until_day date not null, lang text not null,
 unique(owner_role,owner_id,category,destination,origin,from_day,until_day));
CREATE TABLE IF NOT EXISTS wish_matches(
 wish_id bigint references offer_wishes ON DELETE CASCADE, service_id bigint references services ON DELETE CASCADE,
 seen boolean default false, primary key(wish_id,service_id));
CREATE TABLE IF NOT EXISTS wish_delivery(
 chat text, service_id bigint references services ON DELETE CASCADE, primary key(chat,service_id));
ALTER TABLE offer_wishes ADD COLUMN IF NOT EXISTS prefs jsonb NOT NULL DEFAULT '{}';
CREATE TABLE IF NOT EXISTS wish_board_opens(provider_id bigint,open_key text,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(provider_id,open_key));
CREATE INDEX IF NOT EXISTS wish_board_time ON wish_board_opens(created_at);
CREATE TABLE IF NOT EXISTS wish_events(wish_id bigint,service_id bigint,stage text,created_at timestamptz DEFAULT now(),PRIMARY KEY(wish_id,service_id,stage));
ALTER TABLE wish_matches ADD COLUMN IF NOT EXISTS last_price numeric;
ALTER TABLE wish_matches ADD COLUMN IF NOT EXISTS price_unit text;
ALTER TABLE wish_matches ADD COLUMN IF NOT EXISTS proposed boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS wish_price_alert(chat text,service_id bigint,unit text,price numeric,PRIMARY KEY(chat,service_id,unit,price));
CREATE TABLE IF NOT EXISTS wish_price_changes(
 service_id bigint, unit text, price numeric, detected_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(service_id,unit,price));
CREATE INDEX IF NOT EXISTS wish_price_changes_time ON wish_price_changes(detected_at);
ALTER TABLE wish_price_alert ADD COLUMN IF NOT EXISTS alert_id uuid,
 ADD COLUMN IF NOT EXISTS wish_id bigint,
 ADD COLUMN IF NOT EXISTS sent_at timestamptz,
 ADD COLUMN IF NOT EXISTS opened_at timestamptz,
 ADD COLUMN IF NOT EXISTS lead_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS wish_price_alert_id ON wish_price_alert(alert_id) WHERE alert_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS wish_price_alert_time ON wish_price_alert(sent_at) WHERE sent_at IS NOT NULL;
`;
function parse(b){
 const clean=x=>typeof x==='string'?x.trim().replace(/\s+/g,' ').toLowerCase():'';
 const destination=b.any===true?'*':clean(b.destination),origin=clean(b.origin);
 const valid=s=>/^[\p{L}][\p{L} '’ʻ‘-]{1,49}$/u.test(s);
 const date=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().startsWith(s);
 if(!['refused_tour','refused_hotel','refused_flight'].includes(b.category)||(!valid(destination)&&b.any!==true)|| (origin&&!valid(origin))||
 !date(b.start)||!date(b.end)||b.start<today()||b.end<b.start||Date.parse(b.end)>Date.now()+366*86400000)return null;
 return [b.category,destination,b.category==='refused_hotel'?'':origin,b.start,b.end,['uz','en'].includes(b.lang)?b.lang:'ru'];
}
const {displayCity}=require('../utils/aviationDirectory');
function place(value){
 const text=String(value||'').trim();
 return String(/^[a-z]{3}$/i.test(text)?displayCity(text):text).toLowerCase().replace(/[-\s]+/g,' ');
}
function matches(w,s){
 const eq=(v,k)=>place(v)===place(k);
 return w.category===s.category&&s.matched_start>=today()&&logic.suitable(w,s)&&
 !(w.owner_role==='provider'&&String(w.owner_id)===String(s.provider_id))&&
 (!w.origin||eq(s.w_from,w.origin))&&(w.destination==='*'||[s.w_to,s.w_country,s.city].some(v=>eq(v,w.destination)));
}
async function catalogue(pool){
 const {sql,args}=buildSearch({});
 return (await pool.query(sql,args)).rows.filter(s=>s.matched_start>=today()&&isServiceActual(s.details,s)).map(logic.enrich);
}
const fields="id,prefs,category,destination,origin,from_day::text AS start,until_day::text AS end";
// Use the same private chat for access and notifications. Conflicting legacy
// links require support; never infer ownership from the session or username.
const providerChat=`CASE
 WHEN NULLIF(trim(telegram_refused_chat_id::text),'') IS NOT NULL THEN trim(telegram_refused_chat_id::text)
 WHEN NULLIF(trim(telegram_chat_id::text),'') IS NOT NULL AND NULLIF(trim(tg_chat_id::text),'') IS NOT NULL
      AND trim(telegram_chat_id::text)<>trim(tg_chat_id::text) THEN NULL
 ELSE COALESCE(NULLIF(trim(telegram_chat_id::text),''),NULLIF(trim(tg_chat_id::text),''))
 END`;
async function wishAccounts(pool,actor){
 const chat=String(actor);
 if(!/^[1-9]\d+$/.test(chat))return [];
 const {rows}=await pool.query(`WITH direct AS (
   SELECT id FROM providers WHERE trim(telegram_refused_chat_id::text)=$1
 )
 SELECT 'provider' AS role,id FROM direct
 UNION ALL SELECT 'provider',id FROM providers
 WHERE NOT EXISTS (SELECT 1 FROM direct) AND (${providerChat})=$1
 UNION ALL SELECT 'client',id FROM clients WHERE telegram_chat_id::text=$1`,[chat]);
 return rows;
}
async function binding(pool,role,id){
 const {rows}=await pool.query(role==='provider'?`SELECT ${providerChat} AS chat FROM providers WHERE id=$1`:'SELECT telegram_chat_id AS chat FROM clients WHERE id=$1',[id]);
 const chat=String(rows[0]?.chat||'');
 if(!/^[1-9]\d+$/.test(chat)||!process.env.TELEGRAM_CLIENT_BOT_TOKEN)return null;
 const matches=(await wishAccounts(pool,chat)).filter(a=>a.role===role);
 return matches.length===1&&String(matches[0].id)===String(id)?chat:null;
}
async function event(db,wish,service,stage){
 await db.query('INSERT INTO wish_events(wish_id,service_id,stage) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[wish,service,stage]);
}
async function deliver(db,w,s,send,proposed=false){
 const unit=[s.currency,s.declared_basis||s.price_basis,s.price_period,s.guests].join(':');
 const values=[w.id,s.id,s.price,unit,proposed];
 const added=await db.query('INSERT INTO wish_matches(wish_id,service_id,last_price,price_unit,proposed) SELECT id,$2,$3,$4,$5 FROM offer_wishes WHERE id=$1 AND '+active+' ON CONFLICT DO NOTHING RETURNING wish_id',values);
 const first=!!added.rows.length;
 let drop=false;
 if(!first){
  if(!proposed&&!w.prefs?.drops)return;
  const changed=await db.query(`WITH old AS MATERIALIZED (SELECT price_unit AS old_unit,last_price AS old_price FROM wish_matches WHERE wish_id=$1 AND service_id=$2 FOR UPDATE)
    UPDATE wish_matches SET
    seen=CASE WHEN ($5 AND NOT proposed) OR ($6 AND price_unit=$4 AND last_price>$3) THEN false ELSE seen END,
    proposed=proposed OR $5,last_price=$3,price_unit=$4
    FROM old WHERE wish_id=$1 AND service_id=$2 AND (($5 AND NOT proposed) OR ($6 AND (last_price IS DISTINCT FROM $3 OR price_unit IS DISTINCT FROM $4)))
    RETURNING (old_unit=$4 AND old_price>$3) AS reduced`,[...values,!!w.prefs?.drops]);
  if(proposed&&changed.rows.length)await event(db,w.id,s.id,'proposed');
  if(!changed.rows.length||proposed||!changed.rows[0].reduced)return;
  drop=true;
  await db.query('INSERT INTO wish_price_changes(service_id,unit,price) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[s.id,unit,s.price]);
 }
 if(first&&proposed)await event(db,w.id,s.id,'proposed');
 if(first)await event(db,w.id,s.id,'match');
 const chat=await binding(db,w.owner_role,w.owner_id);
 if(!chat)return;
 const alertId=drop?randomUUID():null;
 const claim=drop?await db.query('INSERT INTO wish_price_alert(chat,service_id,unit,price,wish_id,alert_id) SELECT $1,$2,$3,$4,id,$6 FROM offer_wishes WHERE id=$5 ON CONFLICT DO NOTHING RETURNING chat',[chat,s.id,unit,s.price,w.id,alertId]):
 await db.query('INSERT INTO wish_delivery SELECT $1,$2 FROM offer_wishes WHERE id=$3 ON CONFLICT DO NOTHING RETURNING chat',[chat,s.id,w.id]);
 if(!claim.rows.length)return;
 try{await send(chat,{...s,drop,alertId,proposed,wish:w.id},w.lang)}
 catch(e){console.warn('[wishes] delivery failed',e.status||e.name);return}
 if(drop)await db.query('UPDATE wish_price_alert SET sent_at=now() WHERE alert_id=$1 AND sent_at IS NULL',[alertId]);
 await event(db,w.id,s.id,'sent');
}
async function scan(db,send){
 const wishes=(await db.query('SELECT '+fields+',owner_role,owner_id,lang FROM offer_wishes WHERE '+active)).rows;
 if(!wishes.length)return;
 const offers=await catalogue(db);
 const existing=new Set((await db.query('SELECT wish_id,service_id FROM wish_matches')).rows.map(r=>r.wish_id+':'+r.service_id));
 for(const w of wishes)for(const s of offers){
  if(!w.prefs?.drops&&existing.has(w.id+':'+s.id))continue;
  if(matches(w,s))await deliver(db,w,s,send);
 }
}
async function notify(chat,s,lang){
 const [heading,open]=({ru:['Есть совпадение по вашей заявке','Открыть предложение'],en:['An offer matches your request','View offer'],uz:['So‘rovingizga mos taklif topildi','Taklifni ochish']})[lang];
 // Pace consecutive matches so one request cannot flood a private chat.
 await new Promise(resolve=>setTimeout(resolve,1100));
 const response=await fetch('https://api.telegram.org/bot'+process.env.TELEGRAM_CLIENT_BOT_TOKEN+'/sendMessage',{
 method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(8000),
 body:JSON.stringify({chat_id:chat,text:[s.drop?({ru:'📉 Цена снизилась',uz:'📉 Narx tushdi',en:'📉 Price dropped'})[lang]:'🔔 '+heading,typeof s.hotel==='string'&&s.hotel&&'🏨 '+s.hotel.slice(0,120),s.price&&'💰 '+s.price+' '+s.currency+(s.price_period==='night'?' / 🌙':s.declared_basis==='person'?' / 👤':''),s.meal&&'🍽 '+s.meal].filter(Boolean).join('\n')+'\n📍 '+displayCity(s.w_to||s.w_country||s.city)+'\n📅 '+s.matched_start.split('-').reverse().join('.'),
 reply_markup:{inline_keyboard:[[{text:open,url:'https://travella.uz/marketplace?opened='+s.id+'&wish='+s.wish+(s.alertId?'&drop='+s.alertId:'')}]]}})});
 const result=await response.json();
 if(!response.ok||!result.ok||String(result.result?.chat?.id)!==String(chat)||!result.result?.message_id)throw Object.assign(new Error(),{status:response.status});
 return result.result.message_id;
}
let pool;
function connect(){pool??=require('../db')}
let ready;
const init=()=>{connect();return ready??=pool.query(schema).catch(e=>{ready=null;throw e})};
function start(){
 let busy=false;
 async function tick(){
  if(busy)return;
  busy=true;
  try{await init();await pool.query('DELETE FROM offer_wishes WHERE NOT ('+active+')');await scan(pool,notify)}
  catch(e){console.error('[wishes]',e.code||e.name)}finally{busy=false}
 }
 tick();setInterval(tick,60000).unref();
}
async function buyerRows(id){
 return (await pool.query('SELECT '+fields+',owner_role,owner_id,lang FROM offer_wishes WHERE '+active+" AND NOT(owner_role='provider' AND owner_id=$1)",[id])).rows;
}
async function report(req,res){
 try{
  await init();
  const days=[7,30,90].includes(+req.query.days)?+req.query.days:30;
  const {rows}=await pool.query(`SELECT stage,count(DISTINCT wish_id)::int AS n FROM wish_events
   WHERE wish_id IN (SELECT wish_id FROM wish_events WHERE stage='created' AND created_at>=now()-$1::int*interval '1 day') GROUP BY stage
   UNION ALL SELECT 'board',count(*)::int FROM wish_board_opens WHERE created_at>=now()-$1::int*interval '1 day'`,[days]);
  const stats=await pool.query(`SELECT
    (SELECT count(*)::int FROM wish_price_changes WHERE detected_at>=now()-$1::int*interval '1 day') AS drops,
    count(*)::int AS drop_sent,
    count(opened_at)::int AS drop_opened,
    count(lead_at)::int AS drop_leads
    FROM wish_price_alert WHERE sent_at>=now()-$1::int*interval '1 day'`,[days]);
  res.json({...Object.fromEntries(rows.map(r=>[r.stage,r.n])),...stats.rows[0]});
 }catch{res.sendStatus(500)}
}
function reject(status){throw Object.assign(new Error('Invalid wish request'),{status})}
async function requests({role,id},body){
 if(!['client','provider'].includes(role)||!id)reject(403);
  await init();
  const owner=[role,id],mine='owner_role=$1 AND owner_id=$2 AND '+active;
  if(body){
   if(body.action==='board'){
    if(role!=='provider')reject(403);
    if(typeof body.key!=='string'||!/^(web|tg):[a-zA-Z0-9_-]{1,64}$/.test(body.key))reject(400);
    await pool.query('INSERT INTO wish_board_opens(provider_id,open_key) VALUES($1,$2) ON CONFLICT DO NOTHING',[id,body.key]);
    return {ok:true};
   }
   if(body.preview||body.propose){
    if(role!=='provider')reject(403);
    const buyers=await buyerRows(id);
    if(body.preview){
     const s=logic.draft(body.preview);
     return {count:new Set(buyers.filter(w=>matches(w,s)).map(w=>w.owner_role+':'+w.owner_id)).size};
    }
    const s=(await catalogue(pool)).find(o=>String(o.id)===String(body.service)&&String(o.provider_id)===String(id));
    if(!s)reject(403);
    const targets=buyers.filter(w=>logic.groupKey(w)===body.propose&&matches(w,s));
    if(!targets.length)reject(409);
    for(const w of targets)await deliver(pool,w,s,notify,true);
    return {ok:true};
   }
   if(body.action){
    if(!['view','contact','booking','lead'].includes(body.action))reject(400);
    const links=await pool.query('SELECT wish_id FROM wish_matches WHERE service_id=$3 AND wish_id=$4 AND wish_id IN (SELECT id FROM offer_wishes WHERE '+mine+')', [...owner,body.service,body.wish]);
    if(links.rows.length&&body.action==='view')await pool.query('UPDATE wish_matches SET seen=true WHERE wish_id=$1 AND service_id=$2',[body.wish,body.service]);
    for(const row of links.rows){
      await event(pool,row.wish_id,body.service,body.action==='lead'?'contact':body.action);
      if(['view','lead','booking'].includes(body.action)&&typeof body.drop==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(body.drop)){
        const lead=body.action!=='view';
        await pool.query(`UPDATE wish_price_alert SET opened_at=coalesce(opened_at,now()),
          lead_at=CASE WHEN $4 THEN coalesce(lead_at,now()) ELSE lead_at END
          WHERE alert_id=$1 AND wish_id=$2 AND service_id=$3 AND sent_at IS NOT NULL
          AND (opened_at IS NULL OR ($4 AND lead_at IS NULL))`,[body.drop,row.wish_id,body.service,lead]);
      }
    }
    return {ok:true};
   }
   if(body?.close){
    await pool.query('DELETE FROM offer_wishes WHERE '+mine+' AND id=$3',[...owner,body.close]);
   }else if(body?.seen){
    await pool.query('UPDATE wish_matches SET seen=true WHERE wish_id=$3 AND service_id=$4 AND wish_id IN (SELECT id FROM offer_wishes WHERE '+mine+')',[...owner,body.seen,body.service]);
   }else{
    const values=parse(body||{});
    const prefs=logic.preferences(body);if(!values||!prefs)reject(400);values.push(JSON.stringify(prefs));
    const result=await pool.query('INSERT INTO offer_wishes(owner_role,owner_id,category,destination,origin,from_day,until_day,lang,prefs) SELECT $1,$2,$3,$4,$5,$6::date,$7::date,$8,$9::jsonb WHERE (SELECT count(*) FROM offer_wishes WHERE '+mine+')<10 ON CONFLICT DO NOTHING RETURNING id',[...owner,...values]);
    if(!result.rows.length)reject(409);
    await event(pool,result.rows[0].id,0,'created');
   }
   return {ok:true};
  }
  const wishes=(await pool.query('SELECT '+fields+' FROM offer_wishes WHERE '+mine+' ORDER BY id DESC',owner)).rows;
  let catalogueRows;
  if(wishes.length){
   const links=(await pool.query('SELECT * FROM wish_matches WHERE wish_id=ANY($1::bigint[])',[wishes.map(w=>w.id)])).rows;
   const offers=links.length?(catalogueRows=await catalogue(pool)):[];
   for(const w of wishes)w.offers=links.filter(l=>l.wish_id===w.id).flatMap(l=>{
    const s=offers.find(o=>o.id==l.service_id&&matches({...w,owner_role:role,owner_id:id},o));
    return s?[{id:s.id,date:s.matched_start,seen:l.seen,proposed:l.proposed,image:s.image,price:s.price,currency:s.currency,meal:s.meal,basis:s.declared_basis,period:s.price_period,name:typeof s.hotel==='string'?s.hotel.trim().slice(0,120):''}]:[];
   });
  }
  const buyers=role==='provider'?await buyerRows(id):[];
  const demand=buyers.length?logic.board(buyers,catalogueRows||await catalogue(pool),id,matches):[];
  return {wishes,demand,telegram:!!await binding(pool,role,id),today:today()};
}
async function handle(req,res){
 try{
  const data=await requests(req.user||{},req.method==='POST'?req.body||{}:null);
  return res.set('Cache-Control','private, no-store').json(data);
 }catch(e){
  if([400,403,409].includes(e.status))return res.sendStatus(e.status);
  console.error('[wishes]',e.code||e.name);return res.sendStatus(500);
 }
}
module.exports={wishAccounts,report,requests,today,handle,start,parse,matches,scan,notify,schema};
