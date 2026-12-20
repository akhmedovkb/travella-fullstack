const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { notifyInterest, sweepInterest } = require('../utils/authorTourInterestNotifications');
test(
  'only one confirmed response per enquiry, for tourists and agents, strict chat and bot receipt',
  { skip: !process.env.BOOKING_FLOW_TEST },
  async () => {
    const { PGlite } = require('@electric-sql/pglite'),
      db = new PGlite();
    try {
      await db.exec(`CREATE TABLE providers(id int primary key,telegram_web_chat_id text,telegram_chat_id text);
 INSERT INTO providers VALUES(5,'42','42');
 CREATE TABLE author_tour_departures(id uuid primary key,owner_provider_id int,snapshot jsonb,start_date date,rehearsal_buyers text[],project_id int,active boolean,unit_uzs numeric,uzs_rate numeric);
 CREATE TABLE author_tour_notifications(request_id uuid not null);`);
      await db.exec(
        require('fs').readFileSync(require.resolve('../migrations/20261220_tour_interest.sql'), 'utf8'),
      );
      const d = randomUUID();
      await db.query(
        "INSERT INTO author_tour_departures VALUES($1,5,$2,'2027-02-11',NULL,1,true,NULL,NULL)",
        [d, JSON.stringify({ title: 'A & B', mode: 'interest' })],
      );
      const env = { TELEGRAM_PROVIDER_BOT_TOKEN: '200:fake', TELEGRAM_BOT_TOKEN: '201:fake' };
      let buyer = 1,
        sends = 0,
        mode = 'ok',
        text = '';
      async function add(kind = 'client') {
        const id = randomUUID();
        await db.query(
          "INSERT INTO author_tour_interest(id,departure_id,buyer_kind,buyer_id,pax,contact,note,flight) VALUES($1,$2,$3,$4,2,'private@example.com','ТЕСТ Travella <secret>',true)",
          [id, d, kind, buyer++],
        );
        await db.query(
          'INSERT INTO author_tour_interest_telegram(interest_id,recipient_provider_id) VALUES($1,5)',
          [id],
        );
        return id;
      }
      const http = {
        post: async (url, body) => {
          assert.ok(url.includes('/bot201:fake/'));
          if (url.endsWith('/getChat')) return { data: { ok: true, result: { id: 42 } } };
          sends++;
          text = body.text;
          if (mode === 'timeout') throw { code: 'ETIMEDOUT' };
          if (mode === 'reject') return { data: { ok: false, error_code: 403, description: 'Forbidden' } };
          return {
            data: {
              ok: true,
              result: {
                message_id: 123,
                from: { id: mode === 'wrongbot' ? 300 : 201, username: 'testbot' },
                chat: mode === 'missing' ? undefined : { id: mode === 'wrong' ? 30 : 42 },
              },
            },
          };
        },
      };
      const fire = (id, allow = true) =>
        notifyInterest(
          db,
          id,
          env,
          http,
          async (chat, key) => chat === '42' && key === 'request_updates' && allow,
        );
      for (const kind of ['provider', 'client']) {
        const id = await add(kind),
          before = sends;
        await Promise.all([fire(id), fire(id)]);
        const n = (await db.query('SELECT * FROM author_tour_interest_telegram WHERE interest_id=$1', [id]))
          .rows[0];
        assert.equal(n.status, 'sent');
        assert.equal(n.details.message_id, 123);
        assert.equal(n.details.bot_key, 'main');
        assert.equal(n.details.bot_id, '201');
        assert.equal(n.details.bot_username, 'testbot');
        assert.equal(sends, before + 1);
        assert(text.includes(kind === 'provider' ? 'B2B' : 'B2C'));
        assert(text.includes('A &amp; B'));
        assert(text.includes('ТЕСТ'));
        assert(!text.includes('private@'));
        assert(!text.includes('secret'));
      }
      assert.equal((await fire(await add(), false)).error_code, 'notifications_disabled');
      for (mode of ['timeout', 'wrong', 'wrongbot', 'missing', 'reject']) {
        const id = await add(),
          before = sends;
        assert.equal((await fire(id)).status, mode === 'reject' ? 'failed' : 'unconfirmed');
        assert.equal((await fire(id)).status, 'already_recorded');
        assert.equal(sends, before + 1);
      }
      const withdrawn = await add();
      await db.query("UPDATE author_tour_interest SET status='withdrawn' WHERE id=$1", [withdrawn]);
      await db.query(
        "UPDATE author_tour_interest_telegram SET updated_at=now()-interval '1 minute' WHERE interest_id=$1",
        [withdrawn],
      );
      await sweepInterest(db, {});
      assert.equal(
        (await db.query('SELECT status FROM author_tour_interest_telegram WHERE interest_id=$1', [withdrawn]))
          .rows[0].status,
        'skipped',
      );
    } finally {
      await db.close();
    }
  },
);
