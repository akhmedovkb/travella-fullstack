const {validateSearchInput,searchConstraints}=require('../utils/marketplaceSearchFilters');
const {ensureSales,matchingDeparture,applyTrip,agentAccess}=require('../utils/tourInventory');
// backend/controllers/marketplaceController.js
const db = require("../db");
const pg = db?.query ? db : db?.pool;
const jwt = require("jsonwebtoken");
const JWT_SECRET = process.env.JWT_SECRET || "changeme_in_env";
const { getContactUnlockSettings } = require("../utils/contactUnlockSettings");
const { isServiceActual } = require("../telegram/helpers/serviceActual");
const { GUIDE_SERVICE_CATEGORIES, TRANSPORT_SERVICE_CATEGORIES, getAllowedProviderServiceCategories } = require("../utils/providerServiceCatalog");
if (!pg || typeof pg.query !== "function") {
  throw new Error("DB driver not available: expected node-postgres Pool with .query()");
}

// ====== TRACE HELPERS ======
const { performance } = require("perf_hooks");

function mkTracer(req, tag = "MP") {
  // включать: env MP_DEBUG=1 | query ?debug=1 | header x-mp-debug:1
  const enable =
    String(process.env.MP_DEBUG || "").toLowerCase() === "1" ||
    String(req?.query?.debug || "").toLowerCase() === "1" ||
    String(req?.headers?.["x-mp-debug"] || "").toLowerCase() === "1";

  const t0 = performance.now();
  const rid = Math.random().toString(36).slice(2, 8);

  const stamp = (label = "") =>
    `[${tag}#${rid}${label ? " " + label : ""}] +${(performance.now() - t0).toFixed(1)}ms`;

  const sanitizeParam = (v) => {
    if (v == null) return v;
    if (typeof v === "string") {
      const s = v.length > 200 ? v.slice(0, 200) + "…(trunc)" : v;
      return s.replace(/\s+/g, " ");
    }
    if (Array.isArray(v)) return v.map(sanitizeParam);
    if (typeof v === "object") {
      try { return JSON.parse(JSON.stringify(v)); } catch { return "[Object]"; }
    }
    return v;
  };

  const log = (...args) => { if (enable) console.log(stamp(), ...args); };
  const logSQL = (title, sql, params) => {
    if (!enable) return;
    const oneLine = String(sql || "").replace(/\s+/g, " ").trim();
    console.log(stamp(title), oneLine.length > 1000 ? oneLine.slice(0, 1000) + "…(trunc)" : oneLine);
    if (params) console.log(stamp(title + " params"), sanitizeParam(params));
  };

  const wrapQuery = async (sql, params, title = "SQL") => {
    logSQL(title, sql, params);
    const t1 = performance.now();
    try {
      const res = await pg.query(sql, params);
      log(`${title} ok`, `rows=${res?.rowCount ?? res?.rows?.length ?? 0}`, `dt=${(performance.now()-t1).toFixed(1)}ms`);
      return res;
    } catch (e) {
      console.error(stamp(title + " ERR"), e?.message || e);
      throw e;
    }
  };

  const done = (label = "done") => log(label);

  // ВАЖНО: эти заголовки будут видны в Network → Response Headers
  const attach = (res) => {
    if (!res?.set) return;
    res.set("x-mp-rid", rid);
    if (enable) res.set("x-mp-debug", "1");
  };

  return { enable, log, logSQL, wrapQuery, done, rid, attach };
}
// ====== /TRACE HELPERS ======

/* ===================== CONTACT SECURITY ===================== */

function getOptionalUserFromReq(req) {
  try {
    const auth = String(req.headers?.authorization || "");
    if (!auth.startsWith("Bearer ")) return null;

    const token = auth.slice(7).trim();
    if (!token) return null;

    return jwt.verify(token, JWT_SECRET);
  } catch {
    return null;
  }
}

async function canViewerSeeProviderContacts({ viewer, providerId, serviceId }) {
  if (!viewer) return false;

  const role = String(viewer.role || "").toLowerCase();
  const viewerId = Number(viewer.id);
  const pid = Number(providerId);
  const sid = Number(serviceId);

  if (!Number.isFinite(pid) || pid <= 0) return false;

  if (role === "admin") return true;

  if (role === "provider") {
    return Number.isFinite(viewerId) && viewerId === pid;
  }

  if (role === "client") {
    if (!Number.isFinite(viewerId) || viewerId <= 0) return false;

    const unlockSettings = await getContactUnlockSettings(pg);

    // Бесплатный режим: все клиенты видят контакты
    if (!unlockSettings.is_paid) {
      return true;
    }

    // Платный режим: если открыт конкретный service
    if (Number.isFinite(sid) && sid > 0) {
      const q = await pg.query(
        `
        SELECT 1
        FROM client_service_contact_unlocks u
        JOIN services s ON s.id = u.service_id
        WHERE u.client_id = $1
          AND u.service_id = $2
          AND s.provider_id = $3
        LIMIT 1
        `,
        [viewerId, sid, pid]
      );

      if (q.rowCount > 0) return true;
    }

    return false;
  }

  return false;
}

