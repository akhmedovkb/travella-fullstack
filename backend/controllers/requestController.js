// backend/controllers/requestController.js
const db = require("../db");
const tg = require("../utils/telegram");
const { logProviderFunnelEvent } = require("../utils/providerFunnel");
const { upsertProviderLeadCrm, updateProviderLeadCrmStatus } = require("../utils/providerLeadCrm");

/* ===================== Helpers ===================== */

function parseTs(v) {
  if (v == null) return null;
  if (typeof v === "number") return v > 1e12 ? v : v * 1000; // sec -> ms
  const n = Date.parse(String(v));
  return Number.isNaN(n) ? null : n;
}

function collectProviderIdsFromUser(user) {
  const ids = [
    user?.id,
    user?.provider_id,
    user?.profile_id,
    user?.company_id,
    user?.agency_id,
    user?.owner_id,
  ]
    .filter((v) => v !== undefined && v !== null)
    .map(Number)
    .filter(Number.isFinite);
  return Array.from(new Set(ids));
}

/**
 * 1) details.expiration / expires_at / expiration_at
 * 2) flight: returnDate | returnFlightDate | endDate | startDate
 * 3) hotel: endDate
 * 4) tour/event: endDate | startDate
 * 5) TTL 30 days from created
 */
function computeServiceExpiryMs(serviceRow, requestCreatedAt) {
  const cat = String(serviceRow.category || "").toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

  // 1) details.expiration / expires_at / expiration_at
  const details = serviceRow.details || {};
  const expiration =
    parseTs(details.expiration) ??
    parseTs(details.expires_at) ??
    parseTs(details.expiration_at);
  if (expiration) return expiration;

  // 2) flight dates
  if (cat.includes("flight") || cat.includes("авиа") || cat.includes("перелет") || cat.includes("перелёт")) {
    const r1 =
      parseTs(details.returnDate) ??
      parseTs(details.returnFlightDate) ??
      parseTs(details.endDate) ??
      parseTs(details.startDate);
    if (r1) return r1;
  }

  // 3) hotel
  if (cat.includes("hotel") || cat.includes("отель") || cat.includes("гостиница")) {
    const r2 = parseTs(details.endDate) ?? parseTs(details.checkout) ?? parseTs(details.checkOut);
    if (r2) return r2;
  }

  // 4) tour/event
  if (cat.includes("tour") || cat.includes("тур") || cat.includes("event") || cat.includes("мероприят")) {
    const r3 = parseTs(details.endDate) ?? parseTs(details.startDate);
    if (r3) return r3;
  }

  // 5) TTL 30 days from created
  const created = parseTs(serviceRow.created_at) ?? parseTs(requestCreatedAt);
  const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
  if (created) return created + THIRTY_DAYS;
  return null;
}

/** авто-очистка просроченных заявок для набора provider_id */
async function cleanupExpiredForProviders(providerIds) {
  if (!Array.isArray(providerIds) || !providerIds.length) return [];
  const { rows } = await db.query(
    `
    SELECT
      r.id AS request_id,
      r.created_at AS request_created_at,
      s.category,
      s.details,
      s.created_at
    FROM requests r
    JOIN services s ON s.id = r.service_id
    WHERE s.provider_id = ANY($1::int[])
    `,
    [providerIds]
  );

  const now = Date.now();
  const toDelete = [];
  for (const row of rows) {
    const expiry = computeServiceExpiryMs(row, row.request_created_at);
    if (expiry && now > expiry) toDelete.push(String(row.request_id));
  }
  if (!toDelete.length) return [];
  await db.query(`DELETE FROM requests WHERE id::text = ANY($1)`, [toDelete]);
  return toDelete;
}

// --- helper: если заявка принадлежит провайдеру и она new — помечаем processed
async function markProcessedIfNew(id, providerIds) {
  const q = await db.query(
    `
    UPDATE requests r
       SET status = 'processed'
     WHERE r.id::text = $1
       AND COALESCE(r.status, 'new') = 'new'
       AND EXISTS (SELECT 1 FROM services s WHERE s.id = r.service_id AND s.provider_id = ANY($2::int[]))
    RETURNING id
    `,
    [id, providerIds]
  );
  return q.rowCount;
}

