const {probe, unseal} = require('../routes/cloudPanel');
const {randomUUID} = require('node:crypto');
const interval = 120000;
const failed = new Set(['FAILED','ERROR','CRASHED','REMOVED','CANCELED','CANCELLED','SKIPPED','BLOCKED']);
const healthy = new Set(['READY','SUCCESS']);
const url = 'https://travella.uz/ru/admin/operations?tab=cloud';

function destination(env) {
  const chat = (env.CLOUD_ALERT_CHAT_ID || env.SEO_ALERT_CHAT_ID || env.TELEGRAM_ADMIN_CHAT_IDS || '').trim();
  const token = env.SEO_ALERT_CHAT_ID && !env.CLOUD_ALERT_CHAT_ID ? env.TELEGRAM_CLIENT_BOT_TOKEN :
    env.TELEGRAM_BOT_TOKEN || env.TELEGRAM_CLIENT_BOT_TOKEN;
  return /^[1-9]\d+$/.test(chat) && token ? {chat,token} : null;
}

// A building deployment is neither a failure nor proof of recovery.
function advance(previous, reading, now) {
  const state = {...previous};
  const events = [];
  state.at = now;
  state.errors = reading ? 0 : (state.errors || 0)+1;
  function change(kind, bad) {
    if (Boolean(state[kind]) === bad) return;
    if (bad) state[kind] = {since:now, id:randomUUID()};
    events.push({kind,bad,...state[kind],at:now,status:reading?.status});
    if (!bad) delete state[kind];
  }
  if (reading || state.errors >= 2) change('api', !reading);
  if (reading && (failed.has(reading.status) || healthy.has(reading.status)))
    change('deploy',failed.has(reading.status));
  return {state,events};
}

async function setup(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS cloud_notifications (
    event_key text PRIMARY KEY, provider text NOT NULL, payload jsonb NOT NULL,
    created_at timestamptz DEFAULT clock_timestamp(), delivery text DEFAULT 'pending',
    retry_at timestamptz DEFAULT now(), attempts int DEFAULT 0, message_id bigint
  )`);
}
async function enqueue(db,provider,events) {
  for (const event of events) {
    await db.query(`INSERT INTO cloud_notifications(event_key,provider,payload)
      VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,[event.id+':'+event.bad,provider,event]);
  }
}
async function deliver(pool,provider,env=process.env,send=fetch) {
  const dest=destination(env);
  if (!dest) return;
  // Claim before calling Telegram. Never replay a timeout or a lost response.
  for (let i=0;i<6;i++) {
    const {rows:[row]}=await pool.query(`UPDATE cloud_notifications SET delivery='unknown', attempts=attempts+1
      WHERE event_key=(SELECT event_key FROM cloud_notifications WHERE provider=$1 AND delivery='pending'
        ORDER BY created_at LIMIT 1) AND delivery='pending' AND retry_at<=now() RETURNING *`,[provider]);
    if (!row) break;
    const e=row.payload;
    const name=provider.endsWith('railway')?'Railway':'Vercel';
    const subject=e.kind==='api'?'проверка API':'развёртывание';
    const minutes=Math.max(0,Math.round((Date.parse(e.at)-Date.parse(e.since))/60000));
    const text=(provider.startsWith('test-')?'🧪 ТЕСТ · Рабочие сервисы не затронуты\n':'')+
      (e.bad?'⚠️ Сбой':'✅ Восстановлено')+' · Travella · '+name+'\n'+subject+
      (e.kind==='deploy'?' · '+e.status:'')+(!e.bad?'\nДлительность: '+minutes+' мин.':'')+'\n'+url;
    let body;
    try {
      const r=await send('https://api.telegram.org/bot'+dest.token+'/sendMessage',{
        method:'POST',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(8000),
        body:JSON.stringify({chat_id:dest.chat,text,disable_web_page_preview:true})
      });
      body=await r.json();
    } catch { break; }
    if (body.ok && body.result?.message_id) {
      await pool.query("UPDATE cloud_notifications SET delivery='sent',message_id=$2 WHERE event_key=$1",
        [row.event_key,body.result.message_id]);
    } else if (body.ok===false) {
      const retry=body.error_code===429 && row.attempts<4;
      await pool.query("UPDATE cloud_notifications SET delivery=$2,retry_at=now()+$3*interval '1 second' WHERE event_key=$1",
        [row.event_key,retry?'pending':'rejected',Number(body.parameters?.retry_after)||120]);
      break;
    }
  }
}
async function check(pool,provider,env) {
  const {rows:[row]}=await pool.query('SELECT * FROM admin_cloud_connections WHERE provider=$1',[provider]);
  if (!row) return;
  if (Date.now()-Date.parse(row.snapshot.monitor?.at)<interval-5000) return;
  let reading;
  try {
    reading=await probe(provider,row.target,unseal(Buffer.from(env.CLOUD_CONNECTION_KEY,'base64'),provider,row.sealed));
  } catch { reading=null; }
  const {state,events}=advance(row.snapshot.monitor,reading,new Date().toISOString());
  const db=await pool.connect();
  try {
    await db.query('BEGIN');
    const result=await db.query(`UPDATE admin_cloud_connections SET snapshot=$1
      WHERE provider=$2 AND revision=$3 AND snapshot=$4::jsonb`,
      [{...(reading||row.snapshot),monitor:state},provider,row.revision,row.snapshot]);
    if (result.rowCount) await enqueue(db,provider,events);
    await db.query('COMMIT');
  } catch(err) {await db.query('ROLLBACK'); throw err;}
  finally {db.release();}
}
function start(pool,env=process.env) {
  if (!env.CLOUD_CONNECTION_KEY || !env.CLOUD_OWNER_ID) return;
  async function tick(){
    try {
      await setup(pool);
      await Promise.allSettled(['railway','vercel'].map(async p=>{
        try {await check(pool,p,env);await deliver(pool,p,env);}
        catch {console.warn('Cloud monitor unavailable:',p);}
      }));
    } catch {console.warn('Cloud monitor storage unavailable');}
  }
  setTimeout(()=>{
    tick();
    setInterval(tick,interval).unref();
  },10000).unref();
}

// Separate keys and synthetic readings. Repeating the test on the same UTC day is safe.
async function testAlerts(pool,env) {
  if(!destination(env)) throw Error('destination');
  await setup(pool);
  return Promise.all(['railway','vercel'].map(async name=>{
    const provider='test-'+name;
    const key=provider+'-'+new Date().toISOString().slice(0,10);
    let monitor;
    for(const status of ['ERROR','ERROR','READY','READY']){
      const {state,events}=advance(monitor,{status},new Date().toISOString());
      monitor=state;
      await enqueue(pool,provider,events.map(e=>({...e,id:key})));
    }
    await deliver(pool,provider,env);
    const {rows}=await pool.query(`SELECT delivery,message_id FROM cloud_notifications
      WHERE event_key IN ($1,$2)`,[key+':true',key+':false']);
    return {name,sent:rows.filter(r=>r.delivery==='sent').length,total:rows.length};
  }));
}
module.exports={start,advance,deliver,testAlerts,destination};
