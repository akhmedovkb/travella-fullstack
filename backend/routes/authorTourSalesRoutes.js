const { notifyAuthorTourBooking } = require('../utils/authorTourBookingNotifications');
const express = require('express'),
  { randomUUID } = require('crypto'),
  { ensureSales, openSql, buyerKey, agentAccess, listOffers } = require('../utils/tourInventory');
const { requireTourAgent, denyOrganizer } = require('../utils/authorTourAccess');
const { due, recordReceipt } = require('../utils/tourPayments');
const { line, fail, isoDate } = require('../utils/authorTourProject');
const {
  activeSql,
  departureInput,
  travelersInput,
  paymentConfig,
  payUrl,
} = require('../utils/authorTourSales');
const uuid = /^[\da-f]{8}-[\da-f]{4}-[1-5][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
function createAuthorTourSalesRouter({ pool, authenticate, env = process.env }) {
  const router = express.Router();
  const ensure = () => ensureSales(pool);
  router.get('/public/departures', async (req, res, next) => {
    try {
      await ensure();
      res.json(await listOffers(pool, req.query.service_id));
    } catch (e) {
      next(e);
    }
  });
  const isClient = (req) => req.user.role === 'client';
  const buyerColumn = (req) => (isClient(req) ? 'buyer_client_id' : 'agent_id');
  const owns = (req, b) => !isClient(req) && Number(b.owner_provider_id) === Number(req.user.id);
  const buys = (req, b) => Number(b[buyerColumn(req)]) === Number(req.user.id);
  const buyerWhere = (req) =>
    isClient(req) ? 'buyer_client_id=$2' : '(agent_id=$2 OR owner_provider_id=$2)';

  router.use(authenticate, async (req, res, next) => {
    if (!['provider', 'client'].includes(req.user?.role) || !Number.isSafeInteger(Number(req.user.id)))
      return res.status(403).json({ message: 'Buyer account required' });
    try {
      await ensure();
      if (
        isClient(req) &&
        (req.path.includes('/projects/') || req.method === 'PATCH' || req.query.own === '1')
      )
        return res.status(403).json({ message: 'Organiser account required' });
      next();
    } catch (e) {
      next(e);
    }
  });
  for (const key of ['id', 'projectId'])
    router.param(key, (req, res, next, id) =>
      uuid.test(id) ? next() : res.status(400).json({ message: 'Invalid ID' }),
    );
  const run = (fn) => async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (e) {
      next(e);
    }
  };
  const tx = async (fn) => {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const r = await fn(db);
      await db.query('COMMIT');
      return r;
    } catch (e) {
      await db.query('ROLLBACK');
      throw e;
    } finally {
      db.release();
    }
  };
  require('./tourInterest')(router,{pool,run,tx,env});
  const event = (db, id, actor, name, details = {}) =>
    db.query(
      'INSERT INTO author_tour_sales_events(booking_id,actor_id,event,details) VALUES($1,$2,$3,$4::jsonb)',
      [id, actor, name, JSON.stringify(details)],
    );
  const expire = (db) =>
    db.query(
      "WITH expired AS (UPDATE author_tour_sales_bookings SET status='expired',updated_at=NOW() WHERE status IN ('requested','awaiting_payment') AND paid_uzs=0 AND hold_until<=NOW() RETURNING id) INSERT INTO author_tour_sales_events(booking_id,event) SELECT id,'expired' FROM expired",
    );
  router.get(
    '/configuration',
    run(async (req, res) => res.json(paymentConfig(env))),
  );
  router.get(
    '/projects/:projectId/workspace',
    run(async (req, res) => {
      const p = (
        await pool.query('SELECT id FROM author_tour_projects WHERE id=$1 AND owner_provider_id=$2', [
          req.params.projectId,
          req.user.id,
        ])
      ).rows[0];
      if (!p) return res.status(404).json({ message: 'Project not found' });
      await expire(pool);
      const departures = (
        await pool.query(
          `SELECT d.*,d.capacity-COALESCE((SELECT SUM(b.pax) FROM author_tour_sales_bookings b WHERE b.departure_id=d.id AND ${activeSql}),0)::int AS remaining FROM author_tour_departures d WHERE d.project_id=$1 AND d.owner_provider_id=$2 ORDER BY d.start_date`,
          [p.id, req.user.id],
        )
      ).rows;
      const bookings = (
        await pool.query(
          `SELECT b.*,(SELECT guaranteed_at FROM author_tour_departures t WHERE t.id=b.departure_id) AS guaranteed_at,COALESCE(pr.name,bc.name) AS agent_name FROM author_tour_sales_bookings b JOIN author_tour_departures d ON d.id=b.departure_id LEFT JOIN providers pr ON pr.id=b.agent_id LEFT JOIN clients bc ON bc.id=b.buyer_client_id WHERE d.project_id=$1 AND b.owner_provider_id=$2 ORDER BY b.created_at DESC`,
          [p.id, req.user.id],
        )
      ).rows;
      const ids = bookings.map((b) => b.id),
        events = ids.length
          ? (
              await pool.query(
                'SELECT id,booking_id,actor_id,event,details,created_at FROM author_tour_sales_events WHERE booking_id=ANY($1::uuid[]) ORDER BY id',
                [ids],
              )
            ).rows
          : [];
      res.json({
        departures,
        bookings: bookings.map((b) => ({
          ...b,
          due_uzs: due(b),
          is_owner: true,
          events: events.filter((e) => e.booking_id === b.id),
        })),
        payment: paymentConfig(env),
      });
    }),
  );
  router.get(
    '/departures',
    run(async (req, res) => {
      if (req.query.own === '1')
        return res.json(
          (
            await pool.query(
              'SELECT * FROM author_tour_departures WHERE owner_provider_id=$1 ORDER BY start_date',
              [req.user.id],
            )
          ).rows,
        );
      res.json(
        await listOffers(pool, req.query.service_id, await agentAccess(pool, req.user), true, req.user),
      );
    }),
  );
  router.post(
    '/projects/:projectId/departures',
    requireTourAgent(pool),
    run(async (req, res) => {
      const result = await tx(async (db) => {
        const r = await db.query(
          `SELECT p.*,s.status AS card_status,s.moderation_status,s.deleted_at FROM author_tour_projects p JOIN services s ON s.id=p.marketplace_service_id WHERE p.id=$1 AND p.owner_provider_id=$2 FOR UPDATE OF p`,
          [req.params.projectId, req.user.id],
        );
        const p = r.rows[0];
        if (!p) {
          const e = Error('Published project not found');
          e.status = 404;
          throw e;
        }
        if (
          p.deleted_at ||
          !['published', 'active', 'approved'].includes(String(p.card_status).toLowerCase()) ||
          !['approved', 'published', 'active'].includes(String(p.moderation_status).toLowerCase())
        )
          fail('Marketplace approval is required before opening sales');
        if (Number(req.body.revision) !== p.published_revision || p.published_revision !== p.revision)
          fail('Publish the current project revision before opening sales');
        const snap = p.publication_snapshot,
          input = departureInput(p.commission_pct==null ? req.body : {
            ...req.body, agent_price:require('../utils/tourRetail').agentNet(snap.price,Number(p.commission_pct),snap.currency)
          }, snap),
          id = randomUUID();
        if (!input.bank && !paymentConfig(env).payme)
          fail('Configure Payme or provide bank payment instructions before opening sales');
        const air_extra=require('../utils/authorTourProject').money(req.body.air_extra);
        if(air_extra&&!Number.isSafeInteger(Math.round(air_extra*input.rate*input.capacity*100)))fail('Invalid flight supplement');
        const snapshot = { ...snap, ...input.commercial, air_extra, start_date: input.start, terms: input.terms };
        await db.query("UPDATE author_tour_departures SET active=false WHERE project_id=$1 AND start_date=$2 AND snapshot->>'mode'='interest'",[p.id,input.start]);
        return (
          await db.query(
            `INSERT INTO author_tour_departures(id,project_id,owner_provider_id,start_date,capacity,snapshot,currency,unit_price,uzs_rate,unit_uzs,sales_until,terms,bank_details)
    VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
            [
              id,
              p.id,
              req.user.id,
              input.start,
              input.capacity,
              JSON.stringify(snapshot),
              snap.currency,
              snap.price,
              input.rate,
              input.unit,
              input.until,
              input.terms,
              input.bank,
            ],
          )
        ).rows[0];
      });
      res.status(201).json(result);
    }),
  );
  router.patch(
    '/departures/:id',
    run(async (req, res) => {
      if (req.body.active === true && !(await agentAccess(pool,req.user))) return denyOrganizer(res);
      if (typeof req.body.active !== 'boolean') fail('Active flag required');
      const r = await pool.query(
        "UPDATE author_tour_departures SET active=$3 WHERE id=$1 AND owner_provider_id=$2 AND (NOT $3 OR COALESCE(snapshot->>'mode','sale')<>'interest') RETURNING id,active",
        [req.params.id, req.user.id, req.body.active],
      );
      if (!r.rowCount) return res.sendStatus(404);
      res.json(r.rows[0]);
    }),
  );
  router.post(
    '/departures/:id/bookings',
    run(async (req, res) => {
      if (!uuid.test(req.body.request_key || '')) fail('A unique request key is required');
      const input = travelersInput(req.body);
      const result = await tx(async (db) => {
        const d = (
          await db.query(
            `SELECT d.*,(${openSql('$2::text')}) AS bookable,s.status AS card_status,s.moderation_status,s.deleted_at FROM author_tour_departures d JOIN author_tour_projects p ON p.id=d.project_id JOIN services s ON s.id=p.marketplace_service_id WHERE d.id=$1 FOR UPDATE OF d`,
            [req.params.id, buyerKey(req.user)],
          )
        ).rows[0];
        const existing = (
          await db.query(
            `SELECT * FROM author_tour_sales_bookings WHERE ${buyerColumn(req)}=$1 AND request_key=$2`,
            [req.user.id, req.body.request_key],
          )
        ).rows[0];
        if (existing) {
          if (existing.departure_id !== req.params.id) fail('Request key already used');
          return existing;
        }
        if (d?.snapshot?.mode==='interest') fail('Только предварительные заявки без оплаты');
        if (!d?.bookable) fail('Departure is not available for booking');
        if (d.snapshot.pair_only && input.pax % 2) fail('This tour is sold in pairs');
        const agency = await agentAccess(db, req.user);
        const { agent_price, agent_uzs, ...publicSnap } = d.snapshot;
        const withFlight=req.body.flight===true;
        if(withFlight&&!d.snapshot.air_extra)fail('Flight option unavailable');
        const extra=withFlight?Math.round(d.snapshot.air_extra*Number(d.uzs_rate)*100)/100:0;
        const unit = Math.round((Number((agency && agent_uzs) || d.unit_uzs)+extra)*100)/100;
        if (req.body.expected_unit_uzs !== undefined && req.body.expected_unit_uzs !== unit)
          return fail('Цена изменилась. Обновите карточку перед бронированием.');
        const tariff = agency
          ? {
              retail_uzs: Number(d.unit_uzs)+extra,
              commission_uzs: Math.round((Number(d.unit_uzs)+extra - unit) * input.pax * 100) / 100,
              price: agent_price || publicSnap.price,
            }
          : {};
        if (!isClient(req) && Number(d.owner_provider_id) === Number(req.user.id))
          fail('Use a separate agent account to book your departure');
        const used = Number(
          (
            await db.query(
              `SELECT COALESCE(SUM(pax),0) AS n FROM author_tour_sales_bookings WHERE departure_id=$1 AND ${activeSql}`,
              [d.id],
            )
          ).rows[0].n,
        );
        if (used + input.pax > d.capacity) {
          const e = Error('Not enough places remaining');
          e.status = 409;
          throw e;
        }
        const id = randomUUID(),
          total = Math.round(unit * input.pax * 100) / 100;
        const r = await db.query(
          `INSERT INTO author_tour_sales_bookings(id,departure_id,${buyerColumn(req)},owner_provider_id,request_key,pax,travelers,contact,note,snapshot,total_uzs,hold_until)
    VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10::jsonb,$11,NOW()+INTERVAL '24 hours') RETURNING *`,
          [
            id,
            d.id,
            req.user.id,
            d.owner_provider_id,
            req.body.request_key,
            input.pax,
            JSON.stringify(input.travelers),
            input.contact,
            input.note,
            JSON.stringify({
              ...publicSnap,
              ...tariff,
              flight:withFlight,price:Number(tariff.price||publicSnap.price)+(withFlight?d.snapshot.air_extra:0),
              unit_uzs: unit,
              uzs_rate: d.uzs_rate,
              rehearsal: d.rehearsal_buyers != null,
              bank_details: d.rehearsal_buyers ? '' : d.bank_details,
            }),
            total,
          ],
        );
        await event(db, id, req.user.id, 'requested', { pax: input.pax, total_uzs: total });
        return r.rows[0];
      });
      try {
        if (!result.snapshot.rehearsal) await notifyAuthorTourBooking({ pool, booking: result, env });
      } catch (error) {
        console.error('Author tour notification journal unavailable', {
          booking_id: result.id,
          code: error.code || 'internal_error',
        });
      }
      res.status(201).json(result);
    }),
  );
  router.post('/bookings/:id/telegram/retry', require('../utils/bookingTelegramRetry').retryHandler({
    pool, tour:true,
    async send({ booking, retryId }) {
      await notifyAuthorTourBooking({ pool, booking, env, retryId });
      const { rows } = await pool.query(
        "SELECT id,event,details,created_at FROM author_tour_sales_events WHERE booking_id=$1 AND event IN ('telegram_claimed','telegram_retry') ORDER BY id",
        [booking.id],
      );
      return rows;
    },
  }));
  router.get(
    '/bookings',
    run(async (req, res) => {
      const departure = req.query.departure_id;
      if (departure !== undefined && (typeof departure !== 'string' || !uuid.test(departure)))
        return res.status(400).json({ message: 'Invalid departure' });
      await expire(pool);
      const r = await pool.query(
        `SELECT b.*,(SELECT guaranteed_at FROM author_tour_departures t WHERE t.id=b.departure_id) AS guaranteed_at,COALESCE(p.name,c.name) AS agent_name,o.name AS organizer_name FROM author_tour_sales_bookings b LEFT JOIN providers p ON p.id=b.agent_id LEFT JOIN clients c ON c.id=b.buyer_client_id JOIN providers o ON o.id=b.owner_provider_id WHERE ${isClient(req) ? 'b.buyer_client_id=$1' : '(b.agent_id=$1 OR b.owner_provider_id=$1)'}${departure ? ' AND b.departure_id=$2' : ''} ORDER BY b.created_at DESC`,
        departure ? [req.user.id, departure] : [req.user.id],
      );
      const ids = r.rows.map((b) => b.id);
      const events = ids.length
        ? (
            await pool.query(
              'SELECT id,booking_id,actor_id,event,details,created_at FROM author_tour_sales_events WHERE booking_id=ANY($1::uuid[]) ORDER BY id',
              [ids],
            )
          ).rows
        : [];
      res.json(
        r.rows.map((b) => ({
          ...b,
          due_uzs: due(b),
          is_owner: owns(req, b),
          events: events.filter((e) => e.booking_id === b.id),
        })),
      );
    }),
  );
  router.post(
    '/bookings/:id/action',
    run(async (req, res) => {
      const action = req.body.action,
        reference = line(req.body.reference, 1000);
      res.json(
        await tx(async (db) => {
          const b = (
            await db.query(
              `SELECT * FROM author_tour_sales_bookings WHERE id=$1 AND ${buyerWhere(req)} FOR UPDATE`,
              [req.params.id, req.user.id],
            )
          ).rows[0];
          if (!b) {
            const e = Error('Booking not found');
            e.status = 404;
            throw e;
          }
          const owner = owns(req, b),
            buyer = buys(req, b);
          let status,
            hold = b.hold_until;
          if (
            ['requested', 'awaiting_payment'].includes(b.status) &&
            !['request-refund', 'extend-balance'].includes(action) &&
            new Date(hold) <= new Date()
          )
            fail('The reservation has expired');
          if (b.snapshot.rehearsal && !['confirm', 'cancel'].includes(action))
            fail('Payment disabled for rehearsals');
          if (owner && action === 'confirm' && !(await agentAccess(db, req.user))) {
            throw Object.assign(new Error('Tour agent account required'), {status:403});
          }
          if (action === 'confirm' && owner && b.status === 'requested') {
            if (reference.length < 3) fail('Supplier confirmation reference required');
            status = 'awaiting_payment';
            hold = new Date(Date.now() + 30 * 60 * 1000);
            await db.query('UPDATE author_tour_sales_bookings SET supplier_reference=$2 WHERE id=$1', [
              b.id,
              reference,
            ]);
          } else if (action === 'bank-payment' && buyer && b.status === 'awaiting_payment') {
            if (b.snapshot.payment_method === 'payme' || !b.snapshot.bank_details || reference.length < 5)
              fail('Bank instructions and transfer reference required');
            status = 'payment_review';
            if (Number(b.paid_uzs) > 0 && reference === b.payment_reference)
              fail('Provide a new transfer reference for the balance');
            const pending = (
              await db.query(
                "SELECT id FROM topup_orders WHERE author_tour_booking_id=$1 AND status IN ('created','pending') AND expires_at>NOW()",
                [b.id],
              )
            ).rowCount;
            if (pending)
              fail('Finish or cancel the active Payme transaction before switching payment methods');
            await db.query('UPDATE author_tour_sales_bookings SET payment_reference=$2 WHERE id=$1', [
              b.id,
              reference,
            ]);
          } else if (action === 'verify-bank' && owner && b.status === 'payment_review') {
            if (req.body.received !== true || reference.length < 5)
              fail('Verify the received amount and bank statement reference');
            if (
              (
                await db.query(
                  "SELECT 1 FROM author_tour_sales_events WHERE booking_id=$1 AND event='verify-bank' AND details->>'reference'=$2",
                  [b.id, reference],
                )
              ).rowCount
            )
              fail('This bank receipt has already been recorded');
            const receipt = await recordReceipt(db, b, req.body.amount_uzs, 'bank');
            await event(db, b.id, req.user.id, action, { reference, status: receipt.status });
            return receipt;
          } else if (action === 'reject-bank' && owner && b.status === 'payment_review') {
            if (reference.length < 5) fail('Reason required');
            status = 'awaiting_payment';
            if (!Number(b.paid_uzs)) hold = new Date(Date.now() + 30 * 60 * 1000);
          } else if (
            action === 'extend-balance' &&
            owner &&
            b.status === 'awaiting_payment' &&
            Number(b.paid_uzs) > 0 &&
            new Date(hold) <= new Date()
          ) {
            status = 'awaiting_payment';
            hold = new Date(Date.now() + 24 * 3600000);
          } else if (
            action === 'cancel' &&
            Number(b.paid_uzs) === 0 &&
            (owner || buyer) &&
            ['requested', 'awaiting_payment', 'payment_cancelled'].includes(b.status)
          )
            status = 'cancelled';
          else if (
            action === 'request-refund' &&
            (owner || buyer) &&
            Number(b.paid_uzs) > 0 &&
            ['paid', 'awaiting_payment'].includes(b.status)
          ) {
            if (reference.length < 5) fail('Refund reason required');
            status = 'refund_requested';
          } else if (action === 'bank-refunded' && owner && b.status === 'refund_requested') {
            const online = (
              await db.query(
                "SELECT id FROM topup_orders WHERE author_tour_booking_id=$1 AND status='paid'",
                [b.id],
              )
            ).rowCount;
            if (online) fail('Refund this online payment through the merchant account');
            if (req.body.received !== true || reference.length < 5)
              fail('Bank refund reference and completion confirmation required');
            status = 'refunded';
            await db.query('UPDATE author_tour_sales_bookings SET paid_uzs=0 WHERE id=$1', [b.id]);
          } else {
            const e = Error('Action not allowed for this role or booking state');
            e.status = 409;
            throw e;
          }
          const r = await db.query(
            'UPDATE author_tour_sales_bookings SET status=$2,hold_until=$3,updated_at=NOW() WHERE id=$1 RETURNING *',
            [b.id, status, hold],
          );
          await event(db, b.id, req.user.id, action, { reference, status });
          return r.rows[0];
        }),
      );
    }),
  );
  router.post(
    '/bookings/:id/payment-order',
    run(async (req, res) => {
      if (!paymentConfig(env).payme) {
        const e = Error('Online payment is not configured. Use the published bank instructions.');
        e.status = 503;
        throw e;
      }
      res.json(
        await tx(async (db) => {
          const b = (
            await db.query(
              `SELECT * FROM author_tour_sales_bookings WHERE id=$1 AND ${buyerColumn(req)}=$2 FOR UPDATE`,
              [req.params.id, req.user.id],
            )
          ).rows[0];
          if (!b) {
            const e = Error('Booking not found');
            e.status = 404;
            throw e;
          }
          if (
            b.snapshot.rehearsal ||
            b.snapshot.payment_method === 'bank' ||
            b.status !== 'awaiting_payment' ||
            new Date(b.hold_until) <= new Date()
          )
            fail('A confirmed reservation within its payment deadline is required');
          const prior = (
            await db.query(
              "SELECT * FROM topup_orders WHERE author_tour_booking_id=$1 AND status IN ('created','pending') AND expires_at>NOW() ORDER BY id DESC LIMIT 1",
              [b.id],
            )
          ).rows[0];
          if (prior?.pay_url) return { pay_url: prior.pay_url, order_id: prior.id };
          const amount = Math.round(due(b) * 100);
          if (!Number.isSafeInteger(amount) || amount <= 0) fail('Invalid amount');
          const redirect = `${String(env.SITE_URL || 'https://travella.uz').replace(/\/+$/, '')}/ru/${isClient(req) ? 'client/dashboard?tab=bookings&' : 'dashboard/bookings?tab=outgoing&'}booking=${b.id}`;
          const o = (
            await db.query(
              `INSERT INTO topup_orders(client_id,amount,amount_tiyin,provider,status,purpose,order_type,author_tour_booking_id,actor_role,actor_id,expires_at,redirect_url,meta)
    VALUES(NULL,$1,$1,'payme','created','author_tour_booking','author_tour_booking',$2,$7,$3,$4,$5,$6::jsonb) RETURNING *`,
              [
                amount,
                b.id,
                req.user.id,
                b.hold_until,
                redirect,
                JSON.stringify({ booking_id: b.id }),
                req.user.role,
              ],
            )
          ).rows[0];
          const url = payUrl(o.id, amount, redirect, env);
          await db.query('UPDATE topup_orders SET pay_url=$2 WHERE id=$1', [o.id, url]);
          await event(db, b.id, req.user.id, 'payment_order', { order_id: o.id, amount_uzs: amount / 100 });
          return { pay_url: url, order_id: o.id };
        }),
      );
    }),
  );
  router.use((e, req, res, next) => {
    if (res.headersSent) return next(e);
    if (!e.status) console.error('[author-tour-sales]', e.message);
    res.status(e.status || 500).json({ message: e.status ? e.message : 'Unable to process tour sale' });
  });
  return router;
}
module.exports = { createAuthorTourSalesRouter };
