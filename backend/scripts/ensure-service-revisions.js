const pool = require("../db");
const { ensureServiceRevisions } = require("../utils/serviceRevisions");

ensureServiceRevisions(pool)
  .catch(error => {
    console.error("[service revisions] schema setup failed", error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
