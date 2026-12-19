const monitor=require('./seoMonitor');
const {createSearchApis,SearchApiError}=require('./seoSearchApis');
const {publicUrl}=require('./seoAudit');
const ENGINES=['google','yandex'];
function createSeoAutoSync(pool,{apis=createSearchApis(),clock=Date.now,wait=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 let ready,timer,bootTimer;
 async function ensure(){
  if(ready)return ready;
  ready=pool.query(`CREATE TABLE IF NOT EXISTS seo_panel_sync_runs(
    id BIGSERIAL PRIMARY KEY,engine TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'running',actor_id BIGINT,
    error_code TEXT,progress INT NOT NULL DEFAULT 0,total INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),finished_at TIMESTAMPTZ);
    CREATE TABLE IF NOT EXISTS seo_panel_sync_health(engine TEXT PRIMARY KEY,last_success_at TIMESTAMPTZ,
    next_run_at TIMESTAMPTZ,last_error_code TEXT,snapshot JSONB);
    CREATE TABLE IF NOT EXISTS seo_panel_url_observations(engine TEXT NOT NULL,url TEXT NOT NULL,
    status TEXT NOT NULL,reason TEXT NOT NULL DEFAULT '',details JSONB NOT NULL DEFAULT '{}'::jsonb,
    checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(engine,url));
    CREATE TABLE IF NOT EXISTS seo_panel_api_usage(engine TEXT NOT NULL,day DATE NOT NULL,used INT NOT NULL DEFAULT 0,PRIMARY KEY(engine,day));
    CREATE INDEX IF NOT EXISTS seo_panel_sync_run_engine ON seo_panel_sync_runs(engine,id DESC);`).catch(e=>{ready=null;throw e;});return ready;
 }
 async function describe(){
  await ensure();
  await pool.query("UPDATE seo_panel_sync_runs SET state='failed',error_code='interrupted',finished_at=NOW() WHERE state='running' AND created_at<NOW()-INTERVAL '10 minutes'");
  const [health,running]=await Promise.all([pool.query('SELECT * FROM seo_panel_sync_health'),pool.query("SELECT * FROM seo_panel_sync_runs WHERE state='running' ORDER BY id DESC")]);
  return Object.fromEntries(ENGINES.map(engine=>{const h=health.rows.find(r=>r.engine===engine),job=running.rows.find(r=>r.engine===engine),configured=apis.configured(engine);
   return [engine,{configured,mode:'readonly',state:!configured?'missing_credentials':job?'running':h?.last_error_code?'error':h?.last_success_at?'connected':'ready',
    lastSuccessAt:h?.last_success_at||null,nextRunAt:h?.next_run_at||null,errorCode:h?.last_error_code||null,snapshot:h?.snapshot||null,
    running:job?{id:job.id,progress:job.progress,total:job.total}:null}];
  }));
 }
 async function observation(engine,url,data){
  await pool.query(`INSERT INTO seo_panel_url_observations(engine,url,status,reason,details) VALUES($1,$2,$3,$4,$5::jsonb)
    ON CONFLICT(engine,url) DO UPDATE SET status=EXCLUDED.status,reason=EXCLUDED.reason,details=EXCLUDED.details,checked_at=NOW()`,
    [engine,url,data.status,data.reason,JSON.stringify(data.details||{})]);
 }
 async function retry(read,deadline){
  for(let attempt=0;;attempt++){
   try{return await read();}
   catch(e){
    if(!(e instanceof SearchApiError)||!['provider_unavailable','invalid_response'].includes(e.code)
       ||attempt>=2||clock()>=deadline)throw e;
    await wait(1000*2**attempt+Math.floor(Math.random()*500));
   }
  }
 }
 async function notify(engine,code){
  try{await monitor.syncAlert(pool,engine,code);}
  catch{console.error('[seo-sync] notification unavailable',engine)}
 }
 async function perform(job){
  const deadline=clock()+7*60*1000;
  try{
   const {rows}=await pool.query(`SELECT q.url FROM (SELECT DISTINCT url FROM seo_panel_queue WHERE retired_at IS NULL AND engine=$1) q
    LEFT JOIN seo_panel_url_observations o ON o.engine=$1 AND o.url=q.url
    ORDER BY o.checked_at ASC NULLS FIRST,CASE WHEN q.url LIKE '%/services/%' THEN 1 ELSE 0 END,q.url LIMIT $2`,[job.engine,job.limit]);
   const urls=rows.map(r=>r.url).filter(url=>{try{publicUrl(url);return true;}catch{return false;}});
   await pool.query('UPDATE seo_panel_sync_runs SET total=$2 WHERE id=$1',[job.id,urls.length]);
   let report,summary;
   if(job.engine==='google')summary=await retry(()=>apis.googleSummary(),deadline);
   else{report=await retry(()=>apis.yandexSummary(),deadline);summary={queries:report.queries,source:report.source,scope:report.scope,summary:report.summary,performance:report.performance,period:report.period,samples:{inSearch:report.inSearch.items.length,events:report.events.items.length,truncated:report.inSearch.truncated||report.events.truncated}};}
   let checked=0;
   // Each attempt consumes its own inspection budget. Persist successes before moving on.
   async function inspect(url){
    const data=await retry(async()=>{
     const used=await pool.query(`INSERT INTO seo_panel_api_usage(engine,day,used) VALUES('google',CURRENT_DATE,1)
       ON CONFLICT(engine,day) DO UPDATE SET used=seo_panel_api_usage.used+1 WHERE seo_panel_api_usage.used<1000 RETURNING used`);
     if(!used.rows.length)throw new SearchApiError('daily_budget_reached',429);
     return apis.googleInspect(url);
    },deadline);
    await observation(job.engine,url,data);
   }
   const width=job.engine==='google'?3:1;
   for(let i=0;i<urls.length;i+=width){
    if(clock()>=deadline)break;
    const results=await Promise.allSettled(urls.slice(i,i+width).map(url=>
     job.engine==='google'?inspect(url):observation(job.engine,url,apis.yandexObservation(url,report))));
    checked+=results.filter(r=>r.status==='fulfilled').length;
    const failures=results.filter(r=>r.status==='rejected');
    if(failures.length||width>1||i%5===0||checked===urls.length)
     await pool.query('UPDATE seo_panel_sync_runs SET progress=$2 WHERE id=$1',[job.id,checked]);
    const fatal=failures.find(r=>!(r.reason instanceof SearchApiError)||!['provider_unavailable','invalid_response'].includes(r.reason.code));
    if(fatal)throw fatal.reason;
    if(failures.length===results.length)throw failures[0].reason;
    if(width>1)await wait(350);
   }
   const remaining=urls.length-checked;
   if(remaining)await pool.query('UPDATE seo_panel_sync_runs SET progress=$2 WHERE id=$1',[job.id,checked]);
   const statuses=await pool.query('SELECT status,COUNT(*)::int count FROM seo_panel_url_observations WHERE engine=$1 AND url IN (SELECT url FROM seo_panel_queue WHERE engine=$1 AND retired_at IS NULL) GROUP BY status',[job.engine]);
   summary={...summary,checkedAt:new Date().toISOString(),checkedThisRun:checked,remaining,urlStatuses:statuses.rows};
   await monitor.record(pool,job.engine,summary);
   await pool.query(`INSERT INTO seo_panel_sync_health(engine,last_success_at,next_run_at,snapshot)
     VALUES($1,NOW(),NOW()+CASE WHEN $3::boolean THEN INTERVAL '15 minutes' ELSE INTERVAL '6 hours' END,$2::jsonb) ON CONFLICT(engine) DO UPDATE SET
     last_success_at=NOW(),next_run_at=EXCLUDED.next_run_at,last_error_code=NULL,snapshot=EXCLUDED.snapshot`,[job.engine,JSON.stringify(summary),remaining>0]);
   await pool.query("UPDATE seo_panel_sync_runs SET state=CASE WHEN $2::boolean THEN 'partial' ELSE 'completed' END,finished_at=NOW() WHERE id=$1",[job.id,remaining>0]);
   await pool.query("INSERT INTO seo_panel_events(actor_id,action,engine,meta) VALUES($1,'api_sync_completed',$2,$3::jsonb)",[job.actorId,job.engine,JSON.stringify({source:summary.source,checked,remaining})]);
   if(!remaining)await notify(job.engine,null);
  }catch(e){
   const code=e instanceof SearchApiError?e.code:'sync_failed';
   await pool.query("UPDATE seo_panel_sync_runs SET state='failed',error_code=$2,finished_at=NOW() WHERE id=$1",[job.id,code]);
   await pool.query(`INSERT INTO seo_panel_sync_health(engine,last_error_code,next_run_at)
     VALUES($1,$2,NOW()+CASE WHEN $2 IN ('quota_exceeded','daily_budget_reached') THEN INTERVAL '24 hours' WHEN $2 IN ('provider_unavailable','invalid_response','sync_failed') THEN INTERVAL '15 minutes' ELSE INTERVAL '6 hours' END)
     ON CONFLICT(engine) DO UPDATE SET last_error_code=EXCLUDED.last_error_code,next_run_at=EXCLUDED.next_run_at`,[job.engine,code]);
   await pool.query("INSERT INTO seo_panel_events(actor_id,action,engine,meta) VALUES($1,'api_sync_failed',$2,$3::jsonb)",[job.actorId,job.engine,JSON.stringify({errorCode:code})]);
   await notify(job.engine,code);
  }
 }
 async function start(engine,actorId=null,scheduled=false){
  if(!ENGINES.includes(engine))throw new SearchApiError('invalid_engine',400);
  if(!apis.configured(engine))throw new SearchApiError('missing_credentials',400);
  await ensure();const db=await pool.connect();let id,limit;
  try{
   await db.query('BEGIN');await db.query('SELECT pg_advisory_xact_lock(72643,hashtext($1))',[engine]);
   await db.query("UPDATE seo_panel_sync_runs SET state='failed',error_code='interrupted',finished_at=NOW() WHERE state='running' AND created_at<NOW()-INTERVAL '10 minutes'");
   const active=await db.query("SELECT id FROM seo_panel_sync_runs WHERE engine=$1 AND (state='running' OR created_at>NOW()-INTERVAL '15 minutes') LIMIT 1",[engine]);
   if(active.rows.length)throw new SearchApiError('sync_recent_or_running',429);
   const health=await db.query('SELECT next_run_at,last_error_code,snapshot FROM seo_panel_sync_health WHERE engine=$1',[engine]);
   if(health.rows[0]?.next_run_at&&+new Date(health.rows[0].next_run_at)>Date.now()&&(scheduled||['quota_exceeded','daily_budget_reached'].includes(health.rows[0].last_error_code)))throw new SearchApiError('sync_not_due',429);
   const cap=engine==='google'?100:10000;
   limit=Math.min(cap,Number(health.rows[0]?.snapshot?.remaining)||cap);
   id=(await db.query('INSERT INTO seo_panel_sync_runs(engine,actor_id) VALUES($1,$2) RETURNING id',[engine,actorId])).rows[0].id;
   await db.query('COMMIT');
  }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
  setImmediate(()=>perform({id,engine,actorId,limit}).catch(()=>console.error('[seo-sync] persistence failure',id)));
  return {ok:true,jobId:id,state:'running'};
 }
 function schedule(ensurePanel){
  if(process.env.SEO_AUTO_SYNC_ENABLED==='0'||timer)return;
  const tick=async()=>{try{await ensurePanel();await ensure();
   const stale=await pool.query("SELECT DISTINCT ON (engine) engine,state,error_code,created_at<NOW()-INTERVAL '10 minutes' AS overdue, EXISTS(SELECT 1 FROM seo_incidents i WHERE i.kind=engine||'-api' AND i.opened_at<=finished_at) AS can_close FROM seo_panel_sync_runs ORDER BY engine,id DESC");
   for(const row of stale.rows){
    if((row.state==='running'&&row.overdue)||row.state==='failed')await notify(row.engine,row.error_code||'interrupted');
    else if(row.state==='completed'&&row.can_close&&apis.configured(row.engine))await notify(row.engine,null);
   }
   try{await monitor.refresh(pool);await monitor.incident(pool,'catalogue',null)}
   catch{await monitor.incident(pool,'catalogue','Ошибка обновления очереди URL. Предыдущие записи сохранены.')}
   for(const engine of ENGINES){if(!apis.configured(engine))await notify(engine,'missing_credentials');if(apis.configured(engine))await start(engine,null,true).catch(e=>{if(!(e instanceof SearchApiError))console.error('[seo-sync] scheduler unavailable');});}}catch{console.error('[seo-sync] scheduler initialization failed');}};
  bootTimer=setTimeout(tick,10000);bootTimer.unref?.();timer=setInterval(tick,15*60*1000);timer.unref?.();
 }
 function stop(){clearTimeout(bootTimer);clearInterval(timer);timer=null;}
 return {ensure,describe,start,schedule,stop};
}
module.exports={createSeoAutoSync};
