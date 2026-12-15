const seed = require('../data/seo-panel-seed.json');
const { publicUrl, auditSite } = require('./seoAudit');
const STATUSES = ['pending','accepted','already_indexed','excluded','daily_quota_exceeded','submission_error'];
const TERMINAL = ['accepted','already_indexed'];
function normalizeEntry(row, engine = 'google') {
  if (!['google','yandex'].includes(engine)) throw new Error('Выберите Google или Яндекс.');
  let url;
  try { url = publicUrl(row.url); } catch { throw new Error('Укажите публичный URL Travella на RU, UZ или EN.'); }
  const status = row.status === 'accepted_previous' ? 'accepted' : row.status || 'pending';
  if (!STATUSES.includes(status)) throw new Error('Неизвестный статус.');
  return { engine, url, status, reason: String(row.reason || '').slice(0, 1200), evidence: String(row.confirmation || row.evidence || '').slice(0, 1500),
    recordedAt: row.acceptedAt || row.recorded_at || row.checkedAt || null };
}
function createSeoPanel(pool, { audit = auditSite } = {}) {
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
        CREATE INDEX IF NOT EXISTS seo_panel_queue_status ON seo_panel_queue(engine,status);`);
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
    const [queue, history, lastAudit, settings] = await Promise.all([
      pool.query('SELECT * FROM seo_panel_queue ORDER BY updated_at DESC,id DESC LIMIT 1000'),
      pool.query('SELECT * FROM seo_panel_events ORDER BY id DESC LIMIT 100'),
      pool.query("SELECT * FROM seo_panel_audits WHERE state <> 'running' ORDER BY id DESC LIMIT 1"),
      pool.query("SELECT key,value FROM seo_panel_settings WHERE key IN ('seed_v1','google_report','yandex_report')")]);
    const values = Object.fromEntries(settings.rows.map(r=>[r.key,r.value]));
    return { queue: queue.rows, history: history.rows, audit: lastAudit.rows[0] || null,
      imported: { ...values.seed_v1, google: values.google_report || values.seed_v1?.google, yandex: values.yandex_report || null }, connections: { google: 'manual', yandex: 'manual' },
      limit: 1000, note: 'Статусы из журнала, не прямая синхронизация поисковиков. Техническая проверка не подтверждает индексацию.' };
  }
  async function update(row, actorId) {
    const entry = normalizeEntry(row, row.engine);
    if (entry.status === 'accepted' && (!row.confirmed || !entry.evidence)) throw new Error('Подтвердите сообщение поисковика о приёме и укажите подтверждение.');
    if (entry.status === 'already_indexed' && !row.confirmed) throw new Error('Подтвердите, что поисковик показывает страницу в индексе.');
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
  async function importJournal(payload, actorId) {
    if (!Array.isArray(payload.rows) || payload.rows.length > 500) throw new Error('Журнал должен содержать не более 500 строк.');
    const entries = payload.rows.map(r => normalizeEntry({ ...r, confirmation: r.confirmation || payload.confirmation,
      checkedAt: r.checkedAt || payload.checkedAt }, r.engine || payload.engine || 'google'));
    if (entries.some(e => e.recordedAt && !Number.isFinite(Date.parse(e.recordedAt)))) throw new Error('Укажите корректную дату в журнале.');
    // Validate the entire import before changing anything. No downgrade of accepted or indexed URLs.
    for (const e of entries) if (e.status === 'accepted' && !e.evidence) throw new Error('Для принятых запросов в журнале нужно подтверждение поисковика.');
    await ensure(); const db = await pool.connect();
    try {
      await db.query('BEGIN'); let count = 0;
      for (const e of entries) {
        const r = await db.query(`INSERT INTO seo_panel_queue(engine,url,status,reason,evidence,source,recorded_at)
          VALUES($1,$2,$3,$4,$5,'journal_import',$6) ON CONFLICT(engine,url) DO UPDATE SET
          status=EXCLUDED.status,reason=EXCLUDED.reason,evidence=EXCLUDED.evidence,source='journal_import',recorded_at=EXCLUDED.recorded_at,updated_at=NOW()
          WHERE (seo_panel_queue.status NOT IN ('accepted','already_indexed') OR seo_panel_queue.status='accepted' AND EXCLUDED.status='already_indexed')
          AND (seo_panel_queue.recorded_at IS NULL OR EXCLUDED.recorded_at >= seo_panel_queue.recorded_at)`,
          [e.engine,e.url,e.status,e.reason,e.evidence,e.recordedAt]); count += r.rowCount;
      }
      await db.query("INSERT INTO seo_panel_events(actor_id,action,meta) VALUES($1,'journal_imported',$2::jsonb)", [actorId,JSON.stringify({ count, source: 'admin_import' })]);
      await db.query('COMMIT'); return { ok: true, count };
    } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
  }
  async function runAudit(actorId, urls) {
    if (urls !== undefined && (!Array.isArray(urls) || !urls.length || urls.length > 21)) throw new Error('Укажите от 1 до 21 публичного URL.');
    const selected = urls?.map(url => publicUrl(url));
    await ensure(); const db = await pool.connect(); let id;
    try {
      await db.query('BEGIN'); await db.query('SELECT pg_advisory_xact_lock(72642, 2)');
      await db.query("UPDATE seo_panel_audits SET state='failed',finished_at=NOW() WHERE state='running' AND created_at<NOW()-INTERVAL '5 minutes'");
      const busy = await db.query("SELECT id FROM seo_panel_audits WHERE state='running' OR created_at>NOW()-INTERVAL '60 seconds' LIMIT 1");
      if (busy.rows.length) { const e = new Error('Проверка уже идёт или недавно завершилась. Подождите минуту.'); e.status=429; throw e; }
      id = (await db.query('INSERT INTO seo_panel_audits(actor_id) VALUES($1) RETURNING id', [actorId])).rows[0].id;
      await db.query('COMMIT');
    } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
    try {
      const { rows } = await pool.query("SELECT DISTINCT url FROM seo_panel_queue ORDER BY url LIMIT 21");
      const result = await audit(selected || rows.map(r => r.url));
      const excluded = await pool.query("SELECT url,reason FROM seo_panel_queue WHERE status='excluded'");
      result.pages = result.pages.map(p => ({...p,expectedExclusion:excluded.rows.find(r=>r.url===p.url)?.reason||null}));
      await pool.query("UPDATE seo_panel_audits SET state='completed',result=$2::jsonb,finished_at=NOW() WHERE id=$1",[id,JSON.stringify(result)]);
      await pool.query("INSERT INTO seo_panel_events(actor_id,action,meta) VALUES($1,'site_checked',$2::jsonb)",[actorId,JSON.stringify({ auditId:id,sampleCount:result.sampleCount })]);
      return result;
    } catch (e) { await pool.query("UPDATE seo_panel_audits SET state='failed',finished_at=NOW() WHERE id=$1",[id]); throw e; }
  }
  async function recordReport(payload, actorId) {
    const { engine, indexed, notIndexed, checkedAt, evidence } = payload;
    if (!['google','yandex'].includes(engine) || !Number.isSafeInteger(indexed) || indexed<0 || !Number.isSafeInteger(notIndexed) || notIndexed<0 || !Number.isFinite(Date.parse(checkedAt)) || Date.parse(checkedAt)>Date.now()+60000 || !String(evidence||'').trim()) throw new Error('Укажите поисковик, количества страниц, дату проверки и источник отчёта.');
    await ensure(); const db=await pool.connect();
    try {
      await db.query('BEGIN');
      const value={ indexed,notIndexed,checkedAt,source:String(evidence).slice(0,1000),recordedBy:actorId };
      await db.query('INSERT INTO seo_panel_settings(key,value) VALUES($1,$2::jsonb) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[engine+'_report',JSON.stringify(value)]);
      await db.query("INSERT INTO seo_panel_events(actor_id,action,engine,meta) VALUES($1,'report_recorded',$2,$3::jsonb)",[actorId,engine,JSON.stringify(value)]);
      await db.query('COMMIT'); return {ok:true};
    }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
  }
  return { dashboard, update, importJournal, runAudit, recordReport };
}
module.exports = { createSeoPanel, normalizeEntry, STATUSES };
