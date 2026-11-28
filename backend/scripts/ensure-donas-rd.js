// Explicit, additive migration. No automatic schema changes on startup or requests.
const fs=require('node:fs');const path=require('node:path');const pool=require('../db');
async function main(){const c=await pool.connect();try{
  await c.query('BEGIN');await c.query("SET LOCAL lock_timeout='5s'");
  await c.query("SELECT pg_advisory_xact_lock(hashtext('donas-rd-migration'))");
  await c.query(fs.readFileSync(path.join(__dirname,'../migrations/20261128_donas_rd.sql'),'utf8'));
  await c.query('COMMIT');console.log('Dona’s R&D schema ready; no operational data changed.');
}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
main().catch(e=>{console.error(e.code||e.message);process.exitCode=1;}).finally(()=>pool.end());
