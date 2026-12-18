// Seed only exact staging identities present in this database. No production
// profiles, services, moderation decisions or account flags are modified.
const providers = [
  [1682,'agent','agent.20261210'], [1708,'agent','agent2.20261217'],
  [1683,'guide','guide.20261210'], [1684,'transport','transport.20261210'],
  [1685,'hotel','hotel.20261210'], [1686,'restaurant','restaurant.20261210'],
  [1712,'activity','activity.20261217'], [1713,'media','media.20261217'],
];
async function ensure(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS tour_test_members (
      kind text NOT NULL, account_id bigint NOT NULL, email text NOT NULL, supplier_type text,
      PRIMARY KEY(kind,account_id)
    );
    CREATE TABLE IF NOT EXISTS tour_test_drafts (
      agent_id bigint PRIMARY KEY, revision integer NOT NULL, plan jsonb NOT NULL,
      quote jsonb NOT NULL, sent boolean NOT NULL DEFAULT false, updated_at timestamptz DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS tour_test_requests (
      agent_id bigint NOT NULL REFERENCES tour_test_drafts(agent_id),
      revision integer NOT NULL, supplier_id bigint NOT NULL, items jsonb NOT NULL,
      confirmed boolean NOT NULL DEFAULT false, PRIMARY KEY(agent_id, revision, supplier_id)
    );
    CREATE TABLE IF NOT EXISTS tour_test_publications (
      agent_id bigint NOT NULL REFERENCES tour_test_drafts(agent_id),
      revision integer NOT NULL, start_date date NOT NULL,
      service_id bigint NOT NULL UNIQUE, departure_id uuid NOT NULL UNIQUE,
      PRIMARY KEY(agent_id,revision), UNIQUE(agent_id,start_date)
    );
    INSERT INTO tour_test_members(kind,account_id,email)
      SELECT 'client',id,lower(email) FROM clients
      WHERE id=756 AND lower(email)='test.client.20261217@example.com'
      ON CONFLICT DO NOTHING;
  `);
  for (const [id,type,stem] of providers) {
    await db.query(`INSERT INTO tour_test_members(kind,account_id,email,supplier_type)
      SELECT 'provider',id,lower(email),type FROM providers
      WHERE id=$1 AND type=$2 AND lower(email)=$3 ON CONFLICT DO NOTHING`,
      [id,type,'test.'+stem+'@example.com']);
  }
  // Also covers bulk imports and alternative write paths. Archived records
  // stay archived. The guard is independent of mutable title/JSON metadata.
  await db.query(`
    CREATE OR REPLACE FUNCTION protect_tour_test_offer() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF EXISTS (SELECT 1 FROM tour_test_members WHERE kind='provider' AND account_id=NEW.provider_id) THEN
        IF TG_TABLE_NAME = 'provider_services' THEN
          NEW.is_active := false;
        ELSIF lower(coalesce(NEW.status::text,'')) NOT IN ('draft','archived','deleted','rejected','inactive','expired','unpublished') THEN
          RAISE EXCEPTION 'Test account cannot publish an offer' USING ERRCODE='23514';
        END IF;
      END IF;
      RETURN NEW;
    END $$;
    DO $$ DECLARE tab text;
    BEGIN
      FOREACH tab IN ARRAY ARRAY['services','provider_services'] LOOP
        IF NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid=tab::regclass AND tgname='protect_tour_test_offer') THEN
          EXECUTE format('CREATE TRIGGER protect_tour_test_offer BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION protect_tour_test_offer()',tab);
        END IF;
      END LOOP;
    END $$;
  `);
}
module.exports = {ensure};
if (require.main === module) {
  const db = require('../db');
  ensure(db).catch(e=>{ console.error('Tour sandbox migration',e.message); process.exitCode=1; }).finally(()=>db.end());
}