// --- helper: пометить как "прочитано/обработано" (id может быть строкой)
exports.touchByProvider = async (req, res) => {
  try {
    if (!req.user?.id) return res.status(401).json({ error: "unauthorized" });
    const providerIds = collectProviderIdsFromUser(req.user);

    const id = String(req.params?.id || req.body?.id || "").trim();
    if (!id) return res.status(400).json({ error: "id_required" });

    const changed = await markProcessedIfNew(id, providerIds);

    // если статус изменился на processed — уведомим заявителя
    if (changed > 0) {
      tg.notifyReqStatusChanged({ request_id: id, status: "processed" }).catch(e => {
  console.error("tg.notifyReqStatusChanged failed:", e?.response?.data || e?.message || e);
});

    }

    // дополнительно проверим владение, чтобы не выдавать лишнего
    if (!changed) {
      const own = await db.query(
        `SELECT 1
           FROM requests r
           JOIN services s ON s.id = r.service_id
          WHERE r.id::text = $1 AND s.provider_id = ANY($2::int[])
          LIMIT 1`,
        [id, providerIds]
      );
      if (!own.rowCount) return res.status(404).json({ error: "not_found_or_forbidden" });
    }

    res.json({ success: true, processed: changed });
  } catch (e) {
    console.error("touchByProvider error:", e);
    res.status(500).json({ error: "touch_failed" });
  }
};

/** GET /api/requests/provider/outgoing — заявки, отправленные этим провайдером другим провайдерам */
exports.getProviderOutgoingRequests = async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: "unauthorized" });

    // у провайдера гарантированно получаем client_id (зеркальный клиент)
    const clientId = await ensureClientIdForUser(userId, req.user?.role);
    if (!clientId) return res.status(403).json({ error: "forbidden" });

    const q = await db.query(
      `
      SELECT
        r.id,
        r.created_at,
        COALESCE(r.status, 'new') AS status,
        r.note,
        to_jsonb(td) AS telegram_delivery,
        json_build_object('id', s.id, 'title', COALESCE(s.title, '—')) AS service,
        json_build_object(
          'id', s.provider_id,
          'name', COALESCE(p.name, '—'),
          'phone', p.phone,
          'telegram', p.social,
          'type', p.type
        ) AS provider
      FROM requests r
      LEFT JOIN request_telegram_deliveries td ON td.request_id=r.id
      JOIN services  s ON s.id = r.service_id
      LEFT JOIN providers p ON p.id = s.provider_id
      WHERE r.client_id = $1
      ORDER BY r.created_at DESC
      `,
      [clientId]
    );

    res.json({ items: q.rows.map(row=>({...row,telegram_delivery:require("../utils/requestTelegramDelivery").publicDelivery(row.telegram_delivery)})) });
  } catch (err) {
    console.error("provider outbox error:", err);
    res.status(500).json({ error: "outbox_load_failed" });
  }
};

// ============ helper: гарантированно получить client_id для текущего пользователя ============
// - Если это обычный клиент — возвращаем его id (он есть в clients).
// - Если это провайдер — берём из provider_client_map, иначе создаём "зеркального клиента",
//   записываем связку в map и возвращаем новый client_id.
// ✅ Гарантированно получить client_id для текущего пользователя.
// - Если это обычный клиент — вернём его id.
// - Если это провайдер — найдём/создадим "зеркального клиента" в clients,
//   УЧИТЫВАЯ NOT NULL на password_hash.
async function ensureClientIdForUser(userId, role) {
 return require('../utils/quickRequestIdentity').resolveRequestClientId(db,{id:userId,role});
}
// --- создать/вернуть плейсхолдер-услугу для заявок из Конструктора
async function ensurePlaceholderService(providerId, kindHint = "") {
  const kind = String(kindHint || "").toLowerCase().includes("transport") ? "transport" : "guide";
  const title = kind === "transport"
    ? "[TB] Day service (transport)"
    : "[TB] Day service (guide)";
  const category = kind === "transport" ? "city_tour_transport" : "city_tour_guide";

  // уже есть такой плейсхолдер?
  const q = await db.query(
    `SELECT id FROM services
      WHERE provider_id = $1
        AND title = $2
        AND (details->>'systemTag') IS NOT DISTINCT FROM 'tb_placeholder'
      ORDER BY id LIMIT 1`,
    [providerId, title]
  );
  if (q.rowCount) return q.rows[0].id;

  // создаём новый
  const ins = await db.query(
    `INSERT INTO services (provider_id, title, category, currency, price, details)
     VALUES ($1, $2, $3, 'UZS', 0, $4)
     RETURNING id`,
    [providerId, title, category, { systemTag: 'tb_placeholder', kind }]
  );
  return ins.rows[0].id;
}



