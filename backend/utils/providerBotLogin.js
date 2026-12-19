const crypto = require("node:crypto");
const pool = require("../db");

const loginIdPattern = /^[a-f0-9]{32}$/;
let schema;

function ensureSchema() {
  schema ||= pool.query(`
    CREATE TABLE IF NOT EXISTS provider_bot_logins (
      id TEXT PRIMARY KEY,
      secret_hash TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      approved_actor TEXT
    )`
  ).catch((error) => {
    schema = null;
    throw error;
  });
  return schema;
}

const hash = (secret) => crypto.createHash("sha256").update(secret).digest("hex");

async function createLogin() {
  await ensureSchema();
  const id = crypto.randomBytes(16).toString("hex");
  const secret = crypto.randomBytes(32).toString("hex");
  await pool.query("DELETE FROM provider_bot_logins WHERE expires_at <= NOW()");
  await pool.query(
    "INSERT INTO provider_bot_logins VALUES ($1, $2, NOW() + INTERVAL '5 minutes', NULL)",
    [id, hash(secret)]
  );
  return { id, secret };
}

async function approveLogin(id, actor) {
  await ensureSchema();
  const result = await pool.query(
    `UPDATE provider_bot_logins SET approved_actor = $2
     WHERE id = $1 AND expires_at > NOW() AND approved_actor IS NULL`,
    [id, String(actor)]
  );
  return result.rowCount === 1;
}

async function consumeLogin(id, secret) {
  if (!loginIdPattern.test(id) || !/^[a-f0-9]{64}$/.test(secret)) return null;
  await ensureSchema();
  const result = await pool.query(
    `DELETE FROM provider_bot_logins
     WHERE id = $1 AND secret_hash = $2 AND expires_at > NOW() AND approved_actor IS NOT NULL
     RETURNING approved_actor`,
    [id, hash(secret)]
  );
  return result.rows[0]?.approved_actor || null;
}

module.exports = { createLogin, approveLogin, consumeLogin };
