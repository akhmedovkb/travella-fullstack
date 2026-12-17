const {buildSearch}=require('../ai/groupAssistantSearch');
const {isServiceActual}=require('../telegram/helpers/serviceActual');
const today=()=>new Date(Date.now()+18000000).toISOString().slice(0,10);
const active="until_day >= (now() AT TIME ZONE 'Asia/Tashkent')::date";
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
 chat text, service_id bigint references services ON DELETE CASCADE, primary key(chat,service_id));`;
function parse(b){
 const clean=x=>typeof x==='string'?x.trim().replace(/\s+/g,' ').toLowerCase():'';
 const destination=clean(b.destination),origin=clean(b.origin);
 const valid=s=>/^[\p{L}][\p{L} '’ʻ‘-]{1,49}$/u.test(s);
 const date=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().startsWith(s);
 if(!['refused_tour','refused_hotel','refused_flight'].includes(b.category)||!valid(destination)|| (origin&&!valid(origin))||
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
 return w.category===s.category&&s.matched_start>=w.start&&s.matched_start<=w.end&&
 !(w.owner_role==='provider'&&String(w.owner_id)===String(s.provider_id))&&
 (!w.origin||eq(s.w_from,w.origin))&&[s.w_to,s.w_country,s.city].some(v=>eq(v,w.destination));
}
async function catalogue(pool){
 const {sql,args}=buildSearch({});
 return (await pool.query(sql,args)).rows.filter(s=>s.matched_start>=today()&&isServiceActual(s.details,s));
}
const fields="id,category,destination,origin,from_day::text AS start,until_day::text AS end";
async function binding(pool,role,id){
 const provider=role==='provider';
 const {rows}=await pool.query(provider?'SELECT telegram_refused_chat_id AS chat FROM providers WHERE id=$1':'SELECT telegram_chat_id AS chat FROM clients WHERE id=$1',[id]);
 const chat=String(rows[0]?.chat||'');
 return /^[1-9]\d+$/.test(chat)&&process.env.TELEGRAM_CLIENT_BOT_TOKEN?chat:null;
}
async function scan(pool,send){
 const wishes=(await pool.query('SELECT '+fields+',owner_role,owner_id,lang FROM offer_wishes WHERE '+active)).rows;
 if(!wishes.length)return;
 const offers=await catalogue(pool);
 for(const w of wishes){
  for(const s of offers.filter(o=>matches(w,o))){
   const inserted=await pool.query('INSERT INTO wish_matches(wish_id,service_id) SELECT id,$2 FROM offer_wishes WHERE id=$1 AND '+active+' ON CONFLICT DO NOTHING RETURNING wish_id',[w.id,s.id]);
   if(!inserted.rows.length)continue;
   const chat=await binding(pool,w.owner_role,w.owner_id);
   if(!chat)continue;
   const claim=await pool.query('INSERT INTO wish_delivery SELECT $1,$2 FROM offer_wishes WHERE id=$3 ON CONFLICT DO NOTHING RETURNING chat',[chat,s.id,w.id]);
   if(!claim.rows.length)continue;
   try{await send(chat,s,w.lang)}catch{console.warn('[wishes] Telegram delivery failed, match available on site')}
  }
 }
}
async function notify(chat,s,lang){
 const [heading,open]=({ru:['Есть совпадение по вашей заявке','Открыть предложение'],en:['An offer matches your request','View offer'],uz:['So‘rovingizga mos taklif topildi','Taklifni ochish']})[lang];
 // Pace consecutive matches so one request cannot flood a private chat.
 await new Promise(resolve=>setTimeout(resolve,1100));
 const response=await fetch('https://api.telegram.org/bot'+process.env.TELEGRAM_CLIENT_BOT_TOKEN+'/sendMessage',{
 method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(8000),
 body:JSON.stringify({chat_id:chat,text:'🔔 '+heading+'\n📍 '+displayCity(s.w_to||s.w_country||s.city)+'\n📅 '+s.matched_start.split('-').reverse().join('.'),
 reply_markup:{inline_keyboard:[[{text:open,url:'https://travella.uz/marketplace?opened='+s.id}]]}})});
 if(!response.ok)throw Error();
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
function reject(status){throw Object.assign(new Error('Invalid wish request'),{status})}
async function requests({role,id},body){
 if(!['client','provider'].includes(role)||!id)reject(403);
  await init();
  const owner=[role,id],mine='owner_role=$1 AND owner_id=$2 AND '+active;
  if(body){
   if(body?.close){
    await pool.query('DELETE FROM offer_wishes WHERE '+mine+' AND id=$3',[...owner,body.close]);
   }else if(body?.seen){
    await pool.query('UPDATE wish_matches SET seen=true WHERE wish_id=$3 AND service_id=$4 AND wish_id IN (SELECT id FROM offer_wishes WHERE '+mine+')',[...owner,body.seen,body.service]);
   }else{
    const values=parse(body||{});
    if(!values)reject(400);
    const result=await pool.query('INSERT INTO offer_wishes(owner_role,owner_id,category,destination,origin,from_day,until_day,lang) SELECT $1,$2,$3,$4,$5,$6::date,$7::date,$8 WHERE (SELECT count(*) FROM offer_wishes WHERE '+mine+')<10 ON CONFLICT DO NOTHING RETURNING id',[...owner,...values]);
    if(!result.rows.length)reject(409);
   }
   return {ok:true};
  }
  const wishes=(await pool.query('SELECT '+fields+' FROM offer_wishes WHERE '+mine+' ORDER BY id DESC',owner)).rows;
  if(wishes.length){
   const links=(await pool.query('SELECT * FROM wish_matches WHERE wish_id=ANY($1::bigint[])',[wishes.map(w=>w.id)])).rows;
   const offers=links.length?await catalogue(pool):[];
   for(const w of wishes)w.offers=links.filter(l=>l.wish_id===w.id).flatMap(l=>{
    const s=offers.find(o=>o.id==l.service_id&&matches({...w,owner_role:role,owner_id:id},o));
    return s?[{id:s.id,date:s.matched_start,seen:l.seen,name:typeof s.hotel==='string'?s.hotel.trim().slice(0,120):''}]:[];
   });
  }
  const demand=role==='provider'?(await pool.query('SELECT category,destination,origin,from_day::text AS start,until_day::text AS end,count(*)::int AS amount FROM offer_wishes WHERE '+active+' AND NOT(owner_role=$1 AND owner_id=$2) GROUP BY category,destination,origin,from_day,until_day ORDER BY amount DESC,until_day',owner)).rows:[];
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
module.exports={requests,today,handle,start,parse,matches,scan,schema};
