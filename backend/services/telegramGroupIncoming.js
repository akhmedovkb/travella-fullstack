const { language } = require('../ai/groupTourText');
const { clean } = require('./telegramAutoReplyLog');

const trace = Symbol('groupIncoming');
const retention = "created_at > now() - interval '30 days'";
const statuses = ['processing','skipped','confirmed','unknown','failed','error','interrupted'];
const types = ['text','photo','video','voice','video_note','audio','sticker','animation','document',
  'contact','location','venue','poll','dice','game','story','paid_media','invoice','checklist'];

function outcome(ctx, reason, status = 'skipped', lang) {
  const record = ctx[trace];
  if (!record || record.reply || record.status === 'failed' || record.status === 'unknown') return;
  record.status = status;
  record.reason = reason;
  if (lang) record.lang = lang;
}

function safeText(value, entities = []) {
  let text = String(value || '');
  for (const e of [...entities].sort((a,b) => b.offset-a.offset)) {
    if (['phone_number','email','mention','text_mention','url'].includes(e.type))
      text = text.slice(0,e.offset) + '[контакт]' + text.slice(e.offset+e.length);
  }
  text = text.replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/^(\/start(?:@\w+)?)\s+.+/i, '$1 [скрыто]')
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[email]')
    .replace(/\b\d{2}\.\d{2}\.\d{4}\b|(?:\+?\d[\s().-]*){9,}/g,
      match => /^\d{2}\.\d{2}\.\d{4}$/.test(match) ? match : '[контакт] ')
    .replace(/\b(?:\w[\w-]*\.)+[a-z]{2,}(?:\/\S*)?/gi, '[ссылка]');
  return clean(text).replace(/[\uD800-\uDBFF]$/, '') + (text.length > 1500 ? '…' : '');
}

function initialReason(msg, edited) {
  if (edited) return 'edited';
  if (msg.is_automatic_forward) return 'automatic_forward';
  if (msg.sender_chat) return 'sender_chat';
  if (!msg.from) return 'no_sender';
  if (msg.from.is_bot) return 'bot';
  if (!msg.text && !msg.caption) return 'no_text';
  if (msg.text?.trimStart().startsWith('/')) return 'command';
  return 'no_signal';
}

const unavailable = () => console.warn('[group-incoming] journal unavailable');

function createGroupIncoming(pool) {
  let ready;
  function initialize() {
    if (!ready) ready = pool.query(
      "CREATE TABLE IF NOT EXISTS telegram_group_incoming (" +
      "id bigserial PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now()," +
      "group_id bigint NOT NULL, group_title text NOT NULL, message_id bigint NOT NULL," +
      "edit_id bigint NOT NULL, sent_at timestamptz, message_type text NOT NULL, body text NOT NULL," +
      "language text NOT NULL DEFAULT 'und', status text NOT NULL DEFAULT 'processing'," +
      "reason text, reply_id bigint, UNIQUE(group_id,message_id,edit_id));" +
      "CREATE INDEX IF NOT EXISTS tg_group_incoming_time ON telegram_group_incoming(created_at)"
    ).catch(err => { ready = null; throw err; });
    return ready;
  }
  async function purge() {
    await initialize();
    await pool.query('DELETE FROM telegram_group_incoming WHERE NOT (' + retention + ')');
  }

  // Only groups where a group admin enabled the assistant. Never retain private
  // messages, sender IDs, raw updates, attachments or nested reply/forward data.
  async function middleware(ctx, next) {
    const edited = ctx.update?.edited_message;
    const msg = edited || ctx.message;
    if (!msg?.message_id || !['group','supergroup'].includes(ctx.chat?.type)) return next();
    const body = msg.text || msg.caption || '';
    let id;
    try {
      await initialize();
      const result = await pool.query(
        'INSERT INTO telegram_group_incoming (group_id,group_title,message_id,edit_id,sent_at,message_type,body) ' +
        'SELECT chat_id,$2,$3,$4,to_timestamp($5),$6,$7 FROM telegram_group_assistant_chats WHERE chat_id=$1 AND enabled ' +
        'ON CONFLICT (group_id,message_id,edit_id) DO NOTHING RETURNING id',
        [ctx.chat.id, safeText(ctx.chat.title), msg.message_id, edited ? ctx.update.update_id : 0,
          msg.edit_date || msg.date || null, types.find(k => msg[k]) || 'service',
          safeText(body, msg.entities || msg.caption_entities)]);
      id = result.rows[0]?.id;
    } catch { unavailable(); }
    // A journal failure or duplicate delivery must not affect bot routing.
    if (!id) return next();
    const record = ctx[trace] = { reason: initialReason(msg, edited), status: 'skipped' };
    const reply = ctx.reply;
    if (reply) ctx.reply = async (...args) => {
      try {
        const result = await reply.apply(ctx, args);
        if (Number.isSafeInteger(result?.message_id) && result.message_id > 0) {
          record.reply = result.message_id;
          record.status = 'confirmed';
          record.reason = null;
        } else outcome(ctx, 'no_receipt', 'unknown');
        return result;
      } catch (err) {
        deliveryError(ctx, err);
        throw err;
      }
    };
    try {
      return await next();
    } catch (err) {
      outcome(ctx, 'handler_error', 'error');
      throw err;
    } finally {
      if (reply) ctx.reply = reply;
      delete ctx[trace];
      try {
        const lang = record.lang || language(body.toLowerCase(), /[а-я]/i.test(body) ? 'ru' : 'und');
        await pool.query('UPDATE telegram_group_incoming SET status=$2,reason=$3,reply_id=$4,language=$5 WHERE id=$1',
          [id,record.status,record.reason,record.reply || null,lang]);
      } catch { unavailable(); }
    }
  }

  async function report(req,res) {
    const {status='',reason='',before='',language:lang=''} = req.query;
    if (![status,reason,before,lang].every(s => typeof s === 'string') ||
        (status && !statuses.includes(status)) || (reason && !/^[a-z_]{1,40}$/.test(reason)) ||
        (before && !/^[1-9]\d{0,17}$/.test(before)) || (lang && !['ru','uz','uzc','en','und'].includes(lang)))
      return res.status(400).json({error:'Некорректный фильтр'});
    try {
      await initialize();
      const {rows} = await pool.query(
        "SELECT * FROM (SELECT id,created_at,group_id,group_title,message_id,edit_id<>0 AS edited," +
        "sent_at,message_type,body,language,reason,reply_id," +
        "CASE WHEN status='processing' AND created_at<now()-interval '2 minutes' THEN 'interrupted' ELSE status END AS status " +
        "FROM telegram_group_incoming WHERE " + retention + ") events " +
        "WHERE ($1::text='' OR status=$1) AND ($2::text='' OR reason=$2) " +
        "AND ($3::bigint IS NULL OR id<$3) AND ($4::text='' OR language=$4) ORDER BY id DESC LIMIT 21",
        [status,reason,before || null,lang]);
      res.json({items:rows.slice(0,20),next:rows.length>20?String(rows[19].id):null});
    } catch { res.status(503).json({error:'Не удалось загрузить входящие сообщения'}); }
  }
  return { middleware, purge, report };
}

function deliveryError(ctx, err) {
  const code = Number(err?.response?.error_code);
  if (code >= 400 && code < 600) outcome(ctx,'telegram_rejected','failed');
  else outcome(ctx,'no_receipt','unknown');
}

module.exports = { createGroupIncoming, outcome, deliveryError };
