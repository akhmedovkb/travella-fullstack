const { ensureSales } = require('../utils/tourInventory');
const { due } = require('../utils/tourPayments');
const { deliver } = require('../utils/authorTourBookingNotifications');
const { botCandidates } = require('../utils/requestTelegramDelivery');
const axios = require('axios');

// Select only outstanding notices. The unique event is also the in-account receipt
// for customers without Telegram and prevents duplicate sends across replicas.
async function sweep(pool, env = process.env, http = axios) {
  const rows = (
    await pool.query(`SELECT b.id,b.status,b.total_uzs,b.paid_uzs,b.hold_until,b.buyer_client_id,
 b.snapshot->>'title' AS title,jsonb_build_object('deposit_pct',b.snapshot->'deposit_pct') AS snapshot,
 CASE WHEN b.buyer_client_id IS NULL THEN to_jsonb(p) ELSE to_jsonb(c) END AS profile,n.kind
 FROM author_tour_sales_bookings b JOIN author_tour_departures d ON d.id=b.departure_id
 LEFT JOIN providers p ON p.id=b.agent_id LEFT JOIN clients c ON c.id=b.buyer_client_id
 CROSS JOIN LATERAL (VALUES
 ('confirmed',b.supplier_reference IS NOT NULL AND b.paid_uzs=0 AND b.status='awaiting_payment' AND b.hold_until>now()),
 ('reminder',b.status='awaiting_payment' AND b.paid_uzs=0 AND b.hold_until BETWEEN now() AND now()+interval '10 minutes'),
 ('deposit',b.paid_uzs>0 AND b.paid_uzs<b.total_uzs),
 ('balance',b.paid_uzs>0 AND b.status='awaiting_payment' AND b.hold_until BETWEEN now() AND now()+interval '3 days'),
 ('overdue',b.status='awaiting_payment' AND b.paid_uzs>0 AND b.hold_until<=now()),
 ('paid',b.status='paid' AND b.paid_at>now()-interval '24 hours'),
 ('guaranteed',d.guaranteed_at IS NOT NULL AND b.paid_uzs>0),
 ('documents',b.status='paid' AND d.start_date<=CURRENT_DATE+3)
 ) n(kind,eligible)
 WHERE d.rehearsal_buyers IS NULL AND d.start_date>=CURRENT_DATE AND b.status IN ('awaiting_payment','payment_review','paid') AND n.eligible
 AND NOT EXISTS(SELECT 1 FROM author_tour_sales_events e WHERE e.booking_id=b.id AND e.event='notice:'||n.kind)
 ORDER BY b.hold_until LIMIT 100`)
  ).rows;
  for (const b of rows) {
    const deadline =
      new Date(b.hold_until).toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent' }) + ' (Ташкент)';
    const amount = due(b).toLocaleString('ru-RU') + ' UZS';
    const msg = {
      confirmed: 'Организатор подтвердил места. К оплате ' + amount + ' до ' + deadline,
      reminder: 'Успейте оплатить ' + amount + ' до ' + deadline,
      deposit: 'Предоплата получена. Остаток ' + amount + ' до ' + deadline,
      balance: 'Напоминание об остатке ' + amount + ' до ' + deadline,
      overdue: 'Срок доплаты истёк. Свяжитесь с организатором для продления.',
      paid: 'Полная оплата получена. В кабинете доступен ваучер.',
      guaranteed: 'Группа набрана, выезд гарантирован.',
      documents: 'Скоро выезд. Сохраните ваучер и программу из кабинета. Проверьте проездные документы.',
    }[b.kind];
    const claim = (
      await pool.query(
        'INSERT INTO author_tour_sales_events(booking_id,event,details) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id',
        [b.id, 'notice:' + b.kind, JSON.stringify({ message: msg, status: 'pending' })],
      )
    ).rows[0];
    if (!claim) continue;
    const finish = async (status, { bot_key, message_id, error_code } = {}) =>
      pool.query('UPDATE author_tour_sales_events SET details=$2 WHERE id=$1', [
        claim.id,
        JSON.stringify({ message: msg, status, bot_key, message_id, error_code }),
      ]);
    const profile = b.profile || {};
    const candidates = b.buyer_client_id
      ? botCandidates(
          { telegram_refused_chat_id: profile.telegram_chat_id || profile.tg_chat_id },
          'refused_tour',
          env,
        )
      : botCandidates(profile, 'author_tour', env);
    if (!candidates.length) {
      await finish('skipped');
      continue;
    }
    const url =
      (env.SITE_PUBLIC_URL || 'https://travella.uz') +
      (b.buyer_client_id ? '/ru/client/dashboard?tab=bookings' : '/ru/dashboard/bookings?tab=outgoing');
    const text = [String(b.title).replace(/[<>&]/g, ''), msg, url].join('\n');
    await deliver(candidates, text, http, finish);
  }
}
function start(pool) {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await ensureSales(pool);
      await require('../utils/authorTourInterestNotifications').sweepInterest(pool)
        .catch(e=>console.error('[interest queue]',e.code||'failed'));
      await sweep(pool);
    } catch (err) {
      console.error('[tour notices]', err.code || err.message);
    } finally {
      busy = false;
    }
  };
  setInterval(tick, 60000).unref();
  tick();
}
module.exports = { start, sweep };
