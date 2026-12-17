const { PROVIDER_SERVICE_CATEGORIES, HOTEL_SERVICE_CATEGORIES } = require('../utils/providerServiceCatalog');

async function ensureAuthorSupplierCatalog(pool) {
  const table = await pool.query("SELECT to_regclass('public.provider_services') AS name");
  if (!table.rows[0]?.name) return;
  const { rows } = await pool.query(`
    SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
    WHERE conname='chk_provider_services_category' AND conrelid='provider_services'::regclass
  `);
  const definition = rows[0]?.definition || '';
  // Keep persisted legacy IDs even when the corresponding choices have been retired.
  const values = [...new Set([...PROVIDER_SERVICE_CATEGORIES, ...HOTEL_SERVICE_CATEGORIES])];
  if (values.every(id => definition.includes("'" + id + "'"))) return;
  if (!values.every(id => /^[a-z0-9_]+$/.test(id))) throw Error('Invalid catalogue ID');
  // ALTER is atomic. The constraint applies to new writes without rewriting previous rows.
  const literals = values.map(id => "'" + id + "'").join(',');
  await pool.query(`
    ALTER TABLE provider_services
      DROP CONSTRAINT IF EXISTS chk_provider_services_category,
      ADD CONSTRAINT chk_provider_services_category
        CHECK (category = ANY(ARRAY[${literals}]::text[])) NOT VALID
  `);
}
if(require.main===module){const pool=require('../db');ensureAuthorSupplierCatalog(pool).then(()=>pool.end()).catch(async()=>{console.error('Unable to prepare supplier service catalog');await pool.end();process.exit(1)});}
module.exports={ensureAuthorSupplierCatalog};
