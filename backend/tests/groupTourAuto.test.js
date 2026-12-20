const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../ai/groupTourText');
const { find, clarification, cards } = require('../ai/groupTourView');
const { createPrivateGroupAssistant } = require('../telegram/handlers/groupAssistantPrivate');
const { PGlite } = require('@electric-sql/pglite');
const now = () => Date.parse('2026-12-20T08:00:00Z');
const today = '2026-12-20';
const screenshot = 'Ассаламу алейкум\nЕгипетка 4 одамга отказной тур борми\n28 декабрь йоки\nЯнварь бошига';
const windows = [
  ['2026-12-28', '2026-12-28'],
  ['2027-01-01', '2027-01-10'],
];
for (const [lang, text] of [
  ['uzc', screenshot],
  ['uz', 'Misrga 4 kishiga otkaznoy tur bormi 28 dekabr yoki yanvar boshiga'],
  ['ru', 'Есть ли отказной тур в Египет на 4 человека 28 декабря или в начале января?'],
  ['en', 'Any tours to Egypt for 4 people December 28 or early January?'],
  ['uzc', 'Мисрга 4 кишига тур бор ми 28.12 ёки январь бошига'],
  ['uz', 'Египет 4 odamga отказной тур bormi 28.12 yoki yanvar boshiga'],
]) {
  test('ordinary message ' + lang + ' ' + text.slice(0, 16), () => {
    const q = parse(text, today);
    assert.equal(q.lang, lang);
    assert.equal(q.destination, 0);
    assert.deepEqual(q.windows, windows);
    assert.deepEqual(q.party, { total: 4 });
    assert.match(clarification(q), /3\+1|2\+2/);
    assert.equal(parse('3+1', today, q).lang, lang);
  });
}
test('avoid noise, reject contacts, do not convert a hotel or ticket request to a tour', () => {
  for (const text of [
    'Привет',
    'Продаю тур в Египет!',
    'Кому нужен тур? https://example.org',
    'Есть ли билеты в Египет на 4 человека?',
    'отказной тур Ташкент – Египет 3000 USD',
    'Тур керак эмас',
    'Есть ли тур в Египет +998 99 999 99 99',
    'Есть ли отель в Египте на 4 человека?',
  ])
    assert.equal(parse(text, today), undefined, text);
});
const offer = {
  id: 1,
  category: 'refused_tour',
  start: '2027-01-02',
  adults: 4,
  children: 0,
  infants: 0,
  priceBasis: 'total',
  price: 2000,
  currency: 'USD',
  origin: 'Ташкент',
  destination: 'Шарм',
};
test('exact dates and party, no extrapolation, unknown pricing hidden', async () => {
  const q = parse('4 катта', today, parse(screenshot, today));
  const rows = await find(
    q,
    async (filters) => {
      assert.equal(filters.start, '2026-12-28');
      assert.equal(filters.end, '2027-01-10');
      assert.ok(filters.destination.includes('Шарм'));
      return [
        offer,
        { ...offer, id: 2, adults: 2 },
        { ...offer, id: 3, adults: 3, children: 1 },
        { ...offer, id: 4, start: '2026-12-29' },
        { ...offer, id: 5, start: '2027-01-11' },
      ];
    },
    today,
  );
  assert.deepEqual(rows, [offer]);
  assert.match(cards(q, rows).text, /2000 USD жами/);
  assert.doesNotMatch(cards(q, [{ ...offer, priceBasis: 'unknown' }]).text, /2000/);
});
test('ordinary group question → author clarification → consent in private → new offer once → unsubscribe', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const pool = {
    query: (sql, args) => (sql.includes('CREATE TABLE') ? db.exec(sql) : db.query(sql, args)),
    connect: async () => ({ query: (sql, args) => db.query(sql, args), release() {} }),
  };
  const replies = [],
    dm = [];
  let seq = 1,
    enabled = false,
    offers = [];
  const store = {
    initialize: async () => {},
    enabled: async () => true,
    autoEnabled: async () => enabled,
    reserve: async () => true,
  };
  const bot = createPrivateGroupAssistant({
    pool,
    autoTours: true,
    store,
    now,
    model: { ready: () => true, interpret: async () => assert.fail('no external model') },
    search: async () => offers,
    handoffs: { initialize: async () => {} },
  });
  await bot.initialize();
  const telegram = { sendMessage: async (id, text, extra) => dm.push({ id, text, extra }) };
  async function run(
    text,
    { owner = 7, reply, privateChat = false, button, forward = false, id = seq++ } = {},
  ) {
    const ctx = {
      botInfo: { id: 99, username: 'travella_test' },
      from: { id: owner },
      chat: { id: privateChat ? owner : -100, type: privateChat ? 'private' : 'supergroup' },
      telegram,
      message: button
        ? undefined
        : {
            text,
            message_id: id,
            forward_origin: forward ? {} : null,
            is_topic_message: true,
            message_thread_id: 88,
            reply_to_message: reply ? { message_id: reply, from: { id: 99 } } : null,
          },
      callbackQuery: button ? { data: button } : undefined,
      answerCbQuery: async () => {},
      reply: async (text, extra) => {
        const m = { text, extra, message_id: seq++ };
        replies.push(m);
        return m;
      },
    };
    await bot(ctx, () => {});
    return replies.at(-1);
  }
  await run(screenshot);
  enabled = true;
  await run(screenshot, { forward: true });
  assert.equal(replies.length, 0);
  const first = await run(screenshot, { id: 1234 });
  assert.equal(first.extra.reply_parameters.message_id, 1234);
  assert.equal(first.extra.message_thread_id, 88);
  assert.match(first.text, /Миср/);
  assert.match(first.text, /4 киши/);
  await run(screenshot, { id: 1234 });
  await run(screenshot);
  await run('4 катта', { owner: 8, reply: first.message_id });
  assert.equal(replies.length, 1);
  const second = await run('4 катта', { reply: first.message_id });
  assert.match(second.text, /мос тур топилмади/);
  const url = second.extra.reply_markup.inline_keyboard[0][0].url;
  const start = '/start ' + url.split('start=')[1];
  const wrong = await run(start, { privateChat: true, owner: 8 });
  assert.ok(!wrong.extra);
  const opt = await run(start, { privateChat: true });
  const cb = opt.extra.reply_markup.inline_keyboard[0][0].callback_data;
  await bot.checkAlerts(telegram);
  assert.equal(dm.length, 0);
  const active = await run('', { privateChat: true, button: cb });
  assert.match(active.text, /Обуна фаол/);
  await run('', { privateChat: true, button: cb });
  offers = [offer];
  await bot.checkAlerts(telegram);
  assert.equal(dm.length, 1);
  assert.equal(String(dm[0].id), '7');
  assert.match(dm[0].text, /Янги таклиф/);
  await db.exec('update telegram_group_tour_queries set next_check=now()');
  await bot.checkAlerts(telegram);
  assert.equal(dm.length, 1);
  const off = dm[0].extra.reply_markup.inline_keyboard.at(-1)[0].callback_data;
  await run('', { privateChat: true, button: off });
  assert.equal(
    (await db.query('select count(*)::int n from telegram_group_tour_queries where subscribed')).rows[0].n,
    0,
  );
});
