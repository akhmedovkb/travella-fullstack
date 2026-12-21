const { randomBytes } = require('node:crypto');
function createTourInbox(pool) {
  let ready;
  function init() {
    if (!ready)
      ready = pool
        .query(
          `CREATE TABLE IF NOT EXISTS telegram_group_tour_queries(
     token text PRIMARY KEY, group_id bigint NOT NULL, owner_id bigint NOT NULL, thread_id bigint NOT NULL,
     message_id bigint NOT NULL, reply_id bigint, query jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
     expires_at timestamptz NOT NULL DEFAULT now()+interval '15 minutes',
     subscribed boolean NOT NULL DEFAULT false, seen bigint[] NOT NULL DEFAULT '{}',
     next_check timestamptz NOT NULL DEFAULT now(), UNIQUE(group_id,message_id));
     CREATE INDEX IF NOT EXISTS tg_tour_group_recent ON telegram_group_tour_queries(group_id,created_at);
     CREATE INDEX IF NOT EXISTS tg_tour_group_reply ON telegram_group_tour_queries(group_id,reply_id);
     CREATE INDEX IF NOT EXISTS tg_tour_due ON telegram_group_tour_queries(next_check) WHERE subscribed`,
        )
        .catch((err) => {
          ready = null;
          throw err;
        });
    return ready;
  }
  async function locked(key, fn) {
    await init();
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['tour-auto:' + key]);
      const value = await fn(db);
      await db.query('COMMIT');
      return value;
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally {
      db.release();
    }
  }
  return {
    init,
    async claim({ group, owner, thread, message, query, follow }) {
      return locked(group, async (db) => {
        // Persist only structured search fields. No raw group messages, usernames or phone numbers.
        const {
          rows: [r],
        } = await db.query(
          `SELECT
       count(*) FILTER(WHERE created_at>now()-interval '1 minute') AS recent,
       count(*) FILTER(WHERE owner_id=$2 AND created_at>now()-interval '2 minutes') AS personal,
       bool_or(message_id=$5) AS redelivery,
       bool_or(owner_id=$2 AND thread_id=$3 AND query=$4::jsonb) AS repeated
       FROM telegram_group_tour_queries WHERE group_id=$1 AND created_at>now()-interval '5 minutes'`,
          [group, owner, thread, JSON.stringify(query), message],
        );
        if (r.redelivery) return;
        if (r.repeated && !(follow && query.destination == null)) return { reason: 'repeat' };
        if (Number(r.personal) >= (follow ? 5 : 2)) return { reason: 'user_rate' };
        if (Number(r.recent) >= (follow ? 6 : 3)) return { reason: 'group_rate' };
        const token = randomBytes(12).toString('hex');
        const result = await db.query(
          `INSERT INTO telegram_group_tour_queries(token,group_id,owner_id,thread_id,message_id,query)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING token`,
          [token, group, owner, thread, message, JSON.stringify(query)],
        );
        // A redelivery of the same Telegram message is not a missed question.
        return result.rows[0];
      });
    },
    async sent(token, reply) {
      await pool.query('UPDATE telegram_group_tour_queries SET reply_id=$2 WHERE token=$1', [token, reply]);
    },
    async previous(group, thread, reply) {
      await init();
      return (
        await pool.query(
          `SELECT owner_id,query FROM telegram_group_tour_queries
       WHERE group_id=$1 AND thread_id=$2 AND reply_id=$3 AND created_at>now()-interval '15 minutes'`,
          [group, thread, reply],
        )
      ).rows[0];
    },
    async get(token, owner) {
      await init();
      return (
        await pool.query(
          `SELECT * FROM telegram_group_tour_queries WHERE token=$1 AND owner_id=$2 AND expires_at>now()`,
          [token, owner],
        )
      ).rows[0];
    },
    async subscribe(item, owner, baseline) {
      return locked('owner:' + owner, async (db) => {
        const { rows } = await db.query(
          `SELECT token,query=$2::jsonb AS same FROM telegram_group_tour_queries
         WHERE owner_id=$1 AND subscribed AND expires_at>now()`,
          [owner, item.query],
        );
        const existing = rows.find((r) => r.same);
        if (existing) return existing.token;
        if (rows.length >= 5) return null;
        const until = item.query.windows.at(-1)[1];
        const result = await db.query(
          `UPDATE telegram_group_tour_queries SET subscribed=true,
        expires_at=(($3::date+1)::timestamp AT TIME ZONE 'Asia/Tashkent'),seen=$4
        WHERE token=$1 AND owner_id=$2 AND expires_at>now() AND $3::date>=(now() AT TIME ZONE 'Asia/Tashkent')::date RETURNING token`,
          [item.token, owner, until, baseline],
        );
        return result.rows[0]?.token;
      });
    },
    async stop(token, owner) {
      await init();
      await pool.query(
        'UPDATE telegram_group_tour_queries SET subscribed=false,expires_at=now() WHERE token=$1 AND owner_id=$2',
        [token, owner],
      );
    },
    async due() {
      await init();
      await pool.query('DELETE FROM telegram_group_tour_queries WHERE expires_at<now()');
      return (
        await pool.query(`WITH due AS (
       SELECT token FROM telegram_group_tour_queries WHERE subscribed AND expires_at>now() AND next_check<=now()
       ORDER BY next_check LIMIT 25 FOR UPDATE SKIP LOCKED)
       UPDATE telegram_group_tour_queries q SET next_check=now()+interval '3 minutes'
       FROM due WHERE q.token=due.token RETURNING q.*`)
      ).rows;
    },
    async reserveAlert(token, ids) {
      const result = await pool.query(
        `UPDATE telegram_group_tour_queries SET seen=seen||$2::bigint[]
      WHERE token=$1 AND subscribed AND expires_at>now() AND NOT(seen && $2::bigint[]) RETURNING token`,
        [token, ids],
      );
      return !!result.rows.length;
    },
    async releaseAlert(token, ids) {
      await pool.query(
        `UPDATE telegram_group_tour_queries SET seen=ARRAY(SELECT v FROM unnest(seen) v WHERE NOT(v=ANY($2::bigint[]))) WHERE token=$1`,
        [token, ids],
      );
    },
  };
}
module.exports = { createTourInbox };
