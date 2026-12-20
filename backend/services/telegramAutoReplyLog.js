const { redactQuestion } = require('../ai/groupAssistantModel');

const clean = value => redactQuestion(value)
  .replace(/(?:www\.|t\.me\/|tg:\/\/)\S+/gi, '[ссылка]')
  .replace(/@[\w_]+/g, '[контакт]')
  .replace(/\0/g, '');
const period = "created_at > now() - interval '30 days'";
const statuses = ['pending','confirmed','failed','unknown','skipped'];
const languages = ['ru','uz','uzc','en','und'];

function createAutoReplyLog(pool) {
  let ready;
  function initialize() {
    if (!ready) ready = pool.query(`
      CREATE TABLE IF NOT EXISTS telegram_group_auto_replies (
        id bigserial PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(),
        group_id bigint NOT NULL, group_title text NOT NULL, message_id bigint NOT NULL,
        parent_reply_id bigint, language text NOT NULL, question text NOT NULL,
        answer text NOT NULL, kind text NOT NULL, match_count integer NOT NULL,
        offers jsonb NOT NULL, status text NOT NULL, reply_id bigint,
        confirmed_at timestamptz, error_code text, UNIQUE(group_id, message_id)
      );
      CREATE INDEX IF NOT EXISTS tg_auto_reply_created ON telegram_group_auto_replies(created_at);
    `).catch(err => { ready = null; throw err; });
    return ready;
  }

  // Recording never retries a Telegram send. The final write also works if the first write failed.
  async function record(entry, status, receipt = null, errorCode = null) {
    await initialize();
    const { group, title, message, parent, language, question, answer, kind, matches } = entry;
    const shown = matches.slice(0,3).map(o => ({ id: Number(o.id), title: clean(o.title), start: o.start }));
    await pool.query(`
      INSERT INTO telegram_group_auto_replies
        (group_id,group_title,message_id,parent_reply_id,language,question,answer,kind,match_count,offers,
         status,reply_id,confirmed_at,error_code)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,
              CASE WHEN $12::bigint IS NOT NULL THEN now() END,$13)
      ON CONFLICT (group_id,message_id) DO UPDATE SET
        status=excluded.status,reply_id=excluded.reply_id,confirmed_at=excluded.confirmed_at,error_code=excluded.error_code
      WHERE telegram_group_auto_replies.reply_id IS NULL AND excluded.status NOT IN ('pending','skipped')`,
      [group, clean(title), message, parent || null, language, clean(question), answer, kind,
       matches.length, JSON.stringify(shown),status,receipt,errorCode]);
  }
  // Use the existing retention rule and unique (group, message) key. For a skip,
  // kind stores the decision reason and there is no outgoing text or receipt.
  async function skipped(context, reason) {
    return record({ ...context, answer:'', kind:reason, matches:[] }, 'skipped');
  }
  async function purge() {
    await initialize();
    await pool.query(`DELETE FROM telegram_group_auto_replies WHERE NOT (${period})`);
  }

  async function report(req,res) {
    const {language='',status='',before='',reason=''}=req.query;
    if ((language && !languages.includes(language)) || (status && !statuses.includes(status)) ||
        (reason && (status !== 'skipped' || typeof reason !== 'string' || !/^[a-z_]{1,40}$/.test(reason))) ||
        (before && (typeof before !== 'string' || !/^[1-9]\d{0,17}$/.test(before)))) {
      return res.status(400).json({error:'Некорректный фильтр'});
    }
    try {
      await initialize();
      const { rows } = await pool.query(`
        WITH history AS (
          SELECT id, created_at, group_id, group_title, message_id, parent_reply_id, language,
            question, answer, kind, match_count, offers, reply_id, confirmed_at, error_code,
            CASE WHEN status='skipped' THEN kind END AS skip_reason,
            CASE WHEN status='pending' AND created_at < now()-interval '2 minutes'
                 THEN 'unknown' ELSE status END AS status
          FROM telegram_group_auto_replies WHERE ${period}
        )
        SELECT * FROM history WHERE ($1::text='' OR language=$1)
          AND (CASE WHEN $2::text='' THEN status<>'skipped' ELSE status=$2 END)
          AND ($3::bigint IS NULL OR id<$3)
          AND ($4::text='' OR skip_reason=$4)
        ORDER BY id DESC LIMIT 21`,[language,status,before || null,reason]);
      res.json({items:rows.slice(0,20),next:rows.length>20?String(rows[19].id):null});
    } catch {
      res.status(503).json({error:'Не удалось загрузить журнал автоответов'});
    }
  }
  return { initialize, record, skipped, purge, report };
}

module.exports = { createAutoReplyLog, clean };
