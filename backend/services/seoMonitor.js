const {publicUrl}=require('./seoAudit');
const {isServiceActual}=require('../telegram/helpers/serviceActual');
const schema=`
 ALTER TABLE seo_panel_queue ADD COLUMN IF NOT EXISTS retired_at timestamptz;
 CREATE TABLE IF NOT EXISTS seo_daily(engine text,day date,metrics jsonb NOT NULL,PRIMARY KEY(engine,day));
 CREATE TABLE IF NOT EXISTS seo_incidents(kind text PRIMARY KEY,opened_at timestamptz DEFAULT now(),sent_at timestamptz);
 ALTER TABLE seo_incidents ADD COLUMN IF NOT EXISTS delivery text, ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
`;
const root='https://travella.uz';
async function readMap(path){
 const response=await fetch(root+path,{redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('sitemap unavailable');
 const xml=await response.text();
 if(!xml.trim().endsWith(path==='/sitemap.xml'?'</sitemapindex>':'</urlset>'))throw Error('partial sitemap');
 return Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g),m=>m[1]);
}
async function sitemap(read=readMap){
 const files=await read('/sitemap.xml');
 if(!files.includes(root+'/sitemaps/pages.xml')||!files.some(f=>f.includes('/services-')))throw Error('incomplete map');
 const urls=new Set();
 for(const file of files){
   if(!/^https:\/\/travella\.uz\/sitemaps\/(?:pages|services-\d+)\.xml$/.test(file))throw Error('unexpected map');
   for(const url of await read(file.slice(root.length)))urls.add(publicUrl(url));
 }
 if(!urls.has(root+'/ru')||!urls.has(root+'/en')||!urls.has(root+'/uz'))throw Error('missing home');
 return [...urls];
}
async function reconcile(pool,urls,active){
 const current=urls.filter(url=>{
  const id=url.match(/\/services\/(\d+)(?:-|$)/)?.[1];
  return !id||active.has(Number(id));
 });
 if(active.size&&!current.some(url=>url.includes('/services/')))throw Error('empty service map');
 const db=await pool.connect();
 try{
  await db.query('BEGIN');
  await db.query('SELECT pg_advisory_xact_lock(81260131)');
  const added=await db.query(`INSERT INTO seo_panel_queue(engine,url,source)
   SELECT engine,url,'sitemap' FROM unnest($1::text[]) AS u(url) CROSS JOIN (VALUES ('google'),('yandex')) AS e(engine)
   ON CONFLICT(engine,url) DO UPDATE SET retired_at=NULL,updated_at=now() WHERE seo_panel_queue.retired_at IS NOT NULL`,[current]);
  const removed=await db.query(`UPDATE seo_panel_queue SET retired_at=now() WHERE retired_at IS NULL
    AND (source='sitemap' OR url LIKE 'https://travella.uz/%/services/%') AND NOT(url=ANY($1::text[]))`,[current]);
  const meta={active:current.length,added:added.rowCount,removed:removed.rowCount};
  await db.query(`INSERT INTO seo_panel_settings(key,value) VALUES('catalogue',$1::jsonb)
    ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value`,[JSON.stringify({...meta,at:new Date()})]);
  if(meta.added||meta.removed)await db.query("INSERT INTO seo_panel_events(action,meta) VALUES('catalogue_sync',$1::jsonb)",[JSON.stringify(meta)]);
  await db.query('COMMIT');
 }catch(e){await db.query('ROLLBACK');throw e}finally{db.release()}
}
async function refresh(pool){
 const urls=await sitemap();
 const candidates=urls.map(url=>Number(url.match(/\/services\/(\d+)/)?.[1])).filter(Number.isSafeInteger);
 const {rows}=await pool.query(`SELECT id,category,expiration_at,details FROM services
  WHERE id=ANY($1::bigint[]) AND deleted_at IS NULL AND lower(status) IN ('published','approved','active')
  AND lower(moderation_status) IN ('published','approved','active')`,[candidates]);
 const ids=new Set(rows.filter(row=>isServiceActual(row.details,row)).map(row=>Number(row.id)));
 await reconcile(pool,urls,ids);
}
function target(env){
 const chat=(env.SEO_ALERT_CHAT_ID||env.TELEGRAM_ADMIN_CHAT_IDS||'').trim();
 const token=env.SEO_ALERT_CHAT_ID?env.TELEGRAM_CLIENT_BOT_TOKEN:env.TELEGRAM_BOT_TOKEN||env.TELEGRAM_CLIENT_BOT_TOKEN;
 return /^[1-9]\d+$/.test(chat)&&token?{chat,token}:null;
}
async function incident(pool,kind,message,env=process.env,send=fetch){
 if(!message)return pool.query('DELETE FROM seo_incidents WHERE kind=$1',[kind]);
 const dest=target(env);
 const claim=await pool.query(`INSERT INTO seo_incidents(kind,sent_at) VALUES($1,CASE WHEN $2 THEN now() END)
 ON CONFLICT(kind) DO UPDATE SET sent_at=now() WHERE seo_incidents.sent_at IS NULL AND $2 RETURNING kind`,[kind,!!dest]);
 if(!dest||!claim.rows.length)return;
 try{
  const r=await send('https://api.telegram.org/bot'+dest.token+'/sendMessage',{method:'POST',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(9000),
   body:JSON.stringify({chat_id:dest.chat,text:'⚠️ Travella SEO\n'+message+'\nhttps://travella.uz/ru/admin/operations?tab=seo'})});
  if(!r.ok||!(await r.json()).ok)throw Error('telegram');
 }catch{await pool.query('UPDATE seo_incidents SET sent_at=NULL WHERE kind=$1',[kind])}
}
async function syncAlert(pool,engine,code,env=process.env,send=fetch){
 const name=engine==='google'?'Google Search Console':'Яндекс Вебмастер';
 const kind=engine+'-api',dest=target(env);
 const reasons={
  provider_unavailable:'Сервис временно недоступен',invalid_response:'Сервис вернул некорректный ответ',
  authorization_required:'Требуется повторная авторизация',access_denied:'Нет доступа к отчётам',
  daily_budget_reached:'Исчерпан дневной лимит проверок',quota_exceeded:'Исчерпана квота API',
  missing_credentials:'Проверьте настройки подключения',interrupted:'Проверка прервалась'
 };
 if(!dest)return;
 // Claim a transition atomically across processes. Never replay an ambiguous send.
 await pool.query("DELETE FROM seo_incidents WHERE kind=$1 AND delivery='closing' AND claimed_at<now()-interval '2 minutes'",[kind]);
 await pool.query("UPDATE seo_incidents SET delivery=NULL,sent_at=claimed_at WHERE kind=$1 AND delivery='sending' AND claimed_at<now()-interval '2 minutes'",[kind]);
 if(!code)await pool.query("DELETE FROM seo_incidents WHERE kind=$1 AND sent_at IS NULL AND delivery IS NULL",[kind]);
 const claim=code
  ?await pool.query("INSERT INTO seo_incidents(kind,delivery,claimed_at) VALUES($1,'sending',now()) ON CONFLICT(kind) DO UPDATE SET delivery='sending',claimed_at=now() WHERE seo_incidents.sent_at IS NULL AND seo_incidents.delivery IS NULL RETURNING kind",[kind])
  :await pool.query("UPDATE seo_incidents SET delivery='closing',claimed_at=now() WHERE kind=$1 AND sent_at IS NOT NULL AND delivery IS NULL RETURNING kind",[kind]);
 if(!claim.rows.length)return;
 const text=(code?'⚠️ Сбой обновления · '+name+'\n'+(reasons[code]||'Не удалось обновить отчёт')+'.':'✅ Обновление восстановлено · '+name+'\nДанные успешно обновлены.')+
  '\n🕒 '+new Date().toLocaleString('ru-RU',{timeZone:'Asia/Tashkent'})+' (Ташкент)\nhttps://travella.uz/ru/admin/operations?tab=seo';
 let rejected=false;
 try{
  const response=await send('https://api.telegram.org/bot'+dest.token+'/sendMessage',{method:'POST',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(9000),body:JSON.stringify({chat_id:dest.chat,text,disable_web_page_preview:true})});
  rejected=(await response.json()).ok===false;
 }catch{console.warn('[seo] Telegram delivery uncertain',kind)}
 if(rejected){
  await pool.query('UPDATE seo_incidents SET delivery=NULL WHERE kind=$1',[kind]);
  console.warn('[seo] Telegram rejected notification',kind);
 }else if(code)await pool.query("UPDATE seo_incidents SET sent_at=now(),delivery=NULL WHERE kind=$1 AND delivery='sending'",[kind]);
 else await pool.query("DELETE FROM seo_incidents WHERE kind=$1 AND delivery='closing'",[kind]);
}
async function record(pool,engine,summary){
 const indexed=engine==='google'?summary.urlStatuses.find(s=>s.status==='indexed')?.count||0:summary.summary?.indexed;
 const metrics={...summary.performance,indexed,queries:summary.queries??null};
 const last=await pool.query('SELECT metrics FROM seo_daily WHERE engine=$1 ORDER BY day DESC LIMIT 1',[engine]);
 await pool.query(`INSERT INTO seo_daily VALUES($1,(now() AT TIME ZONE 'Asia/Tashkent')::date,$2::jsonb)
 ON CONFLICT(engine,day) DO UPDATE SET metrics=EXCLUDED.metrics`,[engine,JSON.stringify(metrics)]);
 const old=last.rows[0]?.metrics?.indexed;
 const blocked=summary.urlStatuses.find(s=>s.status==='blocked')?.count||0;
 await incident(pool,engine+'-queries',summary.queries===null?engine+' · не удалось получить поисковые запросы':null);
 if(engine==='google'){
  const result=await pool.query("SELECT count(*)::int n FROM seo_panel_queue q JOIN seo_panel_url_observations o USING(engine,url) WHERE q.engine='google' AND q.retired_at IS NULL AND q.url NOT LIKE '%/services/%' AND o.status='not_indexed'");
  await incident(pool,'google-pages',result.rows[0].n?'Google · основных страниц и направлений вне индекса: '+result.rows[0].n:null);
 }
 await incident(pool,engine+'-blocked',blocked?engine+' · заблокированных URL: '+blocked:null);
 if(indexed!=null&&old!=null){
  if(indexed<old)await incident(pool,engine+'-index',engine+' · страниц в индексе: '+old+' → '+indexed);
  if(indexed>old)await incident(pool,engine+'-index',null);
 }
 await pool.query("DELETE FROM seo_daily WHERE day<CURRENT_DATE-95");
}
async function insights(pool){
 const daily=await pool.query("SELECT engine,day::text,metrics FROM seo_daily WHERE day >= (now() AT TIME ZONE 'Asia/Tashkent')::date-31 ORDER BY day DESC");
 const issues=await pool.query('SELECT kind,opened_at,sent_at FROM seo_incidents');
 const sync=await pool.query("SELECT value FROM seo_panel_settings WHERE key='catalogue'");
 return {daily:daily.rows,issues:issues.rows,alerts:!!target(process.env),catalogue:sync.rows[0]?.value};
}
module.exports={syncAlert,schema,sitemap,reconcile,refresh,incident,record,insights};