/* ===================== Controllers ===================== */

/** POST /api/requests — быстрый запрос (клиент/провайдер, поддержка TourBuilder) */
exports.createQuickRequest = async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: "unauthorized" });

    let {
      service_id,
      provider_id,         // ← добавлено: можно прислать вместо service_id
      dates,               // ← массив дат от TourBuilder
      pax_adult,
      pax_child,
      language,
      city,
      message,
      source,
      note,                // совместимость со старым quick
    } = req.body || {};

    if (typeof note !== 'undefined' && typeof note !== 'string') return res.status(400).json({error:'invalid_note'});
    if (typeof message !== 'undefined' && typeof message !== 'string') return res.status(400).json({error:'invalid_message'});
    note = String(note || '').trim();
    message = String(message || '').trim();
    if(note.length>2000||message.length>2000)return res.status(400).json({error:'message_too_long'});
    // Если пришёл только provider_id — создадим/возьмём плейсхолдер-услугу
    if (!service_id && provider_id) {
      // запрет самозаявки: провайдер не может слать запрос себе
      if (String(req.user?.role || "").toLowerCase() === "provider" && Number(provider_id) === Number(userId)) {
        return res.status(400).json({ error: "self_request_forbidden" });
      }
      const kindHint = String(message || "").toLowerCase().includes("transport") ? "transport" : "guide";
      service_id = await ensurePlaceholderService(Number(provider_id), kindHint);
    }

    if (!service_id) {
      return res.status(400).json({ error: "service_id_required" });
    }

    // сервис существует и доступен клиенту?
    const svcQ = await db.query(
      `
      SELECT id, provider_id, category, title, status, moderation_status, expiration_at, deleted_at
      FROM services
      WHERE id = $1
        AND deleted_at IS NULL
        AND status IN ('published', 'approved', 'active')
        AND COALESCE(LOWER(moderation_status), 'approved') IN ('approved', 'published', 'active')
        AND (expiration_at IS NULL OR expiration_at > now())
        AND COALESCE(NULLIF(LOWER(details->>'isActive'), ''), 'true') <> 'false'
      LIMIT 1
      `,
      [service_id]
    );
    const svc = svcQ.rows[0];
    if (!svc) return res.status(404).json({ error: "service_not_available" });

    // запрет самозаявки (если зашёл провайдер — на свой же сервис)
    if (String(req.user?.role || "").toLowerCase() === "provider" && Number(svc.provider_id) === Number(userId)) {
      return res.status(400).json({ error: "self_request_forbidden" });
    }

    // получить валидный client_id (для FK)
    const clientId = await ensureClientIdForUser(userId, req.user?.role);
    if (!clientId) return res.status(403).json({ error: "forbidden" });

    // Соберём человекочитаемую записку для провайдера
    const datesStr = Array.isArray(dates) && dates.length ? dates.join(", ") : "";
    const paxStr = [
      Number(pax_adult) ? `ADT ${Number(pax_adult)}` : null,
      Number(pax_child) ? `CHD ${Number(pax_child)}` : null,
    ].filter(Boolean).join(" / ");
    const parts = [
      message || (source === "tourbuilder" ? "[TourBuilder]" : "[Marketplace]"),
      datesStr ? `Dates: ${datesStr}` : null,
      city ? `City: ${city}` : null,
      language ? `Lang: ${language}` : null,
      paxStr ? `PAX: ${paxStr}` : null,
      source ? `Source: ${source}` : null,
    ].filter(Boolean);
    const composedNote = parts.join(" • ");

    // дубль той же услуги от того же отправителя? (последняя запись)
    const dup = await db.query(
      `SELECT id, service_id, client_id, status, note, created_at
         FROM requests
        WHERE service_id = $1 AND client_id = $2
        ORDER BY created_at DESC
        LIMIT 1`,
      [service_id, clientId]
    );
    if (dup.rowCount > 0) {
      // если текст заметки тот же — считаем дублем
      if ((dup.rows[0].note || "") === (note || composedNote)) {
        return res.status(409).json({ error: "request_already_sent", id: dup.rows[0].id });
      }
    }

    // новая заявка
    const ins = await db.query(
      `INSERT INTO requests (service_id, client_id, status, note)
       VALUES ($1, $2, 'new', $3)
       RETURNING id, service_id, client_id, status, note, created_at`,
      [service_id, clientId, note || composedNote]
    );
    const newId = ins.rows?.[0]?.id;
    let telegramDelivery={status:"unconfirmed"};
    if (newId) {
      await logProviderFunnelEvent({
        source: source || "web_quick_request",
        actorRole: req.user?.role || "client",
        actorId: userId,
        providerId: svc.provider_id,
        serviceId: service_id,
        category: svc.category,
        eventName: "quick_request_created",
        step: "quick_request",
        status: "created",
        meta: {
          request_id: newId,
          client_id: clientId,
          has_message: !!(message || note),
          city: city || null,
          language: language || null,
          pax_adult: pax_adult || null,
          pax_child: pax_child || null,
        },
      });

      await upsertProviderLeadCrm({
        source: "web_request",
        requestTable: "requests",
        requestId: newId,
        providerId: svc.provider_id,
        clientId,
        serviceId: service_id,
        status: "new",
        note: note || composedNote,
        meta: {
          category: svc.category,
          service_title: svc.title,
          city: city || null,
          language: language || null,
          pax_adult: pax_adult || null,
          pax_child: pax_child || null,
        },
      });

      try { telegramDelivery=await tg.notifyReqNew({request_id:newId,provider_id:svc.provider_id}); }
      catch { telegramDelivery={status:"unconfirmed",error_code:"delivery_record_failed"}; }
    }

    return res.status(201).json({...ins.rows[0],telegram_delivery:telegramDelivery});
  } catch (err) {
    console.error("quick request (TB) error:", err);
    return res.status(500).json({ error: "request_create_failed" });
  }
};


