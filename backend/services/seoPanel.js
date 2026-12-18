const monitor=require('./seoMonitor');
const seed = require('../data/seo-panel-seed.json');
const { publicUrl, auditSite } = require('./seoAudit');
const STATUSES = ['pending','accepted','already_indexed','excluded','daily_quota_exceeded','submission_error'];
function normalizeEntry(row, engine = 'google') {
  if(!row||typeof row!=='object'||Array.isArray(row))throw new Error('Укажите корректную запись URL.');
  if (!['google','yandex'].includes(engine)) throw new Error('Выберите Google или Яндекс.');
  let url;
  try { url = publicUrl(row.url); } catch { throw new Error('Укажите публичный URL Travella на RU, UZ или EN.'); }
  const status = row.status === 'accepted_previous' ? 'accepted' : row.status || 'pending';
  if (!STATUSES.includes(status)) throw new Error('Неизвестный статус.');
  return { engine, url, status, reason: String(row.reason || '').slice(0, 1200), evidence: String(row.confirmation || row.evidence || '').slice(0, 1500),
    recordedAt: row.acceptedAt || row.recorded_at || row.checkedAt || null };
}
function createSeoPanel(pool, { audit = auditSite, sync, oauth = require('./seoGoogleOAuth').createGoogleOAuth(pool) } = {}) {
  sync=sync||require('./seoAutoSync').createSeoAutoSync(pool,{apis:require('./seoSearchApis').createSearchApis({oauth})});
  let initialized;
  async function ensure() {
    if (initialized) return initialized;
    initialized = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS seo_panel_queue (
        id BIGSERIAL PRIMARY KEY, engine TEXT NOT NULL, url TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
        reason TEXT NOT NULL DEFAULT '', evidence TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'admin',
        recorded_at TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(engine,url));
        CREATE TABLE IF NOT EXISTS seo_panel_events (
        id BIGSERIAL PRIMARY KEY, actor_id BIGINT, action TEXT NOT NULL, engine TEXT, url TEXT,
        meta JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
        CREATE TABLE IF NOT EXISTS seo_panel_audits (
        id BIGSERIAL PRIMARY KEY, actor_id BIGINT, state TEXT NOT NULL DEFAULT 'running',
        result JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), finished_at TIMESTAMPTZ);
        CREATE TABLE IF NOT EXISTS seo_panel_settings (key TEXT PRIMARY KEY, value JSONB NOT NULL);
        CREATE INDEX IF NOT EXISTS seo_panel_queue_status ON seo_panel_queue(engine,status); ${monitor.schema}`);
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(72642, 1)');
        const found = await db.query("SELECT key FROM seo_panel_settings WHERE key='seed_v1'");
        if (!found.rows.length) {
          for (const row of seed.rows) {
            const e = normalizeEntry(row);
            await db.query(`INSERT INTO seo_panel_queue(engine,url,status,reason,evidence,source,recorded_at)
              VALUES($1,$2,$3,$4,$5,'journal_2026_12_15',$6) ON CONFLICT(engine,url) DO NOTHING`,
              [e.engine,e.url,e.status,e.reason,e.evidence,e.recordedAt]);
          }
          await db.query("INSERT INTO seo_panel_settings(key,value) VALUES('seed_v1',$1::jsonb)", [JSON.stringify({ importedAt: new Date().toISOString(), sourceDate: seed.checkedAt, google: seed.google })]);
          await db.query("INSERT INTO seo_panel_events(action,meta) VALUES('journal_imported',$1::jsonb)", [JSON.stringify({ count: seed.rows.length, sourceDate: seed.checkedAt, source: 'existing_verified_journal' })]);
        }
        await db.query('COMMIT');
      } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
    })().catch(e => { initialized = null; throw e; });
    return initialized;
  }
  async function dashboard() {
    await ensure();
    const connections = await sync.describe();
    connections.google.oauth=await oauth.metadata();
    await pool.query("UPDATE seo_panel_audits SET state='failed',finished_at=NOW() WHERE state='running' AND created_at<NOW()-INTERVAL '5 minutes'");
    const [queue, history, lastAudit, settings, latestAudit, totals, observations] = await Promise.all([
      pool.query("SELECT q.*,o.status api_status,o.reason api_reason,o.checked_at api_checked_at FROM seo_panel_queue q LEFT JOIN seo_panel_url_observations o ON o.engine=q.engine AND o.url=q.url WHERE q.retired_at IS NULL ORDER BY CASE WHEN q.status IN ('pending','daily_quota_exceeded','submission_error') THEN 0 ELSE 1 END,q.updated_at DESC,q.id DESC"),
      pool.query('SELECT * FROM seo_panel_events ORDER BY id DESC LIMIT 100'),
      pool.query("SELECT * FROM seo_panel_audits WHERE state='completed' ORDER BY id DESC LIMIT 1"),
      pool.query("SELECT key,value FROM seo_panel_settings WHERE key IN ('seed_v1','google_report','yandex_report')"),
      pool.query('SELECT * FROM seo_panel_audits ORDER BY id DESC LIMIT 1'),
      pool.query('SELECT engine,status,COUNT(*)::int count FROM seo_panel_queue WHERE retired_at IS NULL GROUP BY engine,status'),
      pool.query('SELECT engine,url,status,reason,checked_at FROM seo_panel_url_observations WHERE url IN (SELECT url FROM seo_panel_queue WHERE retired_at IS NULL) ORDER BY checked_at DESC')]);
    const values = Object.fromEntries(settings.rows.map(r=>[r.key,r.value]));
    return { insights:await monitor.insights(pool),queue: queue.rows, observations:observations.rows, history: history.rows, audit: lastAudit.rows[0] || null,
      imported: { ...values.seed_v1, google: values.google_report || values.seed_v1?.google, yandex: values.yandex_report || null }, connections,
      runningAudit: latestAudit.rows[0]?.state==='running'?latestAudit.rows[0]:null,
      auditFailed: latestAudit.rows[0]?.state==='failed', totals:totals.rows,
      limit: 1000, note: 'Журнал отправки и статусы API показаны отдельно. Техническая проверка не подтверждает индексацию.' };
  }
  async function update(row, actorId) {
    const entry = normalizeEntry(row, row.engine);
    if (entry.status === 'accepted' && (row.confirmed!==true || !entry.evidence.trim())) throw new Error('Подтвердите сообщение поисковика о приёме и укажите подтверждение.');
    if (entry.status === 'already_indexed' && row.confirmed!==true) throw new Error('Подтвердите, что поисковик показывает страницу в индексе.');
    if (entry.status === 'excluded' && !entry.reason) throw new Error('Укажите причину исключения.');
    await ensure();
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock(72642, hashtext($1))', [entry.engine + entry.url]);
      const old = await db.query('SELECT * FROM seo_panel_queue WHERE engine=$1 AND url=$2 FOR UPDATE', [entry.engine,entry.url]);
      if (old.rows[0]?.status === 'already_indexed' || old.rows[0]?.status === 'accepted' && entry.status !== 'already_indexed') throw new Error('Результат уже подтверждён. Для принятого запроса можно только подтвердить появление в индексе.');
      await db.query(`INSERT INTO seo_panel_queue(engine,url,status,reason,evidence,recorded_at) VALUES($1,$2,$3,$4,$5,NOW())
        ON CONFLICT(engine,url) DO UPDATE SET status=EXCLUDED.status,reason=EXCLUDED.reason,evidence=EXCLUDED.evidence,
        source='admin',recorded_at=NOW(),updated_at=NOW()`, [entry.engine,entry.url,entry.status,entry.reason,entry.evidence]);
      await db.query(`INSERT INTO seo_panel_events(actor_id,action,engine,url,meta) VALUES($1,'status_recorded',$2,$3,$4::jsonb)`,
        [actorId,entry.engine,entry.url,JSON.stringify({ before: old.rows[0]?.status || null, after: entry.status, reason: entry.reason, evidence: entry.evidence, source: 'manual_confirmation' })]);
      await db.query('COMMIT'); return { ok: true };
    } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
  }
  function importEntries(payload) {
    if (!Array.isArray(payload?.rows) || !payload.rows.length || payload.rows.length > 500) throw new Error('Журнал должен содержать от 1 до 500 строк.');
    const entries = payload.rows.map(r => normalizeEntry({ ...r, confirmation: r.confirmation || payload.confirmation,
      checkedAt: r.checkedAt || payload.checkedAt }, r.engine || payload.engine || 'google'));
    if (entries.some(e => e.recordedAt && (!Number.isFinite(Date.parse(e.recordedAt)) || Date.parse(e.recordedAt)>Date.now()+60000))) throw new Error('Укажите корректную дату в журнале, не из будущего.');
    for (const e of entries) if (e.status === 'accepted' && !e.evidence) throw new Error('Для принятых запросов в журнале нужно подтверждение поисковика.');
    for (const e of entries) if(e.status==='excluded'&&!e.reason)throw new Error('Укажите причину исключения URL в журнале.');
    const unique=new Map();
    for(const e of entries){const key=e.engine+e.url;if(unique.has(key)&&JSON.stringify(unique.get(key))!==JSON.stringify(e))throw new Error('Журнал содержит разные результаты для одного URL. Устраните конфликт.');unique.set(key,e);}
    return {entries:[...unique.values()],duplicates:entries.length-unique.size};
  }
  async function previewJournal(payload) {
    const {entries,duplicates}=importEntries(payload);await ensure();
    const current=(await pool.query('SELECT engine,url,status,reason,evidence,recorded_at FROM seo_panel_queue')).rows;
    const summary={added:0,updated:0,skipped:0,duplicates,total:entries.length};
    for(const e of entries){const old=current.find(r=>r.engine===e.engine&&r.url===e.url);
      if(!old)summary.added++;
      else if(old.status==='already_indexed'||old.status==='accepted'&&e.status!=='already_indexed'||old.recorded_at&&(!e.recordedAt||Date.parse(e.recordedAt)<+new Date(old.recorded_at))||old.status===e.status&&old.reason===e.reason&&old.evidence===e.evidence&&(old.recorded_at?+new Date(old.recorded_at):null)===(e.recordedAt?Date.parse(e.recordedAt):null))summary.skipped++;
      else summary.updated++;
    }
    return {ok:true,summary};
  }
  async function importJournal(payload, actorId) {
    const {entries}=importEntries(payload);
    await ensure(); const db = await pool.connect();
    try {
      await db.query('BEGIN'); let count = 0;
      for (const e of entries) {
        const r = await db.query(`INSERT INTO seo_panel_queue(engine,url,status,reason,evidence,source,recorded_at)
          VALUES($1,$2,$3,$4,$5,'journal_import',$6) ON CONFLICT(engine,url) DO UPDATE SET
          status=EXCLUDED.status,reason=EXCLUDED.reason,evidence=EXCLUDED.evidence,source='journal_import',recorded_at=EXCLUDED.recorded_at,updated_at=NOW()
          WHERE (seo_panel_queue.status NOT IN ('accepted','already_indexed') OR seo_panel_queue.status='accepted' AND EXCLUDED.status='already_indexed')
          AND (seo_panel_queue.recorded_at IS NULL OR EXCLUDED.recorded_at >= seo_panel_queue.recorded_at)
          AND (seo_panel_queue.status,seo_panel_queue.reason,seo_panel_queue.evidence,seo_panel_queue.recorded_at)
          IS DISTINCT FROM (EXCLUDED.status,EXCLUDED.reason,EXCLUDED.evidence,EXCLUDED.recorded_at)`,
          [e.engine,e.url,e.status,e.reason,e.evidence,e.recordedAt]); count += r.rowCount;
      }
      await db.query("INSERT INTO seo_panel_events(actor_id,action,meta) VALUES($1,'journal_imported',$2::jsonb)", [actorId,JSON.stringify({ count, source: 'admin_import' })]);
      await db.query('COMMIT'); return { ok: true, count };
    } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
  }
  async function reserveAudit(actorId, urls) {
    if (urls !== undefined && (!Array.isArray(urls) || !urls.length || urls.length > 21)) throw new Error('Укажите от 1 до 21 публичного URL.');
    const selected = urls?.map(url => normalizeEntry({url}).url);
    await ensure(); const db = await pool.connect(); let id;
    try {
      await db.query('BEGIN'); await db.query('SELECT pg_advisory_xact_lock(72642, 2)');
      await db.query("UPDATE seo_panel_audits SET state='failed',finished_at=NOW() WHERE state='running' AND created_at<NOW()-INTERVAL '5 minutes'");
      const busy = await db.query("SELECT id FROM seo_panel_audits WHERE state='running' OR created_at>NOW()-INTERVAL '60 seconds' LIMIT 1");
      if (busy.rows.length) { const e = new Error('Проверка уже идёт или недавно завершилась. Подождите минуту.'); e.status=429; throw e; }
      id = (await db.query('INSERT INTO seo_panel_audits(actor_id) VALUES($1) RETURNING id', [actorId])).rows[0].id;
      await db.query('COMMIT');
    } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
    return {id,selected};
  }
  async function performAudit({id,selected}, actorId) {
    try {
      const { rows } = await pool.query("SELECT DISTINCT url FROM seo_panel_queue WHERE retired_at IS NULL ORDER BY url LIMIT 21");
      const result = await audit(selected || rows.map(r => r.url), undefined, async progress=>{
        await pool.query("UPDATE seo_panel_audits SET result=$2::jsonb WHERE id=$1 AND state='running'",[id,JSON.stringify({progress})]);
      });
      const excluded = await pool.query("SELECT url,reason FROM seo_panel_queue WHERE status='excluded'");
      result.pages = result.pages.map(p => ({...p,expectedExclusion:([404,410].includes(p.httpStatus)||p.noindex)?excluded.rows.find(r=>r.url===p.url)?.reason||null:null}));
      await pool.query("UPDATE seo_panel_audits SET state='completed',result=$2::jsonb,finished_at=NOW() WHERE id=$1",[id,JSON.stringify(result)]);
      await pool.query("INSERT INTO seo_panel_events(actor_id,action,meta) VALUES($1,'site_checked',$2::jsonb)",[actorId,JSON.stringify({ auditId:id,sampleCount:result.sampleCount })]);
      return result;
    } catch (e) { await pool.query("UPDATE seo_panel_audits SET state='failed',finished_at=NOW() WHERE id=$1",[id]); throw e; }
  }
  async function runAudit(actorId,urls){return performAudit(await reserveAudit(actorId,urls),actorId);}
  async function startAudit(actorId,urls){
    const job=await reserveAudit(actorId,urls);
    setImmediate(()=>performAudit(job,actorId).catch(()=>console.error('[seo-panel] audit failed',job.id)));
    return {ok:true,jobId:job.id,state:'running'};
  }
  async function recordReport(payload, actorId) {
    const { engine, indexed, notIndexed, checkedAt, evidence } = payload;
    if (!['google','yandex'].includes(engine) || !Number.isSafeInteger(indexed) || indexed<0 || !Number.isSafeInteger(notIndexed) || notIndexed<0 || !Number.isFinite(Date.parse(checkedAt)) || Date.parse(checkedAt)>Date.now()+60000 || !String(evidence||'').trim()) throw new Error('Укажите поисковик, количества страниц, дату проверки и источник отчёта.');
    await ensure(); const db=await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock(72642, hashtext($1))',[engine+'_report']);
      const current=await db.query('SELECT value FROM seo_panel_settings WHERE key=$1',[engine+'_report']);
      const oldDate=current.rows[0]?.value?.checkedAt || (engine==='google'?seed.google?.checkedAt:null);
      if(oldDate&&Date.parse(checkedAt)<Date.parse(oldDate))throw new Error('Результат отчёта старее сохранённого. Укажите новую дату проверки.');
      const value={ indexed,notIndexed,checkedAt,source:String(evidence).slice(0,1000),recordedBy:actorId };
      await db.query('INSERT INTO seo_panel_settings(key,value) VALUES($1,$2::jsonb) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[engine+'_report',JSON.stringify(value)]);
      await db.query("INSERT INTO seo_panel_events(actor_id,action,engine,meta) VALUES($1,'report_recorded',$2,$3::jsonb)",[actorId,engine,JSON.stringify(value)]);
      await db.query('COMMIT'); return {ok:true};
    }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
  }
  async function startSync(engine,actorId){await ensure();return sync.start(engine,actorId);}
  async function startGoogleOAuth(actorId,language){await ensure();return oauth.start(actorId,language);}
  async function completeGoogleOAuth(query){await ensure();const result=await oauth.complete(query);sync.start('google',null).catch(()=>{});return result;}
  return { searchLeads:days=>require("./searchLeads").searchLeads(pool,days), dashboard, update, previewJournal, importJournal, runAudit, startAudit, recordReport, startSync,
    startGoogleOAuth,completeGoogleOAuth,startScheduler:()=>sync.schedule(ensure),stopScheduler:()=>sync.stop() };
}
module.exports = { createSeoPanel, normalizeEntry, STATUSES };
