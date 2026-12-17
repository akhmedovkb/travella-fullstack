require("dotenv").config();
const pool = require("../db");

pool.query(`
  ALTER TABLE IF EXISTS leads
    ADD COLUMN IF NOT EXISTS telegram_registration_updated_at TIMESTAMPTZ
`)
  .catch((error) => {
    console.error("[schema] lead registration timestamp migration failed", error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