/** GET /api/requests/provider */
exports.getProviderRequests = async (req, res) => {
  try {
    if (!req.user?.id) return res.status(401).json({ error: "unauthorized" });
    const providerIds = collectProviderIdsFromUser(req.user);

    await cleanupExpiredForProviders(providerIds).catch((e) =>
      console.error("cleanupExpiredForProviders error:", e)
    );

    const q = await db.query(
      `
      SELECT
        r.id,
        r.created_at,
        COALESCE(r.status, 'new') AS status,
        r.note,
        to_jsonb(td) AS telegram_delivery,
        json_build_object('id', s.id, 'title', COALESCE(s.title, '—')) AS service,
                json_build_object(
          'id', COALESCE(c.id, p.id),
          'name', COALESCE(c.name, p.name, '—'),
          'phone', COALESCE(c.phone, p.phone),
          'telegram', COALESCE(c.telegram, p.social),
          'type', COALESCE(p2.type, 'client'),
          'provider_id', p2.id
        ) AS client
      FROM requests r
      LEFT JOIN request_telegram_deliveries td ON td.request_id=r.id
      JOIN services s ON s.id = r.service_id
      LEFT JOIN clients   c ON c.id = r.client_id
      LEFT JOIN providers p ON p.id = r.client_id AND c.id IS NULL
      LEFT JOIN providers p2 ON ((NULLIF(c.email,'') IS NOT NULL AND lower(p2.email)=lower(c.email))
                             OR (NULLIF(c.phone,'') IS NOT NULL AND p2.phone=c.phone)) -- если «клиент» на самом деле провайдер
      WHERE s.provider_id = ANY ($1::int[])
      ORDER BY r.created_at DESC
      `,
      [providerIds]
    );

    res.json({ items: q.rows.map(row=>({...row,telegram_delivery:require("../utils/requestTelegramDelivery").publicDelivery(row.telegram_delivery)})) });
  } catch (err) {
    console.error("provider inbox error:", err);
    res.status(500).json({ error: "inbox_load_failed" });
  }
};


