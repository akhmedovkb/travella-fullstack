const { test } = require("node:test");
const assert = require("node:assert/strict");
const revisions = require("../utils/serviceRevisions");
const { publicService } = require("../utils/seoPublicServices");

test("published test card keeps its ID, title and price until a matching revision is approved", {
  skip: process.env.AUTHOR_TOUR_TEST_DB !== "1",
}, async () => {
  const { PGlite } = require("@electric-sql/pglite");
  const db = new PGlite();
  const query = async (sql, params) => {
    const result = params === undefined ? (await db.exec(sql)).at(-1) : await db.query(sql, params);
    return { ...result, rowCount: result?.rows?.length || result?.affectedRows || 0 };
  };
  const pool = { query, connect: async () => ({ query, release() {} }) };
  try {
    await db.exec(`
      CREATE TABLE providers(id bigint PRIMARY KEY,type text);
      INSERT INTO providers VALUES(8,'guide');
      CREATE TABLE services(id bigint PRIMARY KEY,provider_id bigint, title text,description text,price numeric,
        category text,images jsonb,availability jsonb,details jsonb,vehicle_model text,
        status text,moderation_status text,deleted_at timestamptz,updated_at timestamptz,
        approved_at timestamptz,approved_by bigint);
      INSERT INTO services VALUES(70001,8,'Тест · версия на витрине','Подтверждённая экскурсия',35,
        'city_tour_guide','["https://example.invalid/old.jpg"]','[]','{"location":"Tashkent","currency":"USD","grossPrice":35}',
        NULL,'published','approved',NULL,now(),now(),1);
    `);
    await revisions.ensureServiceRevisions(pool);
    const current = async () => (await query(`SELECT *, ${revisions.versionSql} AS edit_version FROM services WHERE id=70001`, [])).rows[0];
    const submit = async (changes, options) => {
      const old = await current();
      return revisions.saveServiceRevision(pool, old, { ...old, ...changes }, options);
    };
    const original = publicService(await current());
    const submitted = await submit({ title:"Тест · новые правки", price:47, images:["https://example.invalid/new.jpg"] });
    assert.equal(submitted.status, "pending");
    assert.deepEqual(publicService(await current()), original);
    await assert.rejects(submit({ price:49 }), { code:"SERVICE_REVISION_PENDING" });
    await assert.rejects(revisions.providerRevisionAction(pool, 70001, 9, submitted.id, "withdraw"), { code:"SERVICE_REVISION_NOT_FOUND" });
    await revisions.reviewServiceRevision(pool, submitted.id, 1, "reject", "Уточнить описание");
    assert.deepEqual(publicService(await current()), original);
    const draft = await submit({ title:"Тест · новая версия", price:47, details:{ location:"Tashkent", currency:"USD", grossPrice:47 }, description:"Обновлённая экскурсия" }, { draft:true });
    assert.equal(draft.status, "draft");
    await revisions.providerRevisionAction(pool, 70001, 8, draft.id, "submit");
    assert.deepEqual(publicService(await current()), original);
    const approved = await revisions.reviewServiceRevision(pool, draft.id, 1, "approve", "");
    assert.equal(approved.status, "approved");
    const live = publicService(await current());
    assert.equal(live.id, original.id);
    assert.equal(live.title, "Тест · новая версия");
    assert.equal(live.price, 47);
    await assert.rejects(revisions.reviewServiceRevision(pool, draft.id, 1, "approve", ""), { code:"SERVICE_REVISION_STATE" });
    const stale = await submit({ price:55 });
    await query("UPDATE services SET status='archived',updated_at=now() WHERE id=70001", []);
    await assert.rejects(revisions.reviewServiceRevision(pool, stale.id, 1, "approve", ""), { code:"SERVICE_REVISION_STALE" });
    assert.equal((await current()).status, "archived");
    assert.equal(Number((await current()).price), 47);
  } finally {
    await db.close();
  }
});
