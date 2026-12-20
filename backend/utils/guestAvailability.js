const { createHmac } = require('node:crypto');
const pool = require('../db');
const { getContactUnlockSettings } = require('./contactUnlockSettings');
const { publicService } = require('./seoPublicServices');
const { ensureProviderLeadCrmTable } = require('./providerLeadCrm');
const { notificationChat, notificationToken } = require('./notificationBot');
const { tgSend } = require('./telegram');

function callbackPhone(value) {
  if (typeof value !== 'string' || value.length > 32 || !/^\+?[\d ()-]+$/.test(value.trim())) return null;
  const phone = value.trim().replace(/[ ()-]/g, '');
  if (/^\d{9}$/.test(phone)) return '+998' + phone;
  if (/^(?:\+?998)\d{9}$/.test(phone)) return '+' + phone.replace(/^\+/, '');
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : null;
}

async function reserveRequest(providerId, serviceId, phone, ip, token) {
  const fingerprint = createHmac('sha256', token).update(ip || 'unknown').digest('hex');
  await ensureProviderLeadCrmTable();
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    // Serialize matching budgets and duplicate checks across instances.
    await db.query('SELECT pg_advisory_xact_lock(19351240, hashtext($1))', [fingerprint]);
    await db.query('SELECT pg_advisory_xact_lock(19351241, hashtext($1))', [String(providerId)]);
    const note = 'Уточнить наличие тура. Телефон для ответа: ' + phone;
    const { rows: [counts] } = await db.query(`
      SELECT count(*) FILTER (WHERE provider_id = $1)::int AS supplier_count,
             count(*) FILTER (WHERE meta->>'fingerprint' = $4)::int AS ip_count,
             bool_or(provider_id = $1 AND service_id = $2 AND note = $3
               AND meta->>'delivery' = 'sent') AS sent,
             bool_or(provider_id = $1 AND service_id = $2 AND note = $3
               AND meta->>'delivery' = 'pending' AND created_at > NOW() - INTERVAL '1 minute') AS pending
      FROM provider_lead_crm
      WHERE source = 'guest_availability' AND created_at > NOW() - INTERVAL '30 minutes'
        AND (provider_id = $1 OR meta->>'fingerprint' = $4)
    `, [providerId, serviceId, note, fingerprint]);
    let result;
    if (counts.sent) result = { status: 200 };
    else if (counts.pending) result = { status: 409 };
    else if (counts.supplier_count >= 15 || counts.ip_count >= 20) result = { status: 429 };
    else {
      const { rows: [lead] } = await db.query(`
        INSERT INTO provider_lead_crm (provider_id, service_id, source, status, note, meta)
        VALUES ($1, $2, 'guest_availability', 'pending', $3, $4) RETURNING id
      `, [providerId, serviceId, note, JSON.stringify({ fingerprint, delivery: 'pending' })]);
      result = { id: lead.id };
    }
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
}

async function requestAvailability({ id, phone: rawPhone, ip }) {
  const phone = callbackPhone(rawPhone);
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647 || !phone) return 400;
  const settings = await getContactUnlockSettings(pool);
  if (settings.is_paid) return 402;
  const { rows: [row] } = await pool.query(`
    SELECT s.id,s.title,s.category,s.details,s.status,s.moderation_status,s.expiration_at,
           s.deleted_at,s.provider_id,p.telegram_refused_chat_id
    FROM services s JOIN providers p ON p.id = s.provider_id
    WHERE s.id = $1 AND s.category = 'refused_tour'
  `, [id]);
  const offer = publicService(row);
  if (!offer) return 404;

  const chat = notificationChat(row, row.category);
  const token = notificationToken(row.category);
  if (!token || !/^[1-9]\d*$/.test(chat || '')) return 422;

  const request = await reserveRequest(row.provider_id, id, phone, ip, token);
  if (request.status) return request.status;

  const message = [
    'Запрос наличия с Travella',
    'Тур #' + id + ' · ' + (offer.hotel || offer.title),
    offer.start ? 'Вылет: ' + offer.start.split('-').reverse().join('-') : '',
    'Телефон для ответа: ' + phone,
    'Свяжитесь с туристом, чтобы уточнить наличие и условия.',
  ].filter(Boolean).join('\n');
  const sent = await tgSend(chat, message, { parse_mode: undefined }, token, false, 8000);
  await pool.query(`
    UPDATE provider_lead_crm
    SET status = $2, meta = meta || $3::jsonb, updated_at = NOW()
    WHERE id = $1
  `, [request.id, sent ? 'new' : 'failed', JSON.stringify({ delivery: sent ? 'sent' : 'failed' })]);
  return sent ? 201 : 503;
}

module.exports = { callbackPhone, requestAvailability };
