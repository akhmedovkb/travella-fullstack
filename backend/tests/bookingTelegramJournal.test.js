const test = require('node:test');
const assert = require('node:assert/strict');
const ops = require('../services/telegramOperationsService');
const { withBookingJournal } = require('../utils/bookingTelegramJournal');

test('only return public receipts for the requested booking and supplier', async () => {
  const event = {
    actor_role:'provider', actor_id: '1718', event_type: 'booking_notification_accepted', created_at: '2026-12-20T09:07:50Z',
    metadata: { booking_id: 109, status: 'accepted', message_id: 5431, bot: 'main', resend: true,
      bot_username: 'travella_uz_bot', chat_id: 'private', error: 'private' },
  };
  const db = { query: async () => ({ rows: [event, { ...event, actor_id: '99' },
    { ...event, metadata: {...event.metadata, message_id: null} }] }) };
  const [booking, other] = await withBookingJournal(db, [{id:109, provider_id:1718}, {id:110, provider_id:1718}]);
  assert.equal(booking.telegram_journal.length, 2);
  assert.equal(booking.telegram_journal[0].message_id, 5431);
  assert.equal(booking.telegram_journal[0].resend, true);
  assert.equal(booking.telegram_journal[1].status, 'unconfirmed');
  assert.deepEqual(other.telegram_journal, []);
  assert.ok(!JSON.stringify(booking).includes('private'));
});

test('record disabled, inaccessible and uncertain deliveries without retries', async t => {
  const events = [];
  let enabled = false;
  t.mock.method(ops, 'isNotificationEnabled', async () => enabled);
  t.mock.method(ops, 'logEvent', async event => events.push(event.metadata));
  delete require.cache[require.resolve('../utils/bookingTelegramJournal')];
  const { sendBookingNotification } = require('../utils/bookingTelegramJournal');
  const old = process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_BOT_TOKEN = '111:test';
  t.after(() => {
    if (old === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = old;
  });
  const a = { id: 1, serviceCategory: 'hotel_transfer', provider: { id: 5, chatId: '7', telegramBindings: {telegram_chat_id:'7'} } };
  let sends = 0, reachable = false;
  const http = { post: async url => {
    if (url.endsWith('getChat')) return {data:{ok:reachable,result:{id:7}}};
    sends++;
    return {data:{ok:true,result:{message_id:89,chat:{id:7},from:{id:999}}}};
  }};
  await sendBookingNotification(a, 'test', http);
  enabled = true;
  await sendBookingNotification(a, 'test', http);
  reachable = true;
  await sendBookingNotification(a, 'test', http);
  assert.equal(sends,1);
  assert.deepEqual(events.map(e=>e.status), ['skipped','failed','unconfirmed']);
  assert.equal(events[0].reason,'disabled');
  assert.ok(events.every(e=>!e.message_id));
});
