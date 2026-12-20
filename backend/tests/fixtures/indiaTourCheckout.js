const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

module.exports = async function indiaCheckout({ base, app, pool, db, call, clientCall, rpc, env, depInput }) {
  await db.exec(`ALTER TABLE services ADD COLUMN created_at timestamptz DEFAULT now(), ADD COLUMN expiration_at timestamptz;
 CREATE TABLE client_service_contact_unlocks(client_id bigint,service_id bigint);
 CREATE TABLE provider_support_donations(provider_id bigint,service_id bigint,status text);
 ALTER TABLE clients ADD COLUMN telegram_chat_id text;
 UPDATE clients SET telegram_chat_id='444' WHERE id=2;`);
  app.use('/marketplace/sections', require('../../routes/marketplaceSectionsRoutes'));
  app.post('/marketplace/search', require('../../controllers/marketplaceController').search);
  const project = {
    title: 'Индия для двоих',
    country: 'India',
    currency: 'USD',
    pax: 14,
    days: [
      ['Delhi', 'Lodhi Garden'],
      ['Delhi', 'Humayun and Bollywood rehearsal'],
      ['Agra', 'Mehtab Bagh at sunset'],
      ['Agra', 'Taj Mahal at sunrise and drive to Delhi'],
      ['Delhi', 'Return flight'],
    ].map(([city, daytime]) => ({ city, daytime, evening: 'Dinner' })),
    images: ['https://example.com/india.jpg'],
    included: 'Transport, accommodation',
    excluded: 'Insurance',
    markup_type: 'percent',
    markup_value: 20,
  };
  const p = await call(1, '/projects', 'POST', project, 201);
  const q = await call(
    1,
    '/projects/' + p.id + '/manual-quote',
    'POST',
    {
      revision: 1,
      currency: 'USD',
      supplier_name: 'Test supplier',
      component_key: 'land',
      title: 'Package',
      day_number: 1,
      period: 'day',
      net_price: 14000,
      price_basis: 'group',
      terms: 'Simulated supplier confirmation only',
      valid_until: '2099-01-01',
      confirmed: true,
    },
    201,
  );
  await call(1, '/projects/' + p.id + '/requests/' + q.id + '/select', 'POST', {});
  const detail = await call(1, '/projects/' + p.id);
  const card = await call(1, '/projects/' + p.id + '/marketplace-draft', 'POST', {});
  await db.query("UPDATE services SET status='published',moderation_status='approved' WHERE id=$1", [
    card.service_id,
  ]);
  const year = new Date().toISOString().slice(0, 10) < '2027-01-30' ? 2027 : new Date().getUTCFullYear() + 1;
  const start = year + '-02-11',
    end = year + '-02-15',
    url = '/sales/projects/' + p.id + '/departures';
  const form = {
    ...depInput,
    revision: detail.revision,
    start_date: start,
    sales_until: year + '-02-01',
    pair_only: true,
    agent_price: 1100,
    minimum_pax: 10,
    deposit_pct: 30,
    balance_due: year + '-02-06',
  };
  const search = async (patch) =>
    (
      await call(null, '/marketplace/search', 'POST', {
        q: 'Индия',
        category: 'author_tour',
        start_date: start,
        end_date: start,
        return_from: end,
        return_to: end,
        guests: 2,
        ...patch,
      })
    ).items;
  assert.equal((await search()).length, 0);
  for (const patch of [
    { capacity: 13 },
    { agent_price: 1300 },
    { minimum_pax: 9 },
    { deposit_pct: 0 },
    { balance_due: year + '-01-01' },
  ])
    await call(1, url, 'POST', { ...form, ...patch }, 400);
  await db.query("INSERT INTO providers(id,name,type) VALUES(41,'Hotel QA','hotel')");
  await call(41, url, 'POST', {...form,type:'agent'}, 403);
  const d = await call(1, url, 'POST', form, 201);
  await call(41, '/sales/departures/'+d.id, 'PATCH', {active:true}, 403);
  const section = async () => (await call(null, '/marketplace/sections/new?category=author_tour')).items;
  assert.equal((await section()).length, 1);
  const listing = await search();
  assert.equal(listing.length, 1);
  assert.equal(listing[0].details.matchedDeparture.id, d.id);
  assert.equal((await search({ return_to: year + '-02-14', return_from: year + '-02-14' })).length, 0);
  assert.equal((await search({ guests: 3 })).length, 0);
  const offers = '/sales/departures?service_id=' + card.service_id;
  const [guest] = await call(null, '/sales/public/departures?service_id=' + card.service_id);
  assert.equal(guest.unit_uzs, 15600000);
  assert.ok(!JSON.stringify(guest).includes('agent_price') && !guest.commission_uzs && !guest.bank_details);
  const [retail] = await clientCall(2, offers),
    [net] = await call(2, offers);
  assert.equal(retail.unit_uzs, 15600000);
  assert.equal(net.unit_uzs, 14300000);
  assert.equal(net.commission_uzs, 1300000);
  assert.ok(!JSON.stringify(retail).includes('agent_price'));
  const book = '/sales/departures/' + d.id + '/bookings';
  const data = (n) => ({
    request_key: randomUUID(),
    pax: n,
    travelers: Array.from({ length: n }, (_, i) => 'Test person ' + i),
    accept_terms: true,
    contact: 'test@example.org',
  });
  await clientCall(2, book, 'POST', data(1), 400);
  if (process.env.TOUR_BROWSER_EXE) await require('./tourBrowser')({ app, base, card, call, start, end });
  const order = data(2);
  const c = await clientCall(2, book, 'POST', order, 201);
  assert.equal((await clientCall(2, book, 'POST', order, 201)).id, c.id);
  const a = await call(2, book, 'POST', data(8), 201);
  assert.equal(Number(c.total_uzs), 31200000);
  assert.equal(Number(a.total_uzs), 114400000);
  assert.equal((await search({ guests: 6 })).length, 0);
  assert.equal((await search())[0].details.matchedDeparture.remaining, 4);
  await clientCall(2, book, 'POST', data(6), 409);
  const endpoint = (b) => '/sales/bookings/' + b.id;
  const action = (id, b, name, extra = {}) =>
    call(id, endpoint(b) + '/action', 'POST', { action: name, reference: 'TEST-' + name, ...extra });
  for (const b of [a, c]) await action(1, b, 'confirm');
  const { sweep } = require('../../jobs/tourBuyerNotices');
  const sends = [];
  const tick = () =>
    sweep(
      pool,
      { ...env, TELEGRAM_CLIENT_BOT_TOKEN: '111:mock', TELEGRAM_BOT_TOKEN: '222:mock' },
      {
        post: async (url, payload) => {
          assert.ok(url.includes('/bot222:mock/'));
          assert.equal(payload.chat_id, '444');
          if (url.endsWith('/getChat')) return { data: { ok: true, result: { id: 444 } } };
          sends.push(payload.text);
          return { data: { ok: true, result: { message_id: sends.length, chat: { id: 444 } } } };
        },
      },
    );
  await tick();
  await tick();
  assert.equal(sends.length, 1);
  await db.query("UPDATE author_tour_sales_bookings SET hold_until=now()+interval '8 minutes' WHERE id=$1", [
    c.id,
  ]);
  await tick();
  assert.equal(sends.length, 2);
  async function pay(part, amount) {
    const o = await clientCall(2, endpoint(c) + '/payment-order', 'POST', {});
    const id = 'india-' + part;
    const account = { order_id: o.order_id };
    assert.equal(
      (await rpc('CreateTransaction', { id, time: Date.now(), account, amount })).result?.state,
      1,
    );
    assert.equal((await rpc('PerformTransaction', { id })).result?.state, 2);
    assert.equal((await rpc('PerformTransaction', { id })).result?.state, 2);
  }
  await pay('deposit', 936000000);
  const load = async () => (await clientCall(2, '/sales/bookings')).find((o) => o.id === c.id);
  assert.equal((await load()).due_uzs, 21840000);
  assert.equal((await load()).guaranteed_at, null);
  await action(2, a, 'bank-payment');
  await action(1, a, 'verify-bank', { amount_uzs: 34320000, received: true });
  assert.ok((await load()).guaranteed_at);
  await tick();
  await tick();
  assert.equal(sends.length, 4);
  await db.query("UPDATE author_tour_sales_bookings SET hold_until=now()-interval '1 day' WHERE id=$1", [
    a.id,
  ]);
  assert.equal((await search())[0].details.matchedDeparture.remaining, 4);
  await action(1, a, 'extend-balance');
  await call(
    2,
    endpoint(a) + '/action',
    'POST',
    { action: 'bank-payment', reference: 'TEST-bank-payment' },
    400,
  );
  await action(2, a, 'bank-payment', { reference: 'SECOND BANK TRANSFER' });
  await call(
    1,
    endpoint(a) + '/action',
    'POST',
    { action: 'verify-bank', received: true, amount_uzs: 80080000, reference: 'TEST-verify-bank' },
    400,
  );
  await action(1, a, 'verify-bank', {
    amount_uzs: 80080000,
    received: true,
    reference: 'SECOND BANK RECEIPT',
  });
  await pay('balance', 2184000000);
  assert.equal((await load()).status, 'paid');
  assert.equal((await load()).due_uzs, 0);
  assert.equal((await call(2, '/sales/bookings')).find((o) => o.id === a.id).status, 'paid');
  const owner = (await call(1, '/sales/projects/' + p.id + '/workspace')).bookings;
  assert.equal(owner.filter((o) => o.status !== 'cancelled').length, 2);
  assert.ok(owner.filter((o) => o.status !== 'cancelled').every((o) => o.status === 'paid'));
  if (process.env.TOUR_BROWSER_EXE)
    await require('./tourBrowser')({ app, base, card, call, start, end, paid: { a, c } });
  const last = await call(2, book, 'POST', data(4), 201);
  assert.equal((await search()).length, 0);
  assert.equal((await section()).length, 0);
  await clientCall(2, book, 'POST', data(2), 409);
  await action(1, last, 'confirm');
  await action(2, last, 'bank-payment', { reference: 'LAST BANK TRANSFER' });
  await action(1, last, 'verify-bank', {
    amount_uzs: 17160000,
    received: true,
    reference: 'LAST BANK RECEIPT',
  });
  await call(2, endpoint(last) + '/action', 'POST', { action: 'cancel' }, 409);
  await action(2, last, 'request-refund');
  assert.equal((await search()).length, 0);
  await action(1, last, 'bank-refunded', { received: true, reference: 'REFUND RECEIPT' });
  assert.equal((await search())[0].details.matchedDeparture.remaining, 4);
  await db.query('UPDATE author_tour_departures SET start_date=current_date+2 WHERE id=$1', [d.id]);
  await tick();
  await tick();
  assert.equal(sends.length, 6);
  assert.ok(sends.some((s) => s.includes('ваучер')));
  assert.equal((await load()).events.filter((e) => e.event === 'notice:documents').length, 1);
  assert.equal((await rpc('CancelTransaction', { id: 'india-balance', reason: 1 })).result.state, -2);
  assert.equal((await load()).status, 'refund_requested');
  assert.equal(Number((await load()).paid_uzs), 9360000);
  assert.equal((await rpc('CancelTransaction', { id: 'india-deposit', reason: 1 })).result.state, -2);
  assert.equal((await load()).status, 'refunded');
  assert.equal(Number((await load()).paid_uzs), 0);
  // Explicitly provisioned draft rehearsal, visible only to the nominated identity.
  await db.query("UPDATE services SET status='draft',moderation_status='draft' WHERE id=$1", [
    card.service_id,
  ]);
  await db.query(
    "UPDATE author_tour_departures SET rehearsal_buyers=ARRAY['client:2'],rehearsal_until=now()+interval '1 hour' WHERE id=$1",
    [d.id],
  );
  assert.equal((await call(null, '/sales/public/departures?service_id=' + card.service_id)).length, 0);
  assert.equal((await call(2, offers)).length, 0);
  assert.equal((await clientCall(2, offers)).length, 1);
  await call(2, book, 'POST', data(2), 400);
  const trial = await clientCall(2, book, 'POST', data(2), 201);
  assert.equal(trial.snapshot.rehearsal, true);
  await action(1, trial, 'confirm');
  await clientCall(2, endpoint(trial) + '/payment-order', 'POST', {}, 400);
  await clientCall(
    2,
    endpoint(trial) + '/action',
    'POST',
    { action: 'bank-payment', reference: 'invalid' },
    400,
  );
  await tick();
  assert.equal(sends.length, 6);
  await action(1, trial, 'cancel');
  console.log(
    'India B2B + B2C',
    start,
    end,
    'paid, 5 pairs, 4 places left, 6 Telegram acknowledgements (mock)',
  );
};
