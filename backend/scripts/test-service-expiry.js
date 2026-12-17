const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const { readFileSync } = require('node:fs');
const { applyServiceExpiry } = require('../utils/applyServiceExpiry');
const pg = new PGlite();
require.cache[require.resolve('../db')] = { exports: {query: async sql => {
  const r = await pg.query(sql);
  return {...r, rowCount:r.rows.length};
}}};
const { startExpirationWorker } = require('../jobs/cleanupExpiredServicesJob');
async function test() {
  const details = {expiration:'old'};
  assert.equal(applyServiceExpiry({expiration_at:'2027-01-10T10:00Z'}, {}, details), '2027-01-10T10:00Z');
  assert.equal(applyServiceExpiry({}, {expire_at:null}, details), null);
  await pg.exec(`
    CREATE TABLE services(id int primary key, category text default 'refused_tour', status text default 'published',
      expiration_at timestamptz, details jsonb default '{}', deleted_at timestamptz, updated_at timestamptz);
    CREATE FUNCTION parse_iso_minute_utc(t text) RETURNS timestamptz LANGUAGE sql AS $$ SELECT t::timestamptz $$;`);
  const migration = readFileSync(require.resolve('../migrations/20261217_service_expiration.sql'),'utf8');
  await pg.exec(migration);
  await pg.exec(migration);
  await pg.exec(`
    INSERT INTO services(id,expiration_at) VALUES (1,now()+interval '1 second'),(2,null),(3,now()-interval '1 minute');
    UPDATE services SET status='draft' WHERE id=3;
    INSERT INTO services(id,details) VALUES (4,'{"expiration":"2027-02-01T15:00:00+05:00"}');
    UPDATE services SET details=details||'{"food":"BB"}' WHERE id=1;`);
  const row = async id => (await pg.query('select *,clock_timestamp() as observed from services where id=$1',[id])).rows[0];
  assert.ok((await row(1)).expiration_at);
  assert.equal((await row(4)).expiration_at.toISOString(),'2027-02-01T10:00:00.000Z');
  await pg.exec("UPDATE services SET details=details-'expiration' WHERE id=4");
  assert.equal((await row(4)).expiration_at,null);
  await pg.exec("UPDATE services SET expiration_at=now()+interval '3.5 seconds' WHERE id=1");
  const deadline = (await row(1)).expiration_at;
  assert.equal(+new Date((await row(1)).details.expiration),+deadline);
  const timer = startExpirationWorker();
  try {
    const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
    await wait(2100);
    assert.equal((await row(1)).status,'published');
    await wait(3000);
    const final = await row(1);
    assert.equal(final.status,'archived');
    assert.equal(final.details.isActive,false);
    assert.equal(+final.expiration_at,+deadline);
    assert.ok(final.updated_at>=deadline);
    assert.equal((await row(2)).status,'published');
    assert.equal((await row(3)).status,'draft');
    assert.equal((await row(4)).status,'published');
    console.log('PASS', deadline, final.updated_at, 'delay ms',final.updated_at-deadline);
  } finally { clearInterval(timer); }
}
test().catch(e=>{ console.error(e.message,e.stack.slice(0,250));process.exitCode=1; }).finally(()=>pg.close());
