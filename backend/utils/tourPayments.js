const { fail, money } = require('./authorTourProject');

function commercialTerms(b, snapshot, rate, capacity, start, until) {
  const pair_only = b.pair_only === true,
    minimum_pax = Number(b.minimum_pax || 0),
    deposit_pct = Number(b.deposit_pct ?? 100);
  if (
    !Number.isInteger(minimum_pax) ||
    minimum_pax < 0 ||
    minimum_pax > capacity ||
    (pair_only && (capacity % 2 || minimum_pax % 2))
  )
    fail('Check capacity and minimum group size');
  const agent_price = money(b.agent_price || snapshot.price);
  if (!agent_price || agent_price > Number(snapshot.price) || !money(agent_price * rate))
    fail('Agent price must be positive and cannot exceed retail');
  if (!Number.isInteger(deposit_pct) || deposit_pct < 1 || deposit_pct > 100)
    fail('Invalid deposit percentage');
  const balance_due = deposit_pct === 100 ? null : String(b.balance_due || '');
  if (
    deposit_pct < 100 &&
    (!require('./marketplaceSearchFilters').validDate(balance_due) ||
      balance_due <= until ||
      balance_due > start)
  )
    fail('Balance deadline must be after sales close and no later than departure');
  const video_url = String(b.video_url || '').trim();
  if (video_url && (!/^https:\/\/[^\s]+$/i.test(video_url) || video_url.length > 1800))
    fail('Provide an HTTPS video link');
  return {
    pair_only,
    minimum_pax,
    agent_price,
    agent_uzs: money(agent_price * rate),
    deposit_pct,
    balance_due,
    video_url,
  };
}

function due(b) {
  const paid = Number(b.paid_uzs || 0),
    total = Number(b.total_uzs);
  return paid
    ? Math.round((total - paid) * 100) / 100
    : Math.min(total, Math.max(0.01, Math.round(total * (b.snapshot.deposit_pct || 100)) / 100));
}

async function recordReceipt(db, b, amount, method) {
  if (Number(amount) !== due(b) || !due(b)) fail('Incorrect instalment amount');
  const paid = Math.round((Number(b.paid_uzs) + Number(amount)) * 100) / 100;
  const complete = paid === Number(b.total_uzs);
  // Never release a paid deposit automatically, even if the balance becomes overdue.
  const hold = complete ? b.hold_until : b.snapshot.balance_due + 'T23:59:59+05:00';
  const updated = (
    await db.query(
      `UPDATE author_tour_sales_bookings SET paid_uzs=$2,status=$3,
   snapshot=snapshot||jsonb_build_object('payment_method',$4::text),hold_until=$5,
   paid_at=CASE WHEN $3='paid' THEN NOW() ELSE NULL END,updated_at=NOW() WHERE id=$1 RETURNING *`,
      [b.id, paid, complete ? 'paid' : 'awaiting_payment', method, hold],
    )
  ).rows[0];
  await db.query('INSERT INTO author_tour_sales_events(booking_id,event,details) VALUES($1,$2,$3::jsonb)', [
    b.id,
    complete ? 'balance_received' : 'deposit_received',
    JSON.stringify({ amount_uzs: amount, method }),
  ]);
  if (b.snapshot.minimum_pax) {
    await db.query('SELECT id FROM author_tour_departures WHERE id=$1 FOR UPDATE', [b.departure_id]);
    await db.query(
      `UPDATE author_tour_departures SET guaranteed_at=NOW() WHERE id=$1 AND guaranteed_at IS NULL
    AND (SELECT SUM(pax) FROM author_tour_sales_bookings WHERE departure_id=$1 AND paid_uzs>0 AND status IN ('paid','awaiting_payment','payment_review')) >= $2`,
      [b.departure_id, b.snapshot.minimum_pax],
    );
  }
  return updated;
}

async function payable(db, o) {
  if (!o.author_tour_booking_id) return false;
  const b = (
    await db.query(
      "SELECT * FROM author_tour_sales_bookings WHERE id=$1 AND status='awaiting_payment' AND hold_until>NOW() FOR UPDATE",
      [o.author_tour_booking_id],
    )
  ).rows[0];
  return (
    !!b &&
    b.snapshot.payment_method !== 'bank' &&
    Math.round(due(b) * 100) === Number(o.amount_tiyin || o.amount)
  );
}
async function paid(db, o) {
  if (!(await payable(db, o))) throw Error('ORDER_EXPIRED');
  const b = (
    await db.query('SELECT * FROM author_tour_sales_bookings WHERE id=$1', [o.author_tour_booking_id])
  ).rows[0];
  await recordReceipt(db, b, Number(o.amount_tiyin || o.amount) / 100, 'payme');
  await db.query(
    "INSERT INTO author_tour_sales_events(booking_id,event,details) VALUES($1,'payme_paid',$2::jsonb)",
    [b.id, JSON.stringify({ order_id: o.id })],
  );
}
async function cancelled(db, o, refunded) {
  const id = o.author_tour_booking_id;
  if (refunded) {
    await db.query(
      `UPDATE author_tour_sales_bookings SET paid_uzs=paid_uzs-$2,
   status=CASE WHEN paid_uzs=$2 THEN 'refunded' ELSE 'refund_requested' END,updated_at=NOW()
   WHERE id=$1 AND paid_uzs>=$2`,
      [id, Number(o.amount_tiyin || o.amount) / 100],
    );
  } else {
    await db.query(
      "UPDATE author_tour_sales_bookings SET status='payment_cancelled',updated_at=NOW() WHERE id=$1 AND status='awaiting_payment' AND paid_uzs=0 AND round(total_uzs*COALESCE((snapshot->>'deposit_pct')::int,100))=$2",
      [id, o.amount_tiyin || o.amount],
    );
  }
  await db.query('INSERT INTO author_tour_sales_events(booking_id,event,details) VALUES($1,$2,$3::jsonb)', [
    id,
    refunded ? 'payme_refunded' : 'payment_cancelled',
    JSON.stringify({ order_id: o.id }),
  ]);
}
module.exports = { commercialTerms, due, recordReceipt, payable, paid, cancelled };
