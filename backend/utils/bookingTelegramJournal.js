const { deliver } = require('./authorTourBookingNotifications');
const { botCandidates, isRefused } = require('./notificationBot');
const { isNotificationEnabled, logEvent } = require('../services/telegramOperationsService');

const states = ['accepted', 'failed', 'skipped', 'unconfirmed', 'pending'];
const reasons = ['not_linked', 'disabled', 'unavailable', 'blocked', 'rate_limit', 'rejected', 'no_receipt'];

async function sendBookingNotification(a, text, http, recordRetry) {
  const bot = isRefused(a.serviceCategory) ? 'refused' : 'main';
  const finish = async (status, result = {}) => {
    const accepted = status === 'sent';
    const state = accepted ? 'accepted' : status;
    const reason = result.reason || (state === 'unconfirmed' ? 'no_receipt' :
      ({ 400: 'unavailable', 403: 'blocked', 429: 'rate_limit' })[result.error_code] ||
      (result.error_code ? 'rejected' : 'unavailable'));
    const metadata = {
      booking_id: a.id, bot, status: state,
      ...(accepted ? { message_id: result.message_id, bot_username: result.bot_username } : { reason }),
    };
    console.info(`[booking-notification] booking=${a.id} bot=${bot} status=${state} message_id=${metadata.message_id || '-'}`);
    // A journal outage must never trigger another send.
    try {
      if (recordRetry) await recordRetry({ ...metadata, resend:true });
      else await logEvent({ role: 'provider', actorId: a.provider.id,
        type: 'booking_notification_' + state, metadata });
    } catch (err) {
      console.error('[booking-notification] journal unavailable', a.id, err.code || 'internal');
    }
    return accepted;
  };

  try {
    if (!a.provider.chatId) return finish('skipped', { reason: 'not_linked' });
    if (!(await isNotificationEnabled(a.provider.chatId, 'request_updates')))
      return finish('skipped', { reason: 'disabled' });
    const candidates = botCandidates(a.provider.telegramBindings, a.serviceCategory);
    if (!candidates.length) return finish('failed', { reason: 'unavailable' });
    return await deliver(candidates, text, http, finish, { strictReceipt: true });
  } catch {
    return finish('unconfirmed');
  }
}

// Only enrich bookings that the existing cabinet query has already authorized.
// A Telegram chat ID, original payload or raw API error must not cross this boundary.
async function withBookingJournal(db, rows) {
  if (!rows.length) return rows;
  const groups = new Map();
  try {
    const { rows: events } = await db.query(
      `SELECT id, actor_id, created_at, metadata, event_type
       FROM telegram_bot_events
       WHERE actor_role='provider' AND event_type=ANY($1::text[])
         AND metadata->>'booking_id'=ANY($2::text[])
         AND actor_id=ANY($3::bigint[])
       ORDER BY id DESC`,
      [states.map(s => 'booking_notification_' + s), rows.map(r => String(r.id)),
        [...new Set(rows.map(r => r.provider_id))]]
    );
    for (const event of events) {
      const m = event.metadata;
      if (!states.includes(m.status) || event.event_type !== 'booking_notification_' + m.status) continue;
      const key = event.actor_id + '/' + m.booking_id;
      if (!groups.has(key)) groups.set(key, []);
      const confirmed = m.status === 'accepted' && Number.isSafeInteger(m.message_id) && m.message_id > 0;
      groups.get(key).push({
        id: event.id, created_at: event.created_at,
        status: m.status === 'accepted' && !confirmed ? 'unconfirmed' : m.status,
        bot: ['main', 'refused'].includes(m.bot) ? m.bot : null,
        bot_username: /^[a-zA-Z0-9_]{5,32}$/.test(m.bot_username || '') ? m.bot_username : null,
        message_id: confirmed ? m.message_id : null,
        reason: reasons.includes(m.reason) ? m.reason : null,
        resend: m.resend === true,
      });
    }
  } catch (err) {
    console.error('[booking-notification] history unavailable', err.code || 'internal');
    return rows.map(row => ({ ...row, telegram_journal: null }));
  }
  return rows.map(row => ({ ...row, telegram_journal: groups.get(row.provider_id + '/' + row.id) || [] }));
}

module.exports = { sendBookingNotification, withBookingJournal };
