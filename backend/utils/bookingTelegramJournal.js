const { deliver } = require('./authorTourBookingNotifications');
const { botCandidates, isRefused } = require('./notificationBot');
const { isNotificationEnabled, logEvent } = require('../services/telegramOperationsService');

const { routeFor, testText } = require('./testBookingTelegram');

const states = ['accepted', 'failed', 'skipped', 'unconfirmed', 'pending'];
const reasons = ['not_linked', 'disabled', 'unavailable', 'blocked', 'rate_limit', 'rejected', 'no_receipt'];

const actions = ['confirmed', 'accepted_offer', 'rejected', 'cancelled_provider', 'cancelled_requester', 'expired', 'paid'];

async function sendBookingNotification(a, text, http, recordRetry, change, db) {
  const requester = change?.target === 'requester';
  const recipient = requester ? (a.agent || a.client) : a.provider;
  if (!recipient?.id) return false;
  const role = requester && !a.agent ? 'client' : 'provider';
  const testChat = await routeFor(db, role, recipient.id);
  const category = testChat ? 'booking' : a.serviceCategory;
  const chatId = testChat || recipient.chatId;
  if (testChat) text = testText(a, change?.action || 'request', change?.target || 'provider', !!recordRetry);
  const bot = isRefused(category) ? 'refused' : 'main';
  const finish = async (status, result = {}) => {
    const accepted = status === 'sent';
    const state = accepted ? 'accepted' : status;
    const reason = result.reason || (state === 'unconfirmed' ? 'no_receipt' :
      ({ 400: 'unavailable', 403: 'blocked', 429: 'rate_limit' })[result.error_code] ||
      (result.error_code ? 'rejected' : 'unavailable'));
    const metadata = {
      booking_id: a.id, bot, status: state,
      ...(testChat && { via_test: true }),
      ...(change && { action: change.action, target: change.target }),
      ...(accepted ? { message_id: result.message_id, bot_username: result.bot_username } : { reason }),
    };
    console.info(`[booking-notification] booking=${a.id} bot=${bot} status=${state} message_id=${metadata.message_id || '-'}`);
    // A journal outage must never trigger another send.
    try {
      if (recordRetry) await recordRetry({ ...metadata, resend:true });
      else await logEvent({ role, actorId: recipient.id,
        type: change ? 'booking_status_notification' : 'booking_notification_' + state, metadata });
    } catch (err) {
      console.error('[booking-notification] journal unavailable', a.id, err.code || 'internal');
    }
    return accepted;
  };

  try {
    if (!chatId) return finish('skipped', { reason: 'not_linked' });
    if (!(await isNotificationEnabled(chatId, change ? 'booking_updates' : 'request_updates')))
      return finish('skipped', { reason: 'disabled' });
    const bindings = testChat ? { telegram_chat_id: testChat } : requester
      ? { [isRefused(a.serviceCategory) ? 'telegram_refused_chat_id' : 'telegram_chat_id']: recipient.chatId }
      : a.provider.telegramBindings;
    const candidates = botCandidates(bindings, category);
    if (!candidates.length) return finish('failed', { reason: 'unavailable' });
    return await deliver(candidates, text, http, finish, { strictReceipt: true });
  } catch {
    return finish('unconfirmed');
  }
}

// Only enrich bookings that the existing cabinet query has already authorized.
// A Telegram chat ID, original payload or raw API error must not cross this boundary.
async function withBookingJournal(db, rows, buyer) {
  if (!rows.length) return rows;
  const groups = new Map();
  const authorized = new Map(rows.map(r => [String(r.id), r]));
  try {
    const { rows: events } = await db.query(
      `SELECT id, actor_role, actor_id, created_at, metadata, event_type
       FROM telegram_bot_events
       WHERE event_type=ANY($1::text[])
         AND metadata->>'booking_id'=ANY($2::text[])
       ORDER BY id DESC`,
      [[...states.map(s => 'booking_notification_' + s), 'booking_status_notification'], [...authorized.keys()]]
    );
    for (const event of events) {
      const m = event.metadata;
      const row = authorized.get(String(m.booking_id));
      if (!row || !states.includes(m.status)) continue;
      const change = event.event_type === 'booking_status_notification';
      if (change ? !actions.includes(m.action) || !['provider','requester'].includes(m.target)
                 : event.event_type !== 'booking_notification_' + m.status) continue;
      const target = change ? m.target : 'provider';
      const buyer = target === 'requester';
      const expected = buyer ? row.requester_provider_id || row.client_id : row.provider_id;
      const role = buyer && !row.requester_provider_id ? 'client' : 'provider';
      if (!expected || String(event.actor_id) !== String(expected) || event.actor_role !== role) continue;
      const key = row.provider_id + '/' + row.id;
      if (!groups.has(key)) groups.set(key, []);
      const confirmed = m.status === 'accepted' && Number.isSafeInteger(m.message_id) && m.message_id > 0;
      groups.get(key).push({
        id: event.id, created_at: event.created_at,
        target, action: change ? m.action : "request",
        status: m.status === 'accepted' && !confirmed ? 'unconfirmed' : m.status,
        bot: ['main', 'refused'].includes(m.bot) ? m.bot : null,
        bot_username: /^[a-zA-Z0-9_]{5,32}$/.test(m.bot_username || '') ? m.bot_username : null,
        message_id: confirmed ? m.message_id : null,
        reason: reasons.includes(m.reason) ? m.reason : null,
        ...(m.via_test === true && { via_test: true }),
        resend: m.resend === true,
      });
    }
  } catch (err) {
    console.error('[booking-notification] history unavailable', err.code || 'internal');
    return rows.map(row => ({ ...row, telegram_journal: null }));
  }
  let allowExpiry = false;
  if (buyer && rows.some(r => r.status === 'cancelled_unpaid')) {
    try { allowExpiry = !!(await routeFor(db,buyer.role,buyer.id)); } catch { /* Keep the journal readable. */ }
  }
  return rows.map(row => ({
    ...row, telegram_journal: groups.get(row.provider_id + '/' + row.id) || [],
    ...(allowExpiry && row.status === 'cancelled_unpaid' && { test_expiry_retry:true }),
  }));
}

module.exports = { sendBookingNotification, withBookingJournal };
