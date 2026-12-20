const axios = require('axios');
const { botCandidates } = require('./requestTelegramDelivery');
const { deliver } = require('./authorTourBookingNotifications');

const esc = (value) =>
  String(value ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
function message(row) {
  const test = /^ТЕСТ Travella\b/i.test(row.note);
  return [
    test && '<b>ТЕСТ · обрабатывать не нужно</b>',
    '<b>Предварительная заявка на авторский тур</b>',
    '№ ' +
      row.interest_id.slice(0, 8) +
      ' · ' +
      (row.buyer_kind === 'client' ? 'Турист (B2C)' : 'Турагент (B2B)'),
    esc(row.title),
    'Выезд ' +
      row.start_date.split('-').reverse().join('.') +
      ' · ' +
      row.pax +
      ' чел. · ' +
      (row.flight ? 'с перелётом' : 'без перелёта'),
    'Без оплаты и резервирования мест.',
    '<a href="https://travella.uz/ru/dashboard/bookings?tab=incoming">Входящие заявки и контакт</a>',
  ]
    .filter(Boolean)
    .join('\n');
}

// Only new, committed requests get a queue row. Never retry an ambiguous send.
async function notifyInterest(pool, id, env = process.env, http = axios, enabled) {
  const claim = await pool.query(
    `UPDATE author_tour_interest_telegram n
    SET status='sending',updated_at=now()
    FROM author_tour_interest i JOIN author_tour_departures d ON i.departure_id=d.id
    JOIN providers p ON p.id=d.owner_provider_id
    WHERE n.interest_id=$1 AND n.interest_id=i.id AND n.status='pending'
    AND n.recipient_provider_id=d.owner_provider_id AND d.rehearsal_buyers IS NULL AND d.snapshot->>'mode'='interest'
    RETURNING n.interest_id, i.status AS state,i.buyer_kind,i.pax,i.flight,i.note,
    d.snapshot->>'title' AS title,d.start_date::text,
    to_jsonb(p)->>'telegram_web_chat_id' AS telegram_web_chat_id,
    to_jsonb(p)->>'telegram_chat_id' AS telegram_chat_id,
    to_jsonb(p)->>'telegram_refused_chat_id' AS telegram_refused_chat_id`,
    [id],
  );
  const row = claim.rows[0];
  if (!row) return { status: 'already_recorded' };
  const finish = async (status, details = {}) => {
    await pool.query(
      "UPDATE author_tour_interest_telegram SET status=$2,details=$3::jsonb,updated_at=now() WHERE interest_id=$1 AND status='sending'",
      [id, status, JSON.stringify(details)],
    );
    return { status, ...details };
  };
  if (row.state !== 'new') return finish('skipped', { error_code: 'inactive' });
  const bots = botCandidates(row, 'author_tour', env);
  if (!bots.length) return finish('skipped', { error_code: 'no_linked_bot' });
  const allowed = [];
  try {
    const check = enabled || require('../services/telegramOperationsService').isNotificationEnabled;
    const preferences = new Map();
    for (const bot of bots) {
      if (!preferences.has(bot.chat))
        preferences.set(bot.chat, await check(bot.chat, 'request_updates', pool));
      if (preferences.get(bot.chat)) allowed.push(bot);
    }
  } catch {
    return finish('failed', { error_code: 'preference_lookup_failed' });
  }
  if (!allowed.length) return finish('skipped', { error_code: 'notifications_disabled' });
  return deliver(allowed, message(row), http, finish, { strictReceipt: true });
}

async function sweepInterest(pool, env = process.env) {
  await pool.query(`UPDATE author_tour_interest_telegram SET status='unconfirmed',details='{"error_code":"interrupted"}',updated_at=now()
    WHERE status='sending' AND updated_at<now()-interval '5 minutes'`);
  const pending = await pool.query(`SELECT interest_id FROM author_tour_interest_telegram
    WHERE status='pending' AND updated_at<now()-interval '10 seconds' ORDER BY updated_at LIMIT 20`);
  for (const x of pending.rows) await notifyInterest(pool, x.interest_id, env);
}
module.exports = { notifyInterest, sweepInterest };