/** DELETE /api/requests/:id
 * Разрешаем удалять:
 *  - автору заявки (client_id = текущий user.id либо зеркальный client_id для провайдера)
 *  - владельцу услуги (JOIN services.provider_id ∈ providerIds)
 *  - провайдеру-инициатору (requests.provider_id / author_provider_id / created_by / owner_id ∈ providerIds), если такие колонки есть
 */
exports.deleteRequest = async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: "unauthorized" });

    const id = String(req.params?.id || "").trim();
    if (!id) return res.status(400).json({ error: "id_required" });

    // 1) автор заявки — для провайдера это «зеркальный клиент»
    const clientId = await ensureClientIdForUser(userId, req.user?.role);
    const clientIdStr = String(clientId);

    // 2) набор возможных provider-id (id, provider_id, company_id, …)
    const providerIds = collectProviderIdsFromUser(req.user);

    // helper: пробуем SELECT по «необязательным» колонкам; если нет — не считаем за ошибку
    const trySelect = async (sql, params) => {
      try {
        const q = await db.query(sql, params);
        return q;
      } catch (e) {
        if (
          /column .* does not exist/i.test(String(e?.message)) ||
          /missing FROM-clause entry/i.test(String(e?.message))
        ) {
          return { rowCount: 0, rows: [] };
        }
        throw e;
      }
    };

    // helper: пробуем DELETE; если нет колонки — не считаем за ошибку
    const tryDelete = async (sql, params) => {
      try {
        const q = await db.query(sql, params);
        return q.rowCount || 0;
      } catch (e) {
        if (
          /column .* does not exist/i.test(String(e?.message)) ||
          /missing FROM-clause entry/i.test(String(e?.message))
        ) {
          return 0;
        }
        throw e;
      }
    };

    // NEW: «снимок» — чтобы знать, кому слать уведомление ДО удаления
    const r0 = await db.query(
      `SELECT r.client_id, s.provider_id
         FROM requests r
         JOIN services s ON s.id = r.service_id
        WHERE r.id::text = $1
        LIMIT 1`,
      [id]
    );
    if (!r0.rowCount) return res.status(404).json({ error: "not_found_or_forbidden" });

    const snap = r0.rows[0];
    const isAuthor = String(snap.client_id) === clientIdStr;
    const isOwnerProvider = providerIds.includes(Number(snap.provider_id));

    // В некоторых схемах заявитель может быть провайдером (инициатор), колонка в requests:
    // provider_id / author_provider_id / created_by / owner_id
    let isInitiatorProvider = false;
    if (!isAuthor && !isOwnerProvider && providerIds.length) {
      const cols = ["provider_id", "author_provider_id", "created_by", "owner_id"];
      for (const col of cols) {
        const sel = await trySelect(
          `SELECT 1 FROM requests WHERE id::text = $1 AND ${col} = ANY($2::int[]) LIMIT 1`,
          [id, providerIds]
        );
        if (sel.rowCount > 0) {
          isInitiatorProvider = true;
          break;
        }
      }
    }

    // NEW: отправляем уведомление ДО удаления
    if (isAuthor || isInitiatorProvider) {
      // заявитель удаляет → уведомить владельца услуги
      tg.notifyReqCancelledByRequester({ request_id: id }).catch(e => {
  console.error("tg.notifyReqCancelledByRequester failed:", e?.response?.data || e?.message || e);
});

    } else if (isOwnerProvider) {
      // владелец услуги удаляет → уведомить заявителя
      tg.notifyReqDeletedByProvider({ request_id: id }).catch(e => {
  console.error("tg.notifyReqDeletedByProvider failed:", e?.response?.data || e?.message || e);
});

    }

    let affected = 0;

    // A) мы — автор (client)
    affected += await tryDelete(
      `DELETE FROM requests
        WHERE id::text = $1
          AND client_id::text = $2`,
      [id, clientIdStr]
    );

    // B) мы — владелец услуги (входящие)
    if (!affected && providerIds.length) {
      affected += await tryDelete(
        `DELETE FROM requests r
           USING services s
         WHERE r.id::text = $1
           AND s.id = r.service_id
           AND s.provider_id = ANY($2::int[])`,
        [id, providerIds]
      );
    }

    // C) мы — инициатор-провайдер (исходящие), если колонка есть
    if (!affected && providerIds.length) {
      const cols = ["provider_id", "author_provider_id", "created_by", "owner_id"];
      for (const col of cols) {
        if (affected) break;
        affected += await tryDelete(
          `DELETE FROM requests
            WHERE id::text = $1
              AND ${col} = ANY($2::int[])`,
          [id, providerIds]
        );
      }
    }

    if (!affected) return res.status(404).json({ error: "not_found_or_forbidden" });
    return res.json({ success: true, deleted: id });
  } catch (e) {
    console.error("deleteRequest error:", e);
    return res.status(500).json({ error: "delete_failed" });
  }
};