const PUBLIC_PROVIDER_LABEL = (process.env.PUBLIC_PROVIDER_LABEL || "Проверенный поставщик платформы Travella.uz").trim();

function redactProviderIdentity(provider) {
  if (!provider || typeof provider !== "object") return provider;

  return {
    ...provider,
    name: PUBLIC_PROVIDER_LABEL,
    title: PUBLIC_PROVIDER_LABEL,
    display_name: PUBLIC_PROVIDER_LABEL,
    company_name: PUBLIC_PROVIDER_LABEL,
    brand: PUBLIC_PROVIDER_LABEL,
    phone: null,
    telegram: null,
    telegram_username: null,
    telegram_chat_id: null,
    whatsapp: null,
    social: null,
    contact_phone: null,
  };
}

function redactProviderContacts(provider) {
  return redactProviderIdentity(provider);
}

async function redactMarketplaceRow(row, viewer) {
  const providerId = row?.provider_id || row?.provider?.id;
  const serviceId = row?.id;

  const canSee = await canViewerSeeProviderContacts({
    viewer,
    providerId,
    serviceId,
  });

  if (canSee) {
    return {
      ...row,
      contacts_unlocked: true,
    };
  }

  const safe = {
    ...row,
    contacts_unlocked: false,
    provider_name: PUBLIC_PROVIDER_LABEL,
    supplier_name: PUBLIC_PROVIDER_LABEL,
    vendor_name: PUBLIC_PROVIDER_LABEL,
    agency_name: PUBLIC_PROVIDER_LABEL,
    company_name: PUBLIC_PROVIDER_LABEL,
    provider_phone: null,
    provider_telegram: null,
    supplier_phone: null,
    supplier_telegram: null,
    provider_social: null,
    supplier_social: null,
  };

  if (safe.details && typeof safe.details === "object") {
    const { additionalContact, ...details } = safe.details;
    safe.details = { ...details, ...(additionalContact ? { hasAdditionalContact: true } : {}) };
  }

  if (safe.provider) safe.provider = redactProviderIdentity(safe.provider);
  if (safe.supplier) safe.supplier = redactProviderIdentity(safe.supplier);
  if (safe.vendor) safe.vendor = redactProviderIdentity(safe.vendor);
  if (safe.agency) safe.agency = redactProviderIdentity(safe.agency);

  return safe;
}

/* ===================== /CONTACT SECURITY ===================== */

/* -------------------- константы/хелперы -------------------- */
const PRICE_SQL = `COALESCE(
  NULLIF(s.details->>'grossPrice','')::numeric,
  NULLIF(s.details->>'gross_price','')::numeric,
  NULLIF(s.details->>'priceGross','')::numeric,
  NULLIF(s.details->>'price_gross','')::numeric,
  NULLIF(s.details->>'bruttoPrice','')::numeric,
  NULLIF(s.details->>'brutto_price','')::numeric,
  NULLIF(s.details->>'clientPrice','')::numeric,
  NULLIF(s.details->>'client_price','')::numeric,
  NULLIF(s.details->>'publicPrice','')::numeric,
  NULLIF(s.details->>'public_price','')::numeric,
  NULLIF(s.details->>'price','')::numeric,
  s.price
)`;

const CATEGORY_ALIAS = {
  guide: GUIDE_SERVICE_CATEGORIES,
  transport: [...new Set([...TRANSPORT_SERVICE_CATEGORIES, ...getAllowedProviderServiceCategories('transport'), ...require('../config/supplierRules.json').transportOptions])],
  hotel: require('../config/marketplaceCategories.json').hotel,
  media: getAllowedProviderServiceCategories('media'),
  activity: getAllowedProviderServiceCategories('activity'),
  restaurant: getAllowedProviderServiceCategories('restaurant'),
  refused_tour: ["refused_tour"],
  author_tour: ["author_tour"],
  refused_hotel: ["refused_hotel"],
  refused_flight: ["refused_flight"],
  refused_event_ticket: ["refused_event_ticket"],
  visa_support: ["visa_support"],
};
const expandCategory = (cat) =>
  cat ? (Object.hasOwn(CATEGORY_ALIAS,String(cat).trim()) ? CATEGORY_ALIAS[String(cat).trim()] : [String(cat).trim()]) : null;

