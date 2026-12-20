// Each retry consumes a specific failed attempt. Serialize both participants on
// the existing booking and commit a new journal entry before contacting Telegram.
function retryDecision(history, expected) {
  const last = history[0];
  if (!last || !expected || String(last.id) !== String(expected) ||
      history.some(e => !['failed', 'skipped'].includes(e.status))) return 409;
  if (last.resend && Date.now() - Date.parse(last.created_at) < 60000) return 429;
  return 200;
}

async function reserve(pool, claim) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const result = await claim(db);
    await db.query('COMMIT');
    return result;
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  } finally {
    db.release();
  }
}

function retryHandler({ pool, tour = false, send }) {
  return async (req, res) => {
    const { id } = req.params;
    const { role, id: userId } = req.user;
    if (!['client','provider'].includes(role)) return res.sendStatus(403);
    const client = role === 'client';
    try {
      const claim = await reserve(pool, async db => {
        const sql = tour
          ? `SELECT *, hold_until > NOW() AS active FROM author_tour_sales_bookings
             WHERE id=$1 AND ${client ? 'buyer_client_id=$2' : '(owner_provider_id=$2 OR agent_id=$2)'} FOR UPDATE`
          : `SELECT id, provider_id, status FROM bookings
             WHERE id=$1 AND ${client ? 'client_id=$2' : '(provider_id=$2 OR requester_provider_id=$2)'} FOR UPDATE`;
        const b = (await db.query(sql, [id, userId])).rows[0];
        if (!b) return { code: 404 };
        if (tour ? b.status !== 'requested' || !b.active || b.snapshot?.rehearsal : b.status !== 'pending')
          return { code: 409 };
        const { rows } = tour
          ? await db.query(`SELECT id, created_at, details->>'status' AS status, event='telegram_retry' AS resend
              FROM author_tour_sales_events WHERE booking_id=$1 AND event IN ('telegram_claimed','telegram_retry')
              ORDER BY id DESC`, [id])
          : await db.query(`SELECT id, created_at, metadata->>'status' AS status, metadata->>'resend'='true' AS resend
              FROM telegram_bot_events WHERE actor_role='provider' AND actor_id=$2
              AND metadata->>'booking_id'=$1 AND event_type LIKE 'booking_notification_%' ORDER BY id DESC`,
            [String(b.id), b.provider_id]);
        const code = retryDecision(rows, req.body?.attempt_id);
        if (code !== 200) return { code };
        const record = tour
          ? await db.query(`INSERT INTO author_tour_sales_events(booking_id,event,details)
              VALUES($1,'telegram_retry','{"status":"pending"}') RETURNING id`, [id])
          : await db.query(`INSERT INTO telegram_bot_events(actor_role,actor_id,event_type,metadata)
              VALUES('provider',$1,'booking_notification_pending',$2) RETURNING id`,
            [b.provider_id, JSON.stringify({ booking_id:b.id, status:'pending', resend:true })]);
        return { code, booking:b, retryId:record.rows[0].id };
      });
      if (claim.code !== 200) return res.status(claim.code).json({error: claim.code === 429 ? 'retry_later' : 'retry_unavailable'});
      const entries = await send(claim);
      return res.json({ entries });
    } catch (error) {
      console.error('[booking-notification] retry unavailable', id, error.code || 'internal');
      return res.status(503).json({error:'retry_unavailable'});
    }
  };
}

module.exports = { retryHandler, retryDecision, reserve };
