const axios = require('axios');
const { botCandidates, safeError } = require('./requestTelegramDelivery');
const escape = (value) =>
  String(value ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
async function notifyAuthorTourBooking({ pool, booking, env = process.env, http = axios, retryId }) {
  const claim = retryId ? { rowCount:1, rows:[{id:retryId}] } : await pool.query(
    "INSERT INTO author_tour_sales_events(booking_id,event,details) VALUES($1,'telegram_claimed','{}') ON CONFLICT DO NOTHING RETURNING id",
    [booking.id],
  );
  if (!claim.rowCount) return { status: 'already_recorded' };
  const finish = async (status, details = {}) => {
    await pool.query('UPDATE author_tour_sales_events SET event=$2,details=$3::jsonb WHERE id=$1', [
      claim.rows[0].id,
      retryId ? 'telegram_retry' : 'telegram_claimed',
      JSON.stringify({ status, ...details }),
    ]);
    return { status, ...details };
  };
  try {
    const provider =
      (
        await pool.query('SELECT to_jsonb(p) AS profile FROM providers p WHERE id=$1', [
          booking.owner_provider_id,
        ])
      ).rows[0]?.profile || {};
    const candidates = botCandidates(provider, 'author_tour', env);
    if (!candidates.length) return finish('skipped', { error_code: 'no_linked_bot' });
    if (retryId && !await require('../services/telegramOperationsService').isNotificationEnabled(candidates[0].chat, 'request_updates'))
      return finish('skipped', { error_code: 'disabled' });
    const text = [
      `<b>Новая бронь авторского тура</b>`,
      `№ ${escape(booking.id)}`,
      escape(booking.snapshot?.title || ''),
      `Гостей: <b>${booking.pax}</b>`,
      booking.buyer_client_id ? 'Заказчик: клиент' : 'Заказчик: турагент',
      `Открыть: ${String(env.SITE_PUBLIC_URL || 'https://travella.uz').replace(/\/+$/, '')}/dashboard/bookings?tab=incoming`,
    ].join('\n');
    return await deliver(candidates, text, http, finish, { strictReceipt: Boolean(retryId) });
  } catch (error) {
    return finish('unconfirmed', { error_code: error.code || 'notification_error' });
  }
}
async function deliver(candidates, text, http, finish, { strictReceipt = false } = {}) {
  let last, attempted;
  for (const c of candidates) {
    attempted = { bot_key: c.key, bot_id: c.botId };
    let sending = false;
    try {
      const base = 'https://api.telegram.org/bot' + c.token;
      const check = await http.post(base + '/getChat', { chat_id: c.chat }, { timeout: 3500 });
      if (!check.data?.ok || String(check.data.result?.id) !== c.chat)
        throw {
          telegram: { ok: false, error_code: 400, description: 'Linked Telegram chat is unavailable' },
        };
      sending = true;
      const response = await http.post(
        base + '/sendMessage',
        { chat_id: c.chat, text, parse_mode: 'HTML', disable_web_page_preview: true },
        { timeout: 6000 },
      );
      if (response.data?.ok !== true) throw { telegram: response.data };
      const message_id = response.data.result?.message_id;
      return finish(
        Number.isSafeInteger(message_id) &&
          message_id > 0 &&
          String(response.data.result?.chat?.id ?? (strictReceipt ? '' : c.chat)) === c.chat &&
          (!strictReceipt || String(response.data.result?.from?.id) === c.botId)
          ? 'sent'
          : 'unconfirmed',
        { ...attempted, message_id: message_id || null, bot_username: response.data.result?.from?.username },
      );
    } catch (error) {
      last = safeError(
        error,
        candidates.map((c) => c.token),
      );
      if (sending && !last.definitive)
        return finish('unconfirmed', { ...attempted, error_code: last.code, error: last.description });
    }
  }
  return finish('failed', { ...attempted, error_code: last?.code, error: last?.description });
}
module.exports = { notifyAuthorTourBooking, deliver };
