const {randomBytes,createHash}=require('node:crypto');
const KINDS=['search','card_open','page','private_open','private_start'];
const hash=value=>createHash('sha256').update(String(value)).digest('hex');
const clean=v=>String(v||'').replace(/[<>\u0000-\u001f]/g,' ').slice(0,120);
function safeTarget(value){return /^https:\/\/travella\.uz\/marketplace\?opened=[1-9]\d*$/.test(value)||/^https:\/\/t\.me\/[a-zA-Z0-9_]+\?start=pick_[a-f0-9]{48}$/.test(value);}
function createTelegramSearchAnalytics(pool){
 let ready;
 function initialize(){if(!ready)ready=pool.query(`CREATE TABLE IF NOT EXISTS telegram_search_links(token TEXT PRIMARY KEY,target TEXT NOT NULL,kind TEXT NOT NULL,service_id BIGINT,group_id BIGINT,group_title TEXT NOT NULL DEFAULT '',destination TEXT NOT NULL DEFAULT '',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); CREATE TABLE IF NOT EXISTS telegram_search_events(id BIGSERIAL PRIMARY KEY,event_key TEXT UNIQUE NOT NULL,kind TEXT NOT NULL,service_id BIGINT,group_id BIGINT,group_title TEXT NOT NULL DEFAULT '',destination TEXT NOT NULL DEFAULT '',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); CREATE INDEX IF NOT EXISTS telegram_search_events_created_idx ON telegram_search_events(created_at);`).catch(error=>{ready=null;throw error;});return ready;}
 async function record(value){if(!KINDS.includes(value.kind))return;await initialize();await pool.query(`INSERT INTO telegram_search_events(event_key,kind,service_id,group_id,group_title,destination) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(event_key) DO NOTHING`,[hash(value.key||randomBytes(24).toString('hex')),value.kind,value.serviceId||null,value.groupId||null,clean(value.groupTitle),clean(value.destination)]);}
 async function decorate(view,meta){
  try{await initialize();const extra={...view.extra,reply_markup:{inline_keyboard:await Promise.all(view.extra.reply_markup.inline_keyboard.map(row=>Promise.all(row.map(async button=>{
   if(!button.url||!safeTarget(button.url))return button;const token=randomBytes(16).toString('hex'),id=new URL(button.url).searchParams.get('opened');
   await pool.query('INSERT INTO telegram_search_links(token,target,kind,service_id,group_id,group_title,destination) VALUES($1,$2,$3,$4,$5,$6,$7)',[token,button.url,id?'card_open':'private_open',id?Number(id):null,meta.groupId,clean(meta.groupTitle),clean(meta.destination)]);
   return {...button,url:'https://travella.uz/api/telegram-search/go/'+token};
  }))))}};return {...view,extra};}catch{return view;}
 }
 async function resolve(token){if(!/^[a-f0-9]{32}$/.test(token))return null;await initialize();const r=await pool.query('SELECT * FROM telegram_search_links WHERE token=$1',[token]);return r.rows[0]||null;}
 async function opened(link,visitor,bucket){return record({kind:link.kind,serviceId:link.service_id,groupId:link.group_id,groupTitle:link.group_title,destination:link.destination,key:'open:'+link.token+':'+visitor+':'+bucket});}
 async function privateStarted(token,key){await initialize();const r=await pool.query("SELECT * FROM telegram_search_links WHERE kind='private_open' AND RIGHT(target,53)=$1 ORDER BY created_at DESC LIMIT 1",['pick_'+token]);const link=r.rows[0];if(link)await record({kind:'private_start',groupId:link.group_id,groupTitle:link.group_title,destination:link.destination,key:'start:'+key});}
 async function report({days=30,groupId=null}={}){
  await initialize();const args=[days,groupId],where="created_at >= NOW()-($1::int * INTERVAL '1 day') AND ($2::bigint IS NULL OR group_id=$2::bigint)";
  const [totals,daily,groups,offers,destinations,groupOptions]=await Promise.all([
   pool.query(`SELECT kind,COUNT(*)::int AS count FROM telegram_search_events WHERE ${where} GROUP BY kind`,args),
   pool.query(`SELECT TO_CHAR(created_at AT TIME ZONE 'Asia/Tashkent','YYYY-MM-DD') AS day,kind,COUNT(*)::int AS count FROM telegram_search_events WHERE ${where} GROUP BY day,kind ORDER BY day DESC`,args),
   pool.query(`SELECT group_id,MAX(group_title) AS title,COUNT(*) FILTER(WHERE kind='search')::int AS searches,COUNT(*) FILTER(WHERE kind='card_open')::int AS opens FROM telegram_search_events WHERE ${where} GROUP BY group_id ORDER BY opens DESC,searches DESC LIMIT 100`,args),
   pool.query(`WITH clicks AS (SELECT service_id,COUNT(*)::int AS opens FROM telegram_search_events WHERE ${where} AND kind='card_open' GROUP BY service_id) SELECT clicks.*,s.title FROM clicks LEFT JOIN services s ON s.id=clicks.service_id ORDER BY opens DESC,service_id DESC LIMIT 30`,args),
   pool.query(`SELECT destination,COUNT(*) FILTER(WHERE kind='search')::int AS searches,COUNT(*) FILTER(WHERE kind='card_open')::int AS opens FROM telegram_search_events WHERE ${where} GROUP BY destination ORDER BY opens DESC,searches DESC LIMIT 30`,args)
   ,pool.query("SELECT group_id,MAX(group_title) AS title FROM telegram_search_events WHERE created_at>=NOW()-($1::int*INTERVAL '1 day') GROUP BY group_id ORDER BY title",[days])
  ]);return {days,groupOptions:groupOptions.rows,totals:Object.fromEntries(totals.rows.map(r=>[r.kind,r.count])),daily:daily.rows,groups:groups.rows,offers:offers.rows,destinations:destinations.rows};
 }
 return {initialize,record,decorate,resolve,opened,privateStarted,report};
}
module.exports={createTelegramSearchAnalytics,safeTarget};
