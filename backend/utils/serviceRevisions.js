const { assertServiceSubmittable } = require("./serviceSubmitValidation");
const { marketplaceAllowed } = require("./marketplaceAccess");

const publishedStates = new Set(["published", "active", "approved"]);
const versionSql = "to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')";
const fields = ["title", "description", "price", "category", "images", "availability", "details", "vehicle_model"];
const publicFields = row => Object.fromEntries(fields.map(field => [field, row[field] ?? null]));
const published = row => row && !row.deleted_at && publishedStates.has(String(row.status).toLowerCase());
const fault = (code, message, status = 409) => Object.assign(new Error(message), { code, status });

async function ensureServiceRevisions(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS service_revisions (
      id BIGSERIAL PRIMARY KEY,
      service_id BIGINT NOT NULL,
      provider_id BIGINT NOT NULL,
      base_version TEXT NOT NULL,
      base_content JSONB NOT NULL,
      proposed_content JSONB NOT NULL,
      author_publication JSONB,
      status TEXT NOT NULL CHECK (status IN ('draft','pending','approved','rejected','withdrawn')),
      reason TEXT,
      reviewed_by BIGINT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      reviewed_at TIMESTAMPTZ
    );
    CREATE UNIQUE INDEX IF NOT EXISTS service_revisions_one_open
      ON service_revisions(service_id) WHERE status IN ('draft','pending');
    CREATE INDEX IF NOT EXISTS service_revisions_latest ON service_revisions(service_id,id DESC);
    CREATE INDEX IF NOT EXISTS service_revisions_pending ON service_revisions(id DESC) WHERE status='pending';
  `);
}

async function lockService(db, id) {
  const { rows } = await db.query(`SELECT *, ${versionSql} AS edit_version FROM services WHERE id=$1 FOR UPDATE`, [id]);
  return rows[0];
}

async function transaction(pool, work) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const result = await work(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

function requireCurrent(service, baseVersion) {
  if (!published(service) || !baseVersion || service.edit_version !== baseVersion) {
    throw fault("SERVICE_REVISION_STALE", "Опубликованная карточка или её статус изменились. Откройте актуальную версию и отправьте правки заново.");
  }
}

async function checkProposal(db, service, candidate, authorPublication) {
  const { rows } = await db.query("SELECT type FROM providers WHERE id=$1", [service.provider_id]);
  if (candidate.category !== service.category || !marketplaceAllowed(rows[0]?.type, candidate.category)) {
    throw fault("SERVICE_REVISION_CATEGORY", "Для другой категории создайте отдельную услугу.", 400);
  }
  if (candidate.category === "author_tour" && !authorPublication?.snapshot) {
    throw fault("SERVICE_REVISION_AUTHOR_PRICE", "Сначала сохраните подтверждённую калькуляцию тура.", 400);
  }
  assertServiceSubmittable(candidate);
}

// Call inside the same transaction holding the service row lock.
async function saveServiceRevision(db, service, candidate, { draft = false, authorPublication = null } = {}) {
  requireCurrent(service, service.edit_version);
  const proposed = publicFields(candidate);
  if (!draft) await checkProposal(db, service, proposed, authorPublication);
  const open = await db.query("SELECT id,status FROM service_revisions WHERE service_id=$1 AND status IN ('draft','pending') FOR UPDATE", [service.id]);
  if (open.rows[0]?.status === "pending") {
    throw fault("SERVICE_REVISION_PENDING", "Правки уже на модерации. Дождитесь решения или отзовите их.");
  }
  const status = draft ? "draft" : "pending";
  const values = [service.id, service.provider_id, service.edit_version, JSON.stringify(publicFields(service)),
    JSON.stringify(proposed), authorPublication ? JSON.stringify(authorPublication) : null, status];
  const sql = open.rows.length
    ? `UPDATE service_revisions SET base_version=$3,base_content=$4,proposed_content=$5,author_publication=$6,status=$7,updated_at=now()
         WHERE service_id=$1 AND provider_id=$2 AND status='draft' RETURNING id,status`
    : `INSERT INTO service_revisions (service_id,provider_id,base_version,base_content,proposed_content,author_publication,status)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id,status`;
  return (await db.query(sql, values)).rows[0];
}

async function providerRevisionAction(pool, serviceId, providerId, id, action) {
  return transaction(pool, async db => {
    const service = await lockService(db, serviceId);
    const { rows } = await db.query("SELECT * FROM service_revisions WHERE id=$1 AND service_id=$2 AND provider_id=$3 FOR UPDATE", [id, serviceId, providerId]);
    const revision = rows[0];
    if (!service || String(service.provider_id) !== String(providerId) || !revision) {
      throw fault("SERVICE_REVISION_NOT_FOUND", "Версия не найдена.", 404);
    }
    if (action === "submit" && revision.status === "draft") {
      requireCurrent(service, revision.base_version);
      await checkProposal(db, service, revision.proposed_content, revision.author_publication);
    } else if (action !== "withdraw" || !["pending", "draft"].includes(revision.status)) {
      throw fault("SERVICE_REVISION_STATE", "Статус версии уже изменился. Обновите страницу.");
    }
    const status = action === "submit" ? "pending" : "withdrawn";
    return (await db.query("UPDATE service_revisions SET status=$2,updated_at=now() WHERE id=$1 RETURNING id,status", [id, status])).rows[0];
  });
}

async function reviewServiceRevision(pool, id, adminId, action, reason) {
  return transaction(pool, async db => {
    const lookup = (await db.query("SELECT service_id,author_publication FROM service_revisions WHERE id=$1", [id])).rows[0];
    if (!lookup) throw fault("SERVICE_REVISION_NOT_FOUND", "Версия не найдена.", 404);
    // Author calculations acquire the project before the service. Use the same lock order.
    if (action === "approve" && lookup.author_publication?.id) {
      await db.query("SELECT id FROM author_tour_projects WHERE id=$1 FOR UPDATE", [lookup.author_publication.id]);
    }
    const service = await lockService(db, lookup.service_id);
    const revision = (await db.query("SELECT * FROM service_revisions WHERE id=$1 FOR UPDATE", [id])).rows[0];
    if (revision.status !== "pending") throw fault("SERVICE_REVISION_STATE", "Эту версию уже рассмотрели или отозвали.");
    if (action === "approve") {
      requireCurrent(service, revision.base_version);
      if (String(service.provider_id) !== String(revision.provider_id)) throw fault("SERVICE_REVISION_STALE", "Поставщик услуги изменился.");
      const proposed = revision.proposed_content;
      await checkProposal(db, service, proposed, revision.author_publication);
      const author = revision.author_publication;
      if (author) {
        const result = await db.query(`UPDATE author_tour_projects SET publication_snapshot=$4::jsonb,published_revision=$5
          WHERE id=$1 AND owner_provider_id=$2 AND marketplace_service_id=$3`,
        [author.id, service.provider_id, service.id, JSON.stringify(author.snapshot), author.revision]);
        if (!result.rowCount) throw fault("SERVICE_REVISION_PROJECT", "Калькуляция больше не связана с этой карточкой.");
      }
      await db.query(`UPDATE services SET title=$2,description=$3,price=$4,images=$5::jsonb,availability=$6::jsonb,
        details=$7::jsonb,vehicle_model=$8,approved_at=now(),approved_by=$9,updated_at=now()
        WHERE id=$1`, [service.id, proposed.title, proposed.description, proposed.price,
        JSON.stringify(proposed.images), JSON.stringify(proposed.availability),
        JSON.stringify(proposed.details), proposed.vehicle_model, adminId]);
    }
    const status = action === "approve" ? "approved" : "rejected";
    return (await db.query(`UPDATE service_revisions SET status=$2,reason=$3,reviewed_by=$4,reviewed_at=now(),updated_at=now()
      WHERE id=$1 RETURNING id,service_id,provider_id,status`, [id, status, reason || null, adminId])).rows[0];
  });
}

module.exports = { ensureServiceRevisions, published, versionSql, saveServiceRevision, providerRevisionAction, reviewServiceRevision };