/** GET /api/requests/provider/stats */
exports.getProviderStats = async (req, res) => {
  try {
    if (!req.user?.id) return res.status(401).json({ error: "unauthorized" });
    const providerIds = collectProviderIdsFromUser(req.user);

    await cleanupExpiredForProviders(providerIds).catch((e) =>
      console.error("cleanup before stats error:", e)
    );

    const q = await db.query(
      `SELECT COALESCE(r.status, 'new') AS status, COUNT(*)::int AS cnt
         FROM requests r
         JOIN services s ON s.id = r.service_id
        WHERE s.provider_id = ANY($1::int[])
        GROUP BY COALESCE(r.status, 'new')`,
      [providerIds]
    );

    const obj = Object.create(null);
    for (const row of q.rows) obj[row.status] = row.cnt;
    res.json({
      new: obj.new || 0,
      processed: obj.processed || 0,
      accepted: obj.accepted || 0,
      rejected: obj.rejected || 0,
    });
  } catch (err) {
    console.error("provider stats error:", err);
    res.status(500).json({ error: "stats_load_failed" });
  }
};


/** GET /api/requests/provider/:id (детали заявки; помечает как processed) */
exports.getProviderRequestById = async (req, res) => {
  try {
    if (!req.user?.id) return res.status(401).json({ error: "unauthorized" });
    const providerIds = collectProviderIdsFromUser(req.user);

    const id = String(req.params?.id || "").trim();
    if (!id) return res.status(400).json({ error: "id_required" });

    const changed = await markProcessedIfNew(id, providerIds).catch((e) => {
      console.error("markProcessedIfNew err:", e);
      return 0;
    });

    // если изменили статус на processed — уведомим заявителя
    if (changed > 0) {
      tg.notifyReqStatusChanged({ request_id: id, status: "processed" }).catch(e => {
  console.error("tg.notifyReqStatusChanged failed:", e?.response?.data || e?.message || e);
});

    }

    const q = await db.query(
      `
      SELECT
        r.id,
        r.created_at,
        COALESCE(r.status, 'new') AS status,
        r.note,
        json_build_object('id', s.id, 'title', COALESCE(s.title, '—')) AS service,
        json_build_object(
          'id', c.id,
          'name', COALESCE(c.name, '—'),
          'phone', c.phone,
          'telegram', c.telegram,
          'type', COALESCE(p2.type, 'client'),
          'provider_id', p2.id
        ) AS client
      FROM requests r
      JOIN services s ON s.id = r.service_id
      JOIN clients  c ON c.id = r.client_id
      LEFT JOIN providers p2 ON ((NULLIF(c.email,'') IS NOT NULL AND lower(p2.email)=lower(c.email))
                             OR (NULLIF(c.phone,'') IS NOT NULL AND p2.phone=c.phone))
     WHERE r.id::text = $1 AND s.provider_id = ANY ($2::int[])
      `,
      [id, providerIds]
    );

    if (!q.rowCount) return res.status(404).json({ error: "not_found_or_forbidden" });

    res.json({ ...q.rows[0], processed: changed > 0 });
  } catch (err) {
    console.error("provider request by id error:", err);
    res.status(500).json({ error: "request_load_failed" });
  }
};


