const { reserve, retryDecision } = require('./bookingTelegramRetry');
const { sendBookingNotification, withBookingJournal } = require('./bookingTelegramJournal');
const { routeFor } = require('./testBookingTelegram');

// This operation cannot restore a booking or retry the supplier's notification.
function expirationRetry(pool, http) {
  return async (req, res) => {
    const { role, id: user } = req.user;
    if (!['provider', 'client'].includes(role)) return res.sendStatus(403);
    const client = role === 'client';
    try {
      const claim = await reserve(pool, async db => {
        const { rows: [booking] } = await db.query(
          `SELECT b.id,b.status,b.provider_id,b.client_id,b.requester_provider_id,s.title
           FROM bookings b LEFT JOIN services s ON s.id=b.service_id
           WHERE b.id=$1 AND ${client ? 'b.client_id=$2 AND b.requester_provider_id IS NULL' : 'b.requester_provider_id=$2'}
           FOR UPDATE OF b`, [req.params.id, user]);
        if (!booking) return { code:404 };
        if (booking.status !== 'cancelled_unpaid' || !(await routeFor(db,role,user))) return {code:409};
        const { rows } = await db.query(
          `SELECT id,created_at,metadata->>'status' AS status,metadata->>'resend'='true' AS resend
           FROM telegram_bot_events WHERE actor_role=$1 AND actor_id=$2 AND event_type='booking_status_notification'
           AND metadata->>'booking_id'=$3 AND metadata->>'target'='requester' AND metadata->>'action'='expired'
           ORDER BY id DESC`, [role,user,String(booking.id)]);
        const code = retryDecision(rows,req.body?.attempt_id);
        if (code !== 200) return {code};
        const event = { action:'expired', target:'requester' };
        const {rows:[pending]} = await db.query(
          `INSERT INTO telegram_bot_events(actor_role,actor_id,event_type,metadata)
           VALUES($1,$2,'booking_status_notification',$3) RETURNING id`,
          [role,user,JSON.stringify({...event,booking_id:booking.id,status:'pending',resend:true,bot:'main'})]);
        return {code,booking,event,retryId:pending.id};
      });
      if (claim.code !== 200) return res.status(claim.code).json({error:'retry_unavailable'});
      const { booking, event, retryId } = claim;
      // Resolve membership again just before delivery. No fallback chat on this path.
      const actors = { id:booking.id,serviceTitle:booking.title,[client?'client':'agent']:{ id:user } };
      await sendBookingNotification(actors,'',http,metadata=>pool.query(
        `UPDATE telegram_bot_events SET metadata=$2,created_at=now()
         WHERE id=$1 AND event_type='booking_status_notification' AND metadata->>'status'='pending'`,
        [retryId,JSON.stringify(metadata)]),event,pool);
      const [updated] = await withBookingJournal(pool,[booking]);
      return res.json({ entries:updated.telegram_journal });
    } catch {
      return res.status(503).json({error:'retry_unavailable'});
    }
  };
}
module.exports = { expirationRetry };