function splitTokens(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

// Словари стали шире, чтобы ловить естественные формулировки
const TYPE_SYNONYMS = {
  guide: ["guide","gid","гид","экскурсовод","экскурсия","ekskursiya"],
  transport: ["transport","transfer","транспорт","трансфер","driver","car","авто","машина","водитель"],
};
const LANG_SYNONYMS = {
  en: ["en","eng","англ","английский","english","ingliz","inglizcha"],
  ru: ["ru","rus","рус","русский","russian","ruscha"],
  uz: ["uz","uzb","узб","o'z","oʻz","oz","uzbek","o'zbek","o'zbekcha","uzbekcha","oʻzbekcha"],
  es: ["es","spa","испан","испанский","spanish","espanol","español"],
  tr: ["tr","тур","турецкий","turk","turkish","turkcha"],
};

const ALL_LANG_TOKENS = [...new Set(Object.values(LANG_SYNONYMS).flat())];

// ---- нормализация/транслит и паттерны LIKE ----
const _norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
function _cyr2lat(s) {
  return _norm(s)
    .replace(/shch/g, "shch").replace(/щ/g, "shch")
    .replace(/ш/g, "sh").replace(/ч/g, "ch").replace(/ж/g, "zh")
    .replace(/ю/g, "yu").replace(/я/g, "ya").replace(/й/g, "y").replace(/ё/g, "e")
    .replace(/ъ|’|ʻ|`/g, "").replace(/ь/g, "")
    .replace(/х/g, "kh").replace(/ц/g, "ts")
    .replace(/қ/g, "q").replace(/ғ/g, "g'").replace(/ў/g, "o'").replace(/ҳ/g, "h")
    .replace(/а/g, "a").replace(/б/g, "b").replace(/в/g, "v").replace(/г/g, "g")
    .replace(/д/g, "d").replace(/е/g, "e").replace(/з/g, "z").replace(/и/g, "i")
    .replace(/к/g, "k").replace(/л/g, "l").replace(/м/g, "m").replace(/н/g, "n")
    .replace(/о/g, "o").replace(/п/g, "p").replace(/р/g, "r").replace(/с/g, "s")
    .replace(/т/g, "t").replace(/у/g, "u").replace(/ф/g, "f").replace(/ы/g, "y");
}
function _lat2cyr(s) {
  let x = _norm(s)
    .replace(/shch/g, "щ").replace(/sch/g, "щ")
    .replace(/sh/g, "ш").replace(/ch/g, "ч").replace(/zh/g, "ж")
    .replace(/ya/g, "я").replace(/yu/g, "ю").replace(/yo/g, "ё")
    .replace(/kh/g, "х").replace(/ts/g, "ц");
  x = x.replace(/g'|gʼ|g‘/g, "ғ").replace(/o'|oʼ|o‘/g, "ў");
  x = x.replace(/q/g, "қ").replace(/x/g, "х").replace(/h/g, "ҳ");
  x = x
    .replace(/a/g, "а").replace(/b/g, "б").replace(/v/g, "в").replace(/g/g, "г")
    .replace(/d/g, "д").replace(/e/g, "е").replace(/z/g, "з").replace(/i/g, "и")
    .replace(/j/g, "й").replace(/k/g, "к").replace(/l/g, "л").replace(/m/g, "м")
    .replace(/n/g, "н").replace(/o/g, "о").replace(/p/g, "п").replace(/r/g, "р")
    .replace(/s/g, "с").replace(/t/g, "т").replace(/u/g, "у").replace(/f/g, "ф")
    .replace(/y/g, "ы").replace(/c/g, "к").replace(/w/g, "в");
  return x;
}
function makeLikePatterns(input) {
  const s = _norm(input);
  if (!s) return [];
  const parts = s.split(/[,\s]+/).filter(Boolean);
  const set = new Set();
  for (const t of parts) {
    const a = _norm(t);
    const b = _cyr2lat(a);
    const c = _lat2cyr(a);
    [a, b, c].forEach((v) => v && v.length >= 2 && set.add(`%${v}%`));
    if (a.includes("samarkand")) set.add("%samarqand%");
    if (a.includes("samarqand")) set.add("%samarkand%");
  }
  return Array.from(set);
}

function parseQueryForProvider(q) {
  const tokens = splitTokens(q);
  if (!tokens.length) return { type_q: null, loc_patterns: [], lang_syn: [] };

  // 1) язык(и)
  const lang_syn = [];
  for (const t of tokens) {
    for (const arr of Object.values(LANG_SYNONYMS)) if (arr.includes(t)) lang_syn.push(...arr);
  }

  // 2) тип
  let type_q = null;
  for (const [typ, arr] of Object.entries(TYPE_SYNONYMS)) {
    if (tokens.some((t) => arr.includes(t))) { type_q = typ; break; }
  }

  // 3) локация: всё, что не язык/тип — собираем в строку и делаем паттерны
  const blacklist = new Set([...ALL_LANG_TOKENS, ...Object.values(TYPE_SYNONYMS).flat()]);
  const locWords = tokens.filter((t) => !blacklist.has(t));
  const loc_patterns = makeLikePatterns(locWords.join(" "));

  return { type_q, loc_patterns, lang_syn: [...new Set(lang_syn)] };
}

/* -------------------- GET ONE SERVICE BY ID -------------------- */
module.exports.getById = async (req, res, next) => {
  try {
    const tr = mkTracer(req, "MP:getById");
    tr.attach(res);

    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({ ok: false, error: "invalid_service_id" });
    }

    const sql = `
      SELECT
        s.id, s.provider_id, s.title, s.description, s.category, s.price, to_jsonb(s)->>'currency' AS currency, s.images, s.availability,
        s.created_at, s.status, s.moderation_status, s.details, s.expiration_at,
        EXISTS (
          SELECT 1
          FROM provider_support_donations psd
          WHERE psd.provider_id = s.provider_id
            AND psd.status = 'paid'
            AND (psd.service_id IS NULL OR psd.service_id = s.id)
          LIMIT 1
        ) AS provider_supports_project,
        row_to_json(pv) AS provider
      FROM services s
      LEFT JOIN providers pv ON pv.id = s.provider_id
      WHERE s.id = $1
        AND s.deleted_at IS NULL
        AND (s.status IS NULL OR lower(s.status) IN ('published','active','approved'))
        AND COALESCE(lower(s.moderation_status), 'approved') IN ('approved','published','active')
        AND (s.expiration_at IS NULL OR s.expiration_at > NOW())
        AND COALESCE(NULLIF(lower(s.details->>'isActive'), ''), 'true') <> 'false'
      LIMIT 1
    `;

    const { rows } = await tr.wrapQuery(sql, [id], "serviceById");
    const row = rows[0];

    if (!row) {
      return res.status(404).json({ ok: false, error: "service_not_found" });
    }

    if (!isServiceActual(row.details, row)) {
      return res.status(404).json({ ok: false, error: "service_not_actual" });
    }

    const viewer = getOptionalUserFromReq(req);
    const safeRow = await redactMarketplaceRow(row, viewer);

    return res.set("Cache-Control", "private, no-store").json({ ok: true, item: safeRow });
  } catch (err) {
    console.error("[MP:getById ERR]", err?.message || err);
    next(err);
  }
};

/* -------------------- SEARCH -------------------- */
module.exports.search = async (req, res, next) => {
  try {
    const tr = mkTracer(req, "MP:search");
    tr.attach(res); // заголовки для Network

    const src = { ...(req.query || {}), ...(req.body || {}) };
    const invalid=validateSearchInput(src);if(invalid)return res.status(400).json({error:invalid});
    tr.log("incoming src", { q: src.q, category: src.category, sort: src.sort, only_active: src.only_active, limit: src.limit, offset: src.offset });

    const q           = typeof src.q === "string" ? src.q.trim() : "";
    const category    = src.category ?? null;
    const only_active = String(src.only_active ?? "true").toLowerCase() !== "false";
    const sort        = src.sort ?? "newest";
    const limit       = Math.min(200, Math.max(1, parseInt(src.limit  ?? "60", 10)));
    const offset      = Math.max(0, parseInt(src.offset ?? "0", 10));

    const companionOnly = String(src.companion_only || "").toLowerCase() === "true";
    const cats = expandCategory(category);
    tr.log("filters", { q, category, cats, only_active, sort, limit, offset });

    // --- провайдеры
    let providerIds = null;
    let textPatterns = [];

        if (q) {
      const parsed = parseQueryForProvider(q);
      textPatterns = makeLikePatterns(q);
      tr.log("parsed", parsed);

      const nothingToFilter = !parsed.type_q && parsed.loc_patterns.length === 0 && parsed.lang_syn.length === 0;
      if (!nothingToFilter && (parsed.type_q || parsed.lang_syn.length > 0)) {
        // ПРОСТОЙ И НАДЁЖНЫЙ SQL: тип ∧ (локация) ∧ (язык)
        const provSql = `
          WITH params AS (
            SELECT
              $1::text   AS type_q,
              $2::text[] AS loc_patterns,
              $3::text[] AS lang_syn
          )
          SELECT p.id
          FROM providers p
          CROSS JOIN params par
          WHERE 1=1
            AND (par.type_q IS NULL OR p.type::text ILIKE '%' || par.type_q || '%')
            AND (
              COALESCE(array_length(par.loc_patterns,1),0) = 0
              OR p.location::text ILIKE ANY(par.loc_patterns)
            )
            AND (
              COALESCE(array_length(par.lang_syn,1),0) = 0
              OR EXISTS (
                SELECT 1
                FROM regexp_split_to_table(COALESCE(p.languages::text,''), '[,;\\s]+') t(tok)
                WHERE lower(trim(both ' "[]{}' FROM tok)) = ANY (par.lang_syn)
              )
            )
        `;
        const r = await tr.wrapQuery(provSql, [parsed.type_q, parsed.loc_patterns, parsed.lang_syn], "prov");
        providerIds = r.rows.map((x) => x.id);
        tr.log("providerIds", { count: providerIds.length, sample: providerIds.slice(0, 10) });
      } else {
        tr.log("provider filter skipped (nothingToFilter)");
      }
    }

    // --- where для services
    const where = [];
    const params = [];
    let p = 1;

    const published=`((s.status IS NULL OR lower(s.status) IN ('published','active','approved'))
      AND COALESCE(lower(s.moderation_status), 'approved') IN ('approved','published','active'))`;
    where.push(`s.deleted_at IS NULL`);
    if (only_active) {
      where.push(`COALESCE((s.details->>'isActive')::boolean, TRUE) = TRUE`);
    }

    where.push(...require('../utils/serviceOptions').optionsWhere(src,params));
    p = params.length + 1;
    if (companionOnly) {
      where.push("s.category IN ('refused_tour','refused_hotel') AND s.details->'companion'->>'enabled' = 'true'");
    }
    if (cats && cats.length) {
      const ph = cats.map(() => `$${p++}`).join(",");
      params.push(...cats);
      where.push(`s.category IN (${ph})`);
    }

    if (Array.isArray(providerIds) && providerIds.length > 0) {
      params.push(providerIds);
      where.push(`s.provider_id = ANY($${p++})`);
    }

    const withTours=!cats||cats.includes('author_tour');
    // Фоллбек по тексту, если провайдеров не нашли/фильтр пуст
    if (q && (!providerIds || providerIds.length === 0) && textPatterns.length > 0) {
      // Every meaningful word must match; transliterations are alternatives within one word.
      const words=q.split(/[,\s]+/).filter(word=>word.length>=2 && !["на","в","из","и","по","the","to","in","and"].includes(word.toLowerCase()));
      for (const word of words) {
      params.push(makeLikePatterns(word));
      const ph = `$${p++}::text[]`;
      where.push(`(${withTours?"CASE WHEN trip.mode='interest' THEN (trip.preview - 'images')::text ILIKE ANY("+ph+") ELSE (":""}
        s.title ILIKE ANY(${ph})
        OR s.description ILIKE ANY(${ph})
        OR (s.details - 'additionalContact')::text ILIKE ANY(${ph})
        OR EXISTS (
         SELECT 1 FROM providers pp
         WHERE pp.id = s.provider_id
           AND (
             pp.name ILIKE ANY(${ph})
             OR pp.type::text ILIKE ANY(${ph})
             OR pp.location::text ILIKE ANY(${ph})
           )
       )
      ${withTours?") END":""})`);
      }
      tr.log("fallback text filter enabled", { patterns: textPatterns.length });
    }


    const constraints=searchConstraints(src,params);
    let join='',projection='';
    const viewer=getOptionalUserFromReq(req);
    if(withTours){
      await ensureSales(pg);
      const agency=!!process.env.JWT_SECRET&&await agentAccess(pg,viewer);
      join=matchingDeparture(src,params,agency,process.env.JWT_SECRET ? viewer : null);
      where.push('('+published+' OR trip.id IS NOT NULL)');
      projection='row_to_json(trip) AS matched_departure,';
      const managed="(s.category='author_tour' AND COALESCE(s.details->>'authorProjectId','')<>'')";
      where.push('((NOT '+managed+' AND '+(constraints.join(' AND ')||'TRUE')+') OR ('+managed+' AND trip.id IS NOT NULL))');
    }else where.push(published,...constraints);
    p=params.length+1;
    let orderBy = "s.created_at DESC, s.id DESC";
    if (sort === "oldest") orderBy="s.created_at ASC, s.id ASC";
    if (sort === "price_asc")  orderBy = `${PRICE_SQL} ASC NULLS LAST`;
    if (sort === "price_desc") orderBy = `${PRICE_SQL} DESC NULLS LAST`;

    if(withTours)orderBy=orderBy.replace(PRICE_SQL,'COALESCE(trip.unit_price,'+PRICE_SQL+')');
    params.push(limit, offset);

    const sql = `
      SELECT
        s.id, s.provider_id, s.title, s.description, s.category, s.price, to_jsonb(s)->>'currency' AS currency, s.images, s.availability,
        s.created_at, s.status, s.moderation_status, s.details, s.expiration_at,
        EXISTS (
          SELECT 1
          FROM provider_support_donations psd
          WHERE psd.provider_id = s.provider_id
            AND psd.status = 'paid'
            AND (psd.service_id IS NULL OR psd.service_id = s.id)
          LIMIT 1
        ) AS provider_supports_project,
        ${projection} row_to_json(pv) AS provider
      FROM services s
      LEFT JOIN providers pv ON pv.id = s.provider_id
      ${join}
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY ${orderBy}
      LIMIT $${p++} OFFSET $${p++}
    `;

  tr.log("where", where);
  const { rows } = await tr.wrapQuery(sql, params, "services");
  
  rows.forEach(applyTrip);
  const filteredRows = only_active
    ? rows.filter((row) => row.details?.matchedDeparture || isServiceActual(row.details, row))
    : rows;
  
  tr.log("result", {
    rows_before_actual_filter: rows.length,
    rows_after_actual_filter: filteredRows.length,
  });
  
  const safeRows = await Promise.all(
    filteredRows.map((row) => redactMarketplaceRow(row, viewer))
  );
  
  tr.done();
  
  return res.set("Cache-Control", "private, no-store").json({ items: safeRows, limit, offset, has_more:rows.length===limit, next_offset:offset+limit });
  } catch (err) {
    console.error("[MP:search ERR]", err?.message || err);
    next(err);
  }
};

/* -------------------- SUGGEST -------------------- */
module.exports.suggest = async (req, res, next) => {
  try {
    const tr = mkTracer(req, "MP:suggest");
    tr.attach(res); // заголовки для Network

    const q = String(req.query.q || "").trim().toLowerCase();
    const limit = Math.min(20, Math.max(1, parseInt(req.query.limit || "8", 10)));
    tr.log("incoming", { q, limit });

    if (q.length < 2) { tr.log("short q — skip"); return res.json({ items: [] }); }

    const like = `%${q}%`;
    const sql = `
      WITH
      typ AS (
        SELECT NULLIF(trim(p.type::text),'') AS label, 100 AS w
        FROM providers p
        WHERE COALESCE(p.type::text,'') ILIKE $1
      ),
      loc AS (
        SELECT NULLIF(trim(p.location::text),'') AS label, 90 AS w
        FROM providers p
        WHERE COALESCE(p.location::text,'') ILIKE $1
      ),
      lang_tokens AS (
        SELECT NULLIF(trim(both ' "[]{}' FROM t),'') AS label, 80 AS w
        FROM providers p, regexp_split_to_table(p.languages::text, '[,;\\s]+') AS t
        WHERE t ILIKE $1
      )
      SELECT label
      FROM (
        SELECT * FROM typ
        UNION ALL
        SELECT * FROM loc
        UNION ALL
        SELECT * FROM lang_tokens
      ) x
      WHERE label <> ''
      GROUP BY label
      ORDER BY MAX(w) DESC, label ASC
      LIMIT $2
    `;
    const { rows } = await tr.wrapQuery(sql, [like, limit], "suggest");
    tr.log("result", rows.length);
    tr.done();
    res.json({ items: rows.map(r => r.label) });
  } catch (err) {
    console.error("[MP:suggest ERR]", err?.message || err);
    next(err);
  }
};