/** PATCH /api/requests/provider/:id (обновить статус: processed/accepted/rejected) */
exports.updateStatusByProvider = async (req, res) => {
  try {
    if (!req.user?.id) return res.status(401).json({ error: "unauthorized" });
    const providerIds = collectProviderIdsFromUser(req.user);

    const id = String(req.params?.id || "").trim();
    if (!id) return res.status(400).json({ error: "id_required" });

    const allowed = new Set(["processed", "accepted", "rejected"]);
    const status = String(req.body?.status || "").trim();
    if (!allowed.has(status)) return res.status(400).json({ error: "bad_status" });

    const q = await db.query(
      `
      UPDATE requests r
         SET status = $1
       WHERE r.id::text = $2
         AND EXISTS (SELECT 1 FROM services s WHERE s.id = r.service_id AND s.provider_id = ANY($3::int[]))
       RETURNING id
      `,
      [status, id, providerIds]
    );

    if (!q.rowCount) return res.status(404).json({ error: "not_found_or_forbidden" });
    const reqId = String(id);
    await updateProviderLeadCrmStatus({ source: "web_request", requestTable: "requests", requestId: reqId }, status);
      tg.notifyReqStatusChanged({ request_id: reqId, status }).catch(e => {
        console.error("tg.notifyReqStatusChanged failed:", e?.response?.data || e?.message || e);
      });
      res.json({ success: true });
  } catch (e) {
    console.error("updateStatusByProvider error:", e);
    res.status(500).json({ error: "status_update_failed" });
  }
};

/** DELETE /api/requests/provider/:id (удалить заявку провайдером) */
/** DELETE /api/requests/provider/:id (удалить заявку провайдером) */
exports.deleteByProvider = async (req, res) => {
  try {
    if (!req.user?.id) return res.status(401).json({ error: "unauthorized" });
    const providerIds = collectProviderIdsFromUser(req.user);

    const id = String(req.params?.id || "").trim();
    if (!id) return res.status(400).json({ error: "id_required" });

    // убедимся, что заявка принадлежит провайдеру
    const own = await db.query(
      `
      SELECT 1
        FROM requests r
        JOIN services s ON s.id = r.service_id
       WHERE r.id::text = $1 AND s.provider_id = ANY($2::int[])
       LIMIT 1
      `,
      [id, providerIds]
    );

    if (!own.rowCount) {
      return res.status(403).json({ error: "forbidden" });
    }

    // уведомить заявителя ДО удаления
    tg.notifyReqDeletedByProvider({ request_id: id }).catch(e => {
  console.error("tg.notifyReqDeletedByProvider failed:", e?.response?.data || e?.message || e);
});


    await db.query(`DELETE FROM requests WHERE id::text = $1`, [id]);
    res.json({ success: true, deleted: id });
  } catch (e) {
    console.error("deleteRequest error:", e);
    res.status(500).json({ error: "delete_failed" });
  }
};

/** Read-only receipt and attempt history, visible only to the request parties. */
exports.getTelegramDelivery = async (req,res,next) => {
 try {
  const id=Number(req.params.id),user=req.user||{};
  if(!Number.isSafeInteger(id)||id<=0)return res.status(400).json({error:'invalid_request_id'});
  const found=await db.query('SELECT r.id,r.client_id,s.provider_id,c.email,c.phone FROM requests r JOIN services s ON s.id=r.service_id LEFT JOIN clients c ON c.id=r.client_id WHERE r.id=$1',[id]);
  const row=found.rows[0];if(!row)return res.status(404).json({error:'request_not_found'});
  let allowed=user.is_admin===true || user.role==='client'&&Number(row.client_id)===Number(user.id) || user.role==='provider'&&Number(row.provider_id)===Number(user.id);
  if(!allowed&&user.role==='provider'){
   const sender=await db.query("SELECT id FROM providers WHERE id=$1 AND ((NULLIF($2::text,'') IS NOT NULL AND lower(email)=lower($2)) OR (NULLIF($3::text,'') IS NOT NULL AND phone=$3))",[user.id,row.email,row.phone]);allowed=sender.rowCount>0;
  }
  if(!allowed)return res.status(403).json({error:'forbidden'});
  const receipt=(await db.query('SELECT * FROM request_telegram_deliveries WHERE request_id=$1',[id])).rows[0];
  const view=require('../utils/requestTelegramDelivery').publicDelivery(receipt);
  const attempts=receipt?(await db.query('SELECT id,bot_key,bot_id,stage,status,telegram_message_id,error_code,error_description,started_at,finished_at FROM request_telegram_delivery_attempts WHERE delivery_id=$1 ORDER BY id',[receipt.id])).rows:[];
  res.set('Cache-Control','private, no-store').json({...view,request_id:id,attempts});
 }catch(error){next(error);}
};
