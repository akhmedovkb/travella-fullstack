const { published, versionSql, saveServiceRevision } = require('../utils/serviceRevisions');
const { applyServiceExpiry } = require('../utils/applyServiceExpiry');
const {validateAuthorServiceProfile}=require('../utils/authorTourSupplierMatching');
// backend/controllers/providerController.js

const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const pool = require("../db");
const { marketplaceAllowed, categoryDenied } = require('../utils/marketplaceAccess');
const { resolveCitySlugs } = require("../utils/cities");
const { notifyModerationNew } = require("../utils/telegram");
const { upsertFleet } = require("../utils/vehicleCatalog");
const {
  findProviderIdentityMatches,
  lockProviderIdentity,
  normalizeProviderEmail,
  normalizeProviderPhone,
} = require("../utils/providerIdentity");

const {
  extractPrices,
  isPriceDrop,
  broadcastPriceDropCard,
} = require("../utils/refusedPriceDropBroadcast");

const { getContactUnlockSettings } = require("../utils/contactUnlockSettings");
const { logProviderServiceAction } = require("../utils/serviceAuditLog");
const { applyServiceLifecycleAction } = require("../utils/serviceLifecycle");
const { logProviderFunnelEvent } = require("../utils/providerFunnel");
const { normalizeRefusedFlightDetails } = require("../utils/flightDetailsNormalizer");
const {
  GUIDE_SERVICE_CATEGORIES,
  TRANSPORT_SERVICE_CATEGORIES,
  TRANSPORT_SERVICE_CATEGORY_SET,
  isProviderServiceCategoryAllowed,
} = require("../utils/providerServiceCatalog");

require("../utils/refusedPriceDropBroadcast");

if (!process.env.JWT_SECRET) {
  throw new Error("JWT_SECRET environment variable is required");
}

const JWT_SECRET = process.env.JWT_SECRET;

// ---------- Helpers ----------

// ISO-639-1: приводим любые названия/коды к массиву кодов ["ru","en","uz"]
const ISO6391 = require("iso-639-1");
function normalizeLanguagesISO(input, fallback = []) {
  let raw;
  if (input == null) {
    raw = Array.isArray(fallback)
      ? fallback
      : typeof fallback === "object" && fallback
      ? Object.keys(fallback)
      : [];
  } else if (Array.isArray(input)) {
    raw = input;
  } else if (typeof input === "object") {
    raw = Object.keys(input); // {"ru":"native"} -> ["ru"]
  } else if (typeof input === "string") {
    raw = input
      .split(/[,\|;\n•]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  } else {
    raw = [];
  }

  const codes = raw
    .map((x) => String(x || "").trim())
    .map((x) => {
      if (x.length === 2 && ISO6391.validate(x)) return x.toLowerCase();
      const code = ISO6391.getCode(x); // English/Русский/... -> en/ru
      return code || null;
    })
    .filter(Boolean);

  return Array.from(new Set(codes));
}

// --- Dates helpers (robust parse for ISO/YYYY-MM-DD) -------------------------
function parseDateSafe(v) {
  if (!v) return null;
  try {
    const d = new Date(String(v));
    return Number.isFinite(d.getTime()) ? d : null;
  } catch {
    return null;
  }
}
function pickFirst(obj, keys = []) {
  for (const k of keys) {
    if (!k) continue;
    const val = k.includes(".")
      ? k
          .split(".")
          .reduce((o, kk) => (o && o[kk] != null ? o[kk] : undefined), obj)
      : obj?.[k];
    if (val != null && String(val).trim() !== "") return val;
  }
  return null;
}

function toPlainObject(value) {
  if (!value) return {};
  if (typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed
        : {};
    } catch {
      return {};
    }
  }
  return {};
}

function firstNonEmptyValue(...values) {
  for (const v of values) {
    if (v == null) continue;
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
    if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString();
  }
  return "";
}

function normalizeRefusedStartDate(details = {}, category = "") {
  const d = { ...toPlainObject(details) };
  const cat = String(category || d.category || "").trim().toLowerCase();

  if (cat === "refused_flight") {
    Object.assign(d, normalizeRefusedFlightDetails(d));
    const flightType = String(d.flightType || d.flight_type || (d.oneWay === false ? "round_trip" : "one_way")).trim();
    d.flightType = flightType === "round_trip" ? "round_trip" : "one_way";
    d.oneWay = d.flightType !== "round_trip";
    if (d.flightType !== "round_trip") {
      d.returnFlightDate = "";
      d.returnDate = "";
      d.endFlightDate = "";
      d.endDate = "";
    }
    delete d.flight_type;
    const already = firstNonEmptyValue(d.startDate, d.start_date);
    d.startDate = already || firstNonEmptyValue(
      d.departureFlightDate,
      d.departureDate,
      d.departure_date,
      d.flightDate,
      d.flight_date,
      d.returnFlightDate,
      d.dateFrom,
      d.date_from,
      d.date
    );
  } else {
    const already = firstNonEmptyValue(d.startDate, d.start_date);
    if (already) {
      d.startDate = already;
      delete d.start_date;
      return d;
    }
  }

  if (cat === "refused_hotel") {
    d.startDate = firstNonEmptyValue(
      d.checkinDate,
      d.checkInDate,
      d.check_in,
      d.check_in_date,
      d.dateFrom,
      d.date_from,
      d.date
    );
  } else if (cat === "refused_ticket" || cat === "refused_event_ticket") {
    d.startDate = firstNonEmptyValue(
      d.eventDate,
      d.event_date,
      d.date,
      d.dateFrom,
      d.date_from
    );
  } else if (cat === "refused_tour") {
    d.startDate = firstNonEmptyValue(
      d.startDate,
      d.start_date,
      d.startFlightDate,
      d.departureFlightDate,
      d.departureDate,
      d.departure_date,
      d.dateFrom,
      d.date_from,
      d.date
    );
  }

  delete d.start_date;
  return d;
}

function normalizeIncludedOptions(details = {}) {
  const d = { ...toPlainObject(details) };
  const boolishTrue = (v) => v === true || String(v ?? "").trim().toLowerCase() === "true" || String(v ?? "").trim() === "1" || /^(да|yes|included|включено)$/i.test(String(v ?? "").trim());
  const boolishFalse = (v) => v === false || String(v ?? "").trim().toLowerCase() === "false" || String(v ?? "").trim() === "0" || /^(нет|no|none|absent|без|не включено)$/i.test(String(v ?? "").trim());

  d.insuranceIncluded = boolishTrue(d.insuranceIncluded) || boolishTrue(d.insurance_included);
  d.earlyCheckIn = boolishTrue(d.earlyCheckIn) || boolishTrue(d.early_check_in);
  d.arrivalFastTrack = boolishTrue(d.arrivalFastTrack) || boolishTrue(d.arrival_fast_track) || boolishTrue(d.fastTrackIncluded);
  d.visaIncluded = boolishTrue(d.visaIncluded) || boolishTrue(d.visa_included);

  const transferRaw = d.transfer ?? d.transferType ?? d.transferIncluded ?? d.hasTransfer;
  if (boolishFalse(transferRaw)) {
    d.transferIncluded = false;
    d.transfer = d.transfer || "none";
  } else if (boolishTrue(transferRaw) || (typeof transferRaw === "string" && transferRaw.trim())) {
    d.transferIncluded = true;
    if (!d.transfer || boolishTrue(d.transfer)) d.transfer = "included";
  }

  delete d.insurance_included;
  delete d.early_check_in;
  delete d.arrival_fast_track;
  delete d.visa_included;

  return d;
}

function splitAuthorLines(value) {
  if (Array.isArray(value)) {
    return value
      .flatMap((item) => splitAuthorLines(item))
      .map((item) => String(item || "").trim())
      .filter(Boolean);
  }

  if (value === undefined || value === null || String(value).trim() === "") return [];

  return String(value)
    .replace(/\r\n/g, "\n")
    .split(/\n|;|•/g)
    .map((item) => item.replace(/^[-–—•\s]+/, "").trim())
    .filter(Boolean);
}

function parseAuthorProgramDays(value) {
  const text = String(value || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n")
    .trim();

  if (!text) return [];

  const lines = text.split("\n");
  const days = [];
  let current = null;

  const flush = () => {
    if (!current) return;
    const cleanText = current.text.join("\n").trim();
    days.push({
      day: current.day || days.length + 1,
      ...(current.title ? { title: current.title } : {}),
      ...(cleanText ? { text: cleanText } : {}),
    });
    current = null;
  };

  for (const line of lines) {
    const m = line.match(/^(?:день|day)\s*(\d+)?\s*[:.\-–—]?\s*(.*)$/i);
    if (m) {
      flush();
      current = {
        day: m[1] ? Number(m[1]) : days.length + 1,
        title: String(m[2] || "").trim(),
        text: [],
      };
      continue;
    }

    if (!current) current = { day: days.length + 1, title: "", text: [] };
    current.text.push(line);
  }

  flush();

  return days.length ? days : [{ day: 1, text }];
}


const AUTHOR_TOUR_INCLUDED_OPTIONS = [
  "Отель", "Апартаменты", "Гостевой дом", "Кемпинг", "Глэмпинг", "Вилла", "Хостел", "Палаточный лагерь", "Ночь в юрте", "Горный домик / lodge",
  "Завтраки (BB)", "Полупансион (HB)", "Полный пансион (FB)", "Всё включено (AI)", "Обеды", "Ужины", "Национальный ужин", "Пикник", "Welcome dinner", "Дегустация", "Кофе-брейк", "Вода / снеки",
  "Трансфер аэропорт → отель", "Трансфер отель → аэропорт", "Трансфер ЖД вокзал → отель", "Трансфер отель → ЖД вокзал", "Транспорт по маршруту тура", "Транспорт по городу", "Междугородние переезды", "Джип / внедорожник", "Минивэн", "Автобус", "VIP транспорт", "Внутренний перелёт", "ЖД переезд", "Канатная дорога", "Катер / лодка", "Паром", "Лошадь", "Верблюд", "Квадроцикл", "Багги",
  "Экскурсии по программе", "Входные билеты", "Музеи", "Исторические объекты", "Археологические объекты", "Шоу / мероприятия", "Мастер-классы", "Фольклорная программа", "Концерт", "Театр", "Посещение рынка / базара", "Дегустационный тур",
  "Услуги гида", "Локальный гид", "Турлидер", "Сопровождающий", "Переводчик", "Координатор группы", "Фотограф", "Видеограф",
  "Треккинг", "Хайкинг", "Подъём в горы", "Лодочный тур", "Рыбалка", "Сафари", "Снорклинг", "Дайвинг", "Рафтинг", "Катание на лыжах", "Сноуборд", "Конный тур", "Йога", "СПА",
  "Страховка", "Виза", "SIM-карта", "Интернет", "Welcome pack", "Сертификат участника", "Карта маршрута", "Багаж", "Носильщик", "Медицинская поддержка", "Аптечка", "GPS трек",
  "Детская программа", "Детская кровать", "Няня", "Детское меню", "Анимация", "Детский клуб",
  "Halal питание", "Vegetarian", "Vegan", "Prayer room", "Женский гид", "Мужской гид", "Безбарьерная среда", "Pet friendly",
];

function sameAuthorOption(a, b) {
  return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
}

function uniqueAuthorLines(value) {
  const seen = new Set();
  return splitAuthorLines(value).filter((item) => {
    const key = String(item || "").trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function buildAuthorNotIncluded(included) {
  const selected = uniqueAuthorLines(included);
  return AUTHOR_TOUR_INCLUDED_OPTIONS.filter((option) => !selected.some((x) => sameAuthorOption(x, option)));
}

function normalizeAuthorTourDetails(details = {}) {
  const d = { ...toPlainObject(details) };

  const included = uniqueAuthorLines(d.included ?? d.includes ?? d.includedText);
  const notIncluded = buildAuthorNotIncluded(included);

  d.included = included;
  d.includedText = included.join("\n");
  d.notIncluded = notIncluded;
  d.notIncludedText = notIncluded.join("\n");

  const programText = firstNonEmptyValue(d.program, d.programDaysText);
  if (programText) {
    d.program = programText;
    d.programDaysText = programText;
    d.programDays = parseAuthorProgramDays(programText);
  } else if (Array.isArray(d.programDays) && d.programDays.length) {
    const lines = d.programDays
      .map((day, idx) => {
        if (typeof day === "string") return day.trim();
        const num = day?.day || idx + 1;
        const title = String(day?.title || day?.name || "").trim();
        const text = String(day?.text || day?.description || day?.program || "").trim();
        return [`День ${num}`, title, text].filter(Boolean).join(": ");
      })
      .filter(Boolean);
    if (lines.length) {
      d.programDaysText = lines.join("\n");
      d.program = d.program || d.programDaysText;
    }
  }

  return d;
}

// Нормализуем Telegram username к виду "@username"
function normalizeTelegramUsername(input) {
  if (!input) return null;
  let s = String(input).trim();
  if (!s) return null;
  s = s.replace(/\s+/g, "");
  let m = s.match(/^tg:\/\/resolve\?domain=([A-Za-z0-9_]{3,})/i);
  if (m) return "@" + m[1];
  m = s.match(
    /^(?:https?:\/\/)?(?:t\.me|telegram\.me|telegram\.dog)\/@?([A-Za-z0-9_]{3,})$/i
  );
  if (m) return "@" + m[1];
  m = s.match(/^@?([A-Za-z0-9_]{3,})$/);
  if (m) return "@" + m[1];
  return s;
}

const EXT_CATS = new Set([
  "refused_tour",
  "author_tour",
  "refused_hotel",
  "refused_flight",
  "refused_ticket",
  "refused_event_ticket",
  "visa_support",
]);
const isExtendedCategory = (cat) => EXT_CATS.has(String(cat || ""));

// Транспортные категории — только здесь допускаем details.seats
const TRANSPORT_CATS = TRANSPORT_SERVICE_CATEGORY_SET;
const isTransportCategory = (cat) => TRANSPORT_CATS.has(String(cat || ""));

function toArray(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  if (typeof val === "string") {
    try {
      const arr = JSON.parse(val);
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }
  return [];
}
const sanitizeImages = (images) =>
  toArray(images)
    .map((x) => String(x || "").trim())
    .filter(Boolean)
    .slice(0, 20);

// --- DB columns helper: check if a table has given columns -------------------
// Usage:
//   const cols = await tableHasColumns(pool, "providers", ["hotel_id"]);
//      or
//   const cols = await tableHasColumns("providers", ["hotel_id"]);
async function tableHasColumns(arg1, arg2, arg3) {
  let client = pool;
  let table, cols;
  if (Array.isArray(arg3)) {
    client = arg1 || pool;
    table = arg2;
    cols = arg3;
  } else {
    table = arg1;
    cols = arg2;
  }
  const q = await client.query(
    `SELECT column_name
       FROM information_schema.columns
      WHERE table_name = $1
        AND column_name = ANY($2::text[])`,
    [table, cols]
  );
  const set = new Set(q.rows.map((r) => r.column_name));
  return cols.reduce((acc, c) => ((acc[c] = set.has(c)), acc), {});
}

// ---------------- Cars in provider profile (no new table) ----------------
function normalizeCarFleet(input) {
  // ожидаем массив объектов: [{model, seats, images?, is_active?}, ...]
  const arr = Array.isArray(input) ? input : [];
  const out = [];
  for (const it of arr) {
    if (!it || typeof it !== "object") continue;
    const model = String(it.model || "").trim();
    const seatsNum = Number(it.seats);
    const seats = Number.isInteger(seatsNum) && seatsNum > 0 ? seatsNum : null;
    if (!model || !seats) continue;
    const images = sanitizeImages(it.images);
    const is_active = it.is_active === false ? false : true;
    out.push({ model, seats, images, is_active });
    if (out.length >= 10) break; // ограничим до 10 машин на профиль
  }
  return out;
}

// Нормализатор чисел «как с фронта»: "1 200,50" -> 1200.5
function parseMoneySafe(v) {
  if (v === null || v === undefined) return NaN;
  let s = String(v).trim();
  if (!s) return NaN;
  s = s.replace(/\s+/g, "");
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  if (hasComma && hasDot) s = s.replace(/\./g, "");
  s = s.replace(/,/g, ".");
  s = s.replace(/\.(?=.*\.)/g, "");
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? n : NaN;
}

// Главное: единая и безопасная нормализация входа сервиса
function normalizeServicePayload(body = {}) {
  const {
    title,
    description,
    price,
    category,
    images,
    availability,
    details,
    vehicle_model,
  } = body;

  const titleStr = String(title ?? "").trim();
  const descStr = typeof description === "string" ? description : "";
  const catStr = String(category ?? "").trim();

  let priceNum = null;
  if (price !== undefined && price !== null && String(price).trim() !== "") {
    const p = parseMoneySafe(price);
    priceNum = Number.isFinite(p) ? p : null;
  }

  const imagesArr = sanitizeImages(images);
  const availabilityArr = toArray(availability);

  let detailsObj = null;
  if (details) {
    if (typeof details === "string") {
      try {
        detailsObj = JSON.parse(details);
      } catch {
        detailsObj = { value: String(details) };
      }
    } else if (typeof details === "object") {
      detailsObj = { ...details };
    }
  }

  if (detailsObj) {
    detailsObj = normalizeIncludedOptions(detailsObj);
    const additionalContact = typeof detailsObj.additionalContact === "string" ? detailsObj.additionalContact.trim().slice(0, 500) : "";
    if (String(category || "").startsWith("refused_") && additionalContact) {
      detailsObj.additionalContact = additionalContact;
    } else {
      delete detailsObj.additionalContact;
    }
    if (String(catStr).trim().toLowerCase() === "author_tour") {
      detailsObj = normalizeAuthorTourDetails(detailsObj);
    }
  }

  // seats — только у транспорта
  if (detailsObj && Object.prototype.hasOwnProperty.call(detailsObj, "seats")) {
    if (isTransportCategory(catStr)) {
      const n = Number(detailsObj.seats);
      if (Number.isFinite(n) && n > 0) {
        detailsObj.seats = Math.trunc(n);
      } else {
        delete detailsObj.seats;
      }
    } else {
      delete detailsObj.seats;
    }
  }

  // Нормализуем цены в details (если пришли строками)
  if (detailsObj) {
    for (const k of ["netPrice", "grossPrice"]) {
      if (
        detailsObj[k] !== undefined &&
        detailsObj[k] !== null &&
        String(detailsObj[k]).trim() !== ""
      ) {
        const n = parseMoneySafe(detailsObj[k]);
        if (Number.isFinite(n)) detailsObj[k] = n;
      }
    }
    // expiration_ts допускаем в секундах/миллисекундах/ISO
    if (detailsObj.expiration_ts !== undefined) {
      let ts = Number(detailsObj.expiration_ts);
      if (Number.isFinite(ts)) {
        if (ts < 1e12) ts = Math.floor(ts) * 1000; // секунды -> мс
        detailsObj.expiration_ts = Math.floor(ts / 1000); // в БД храним секунды
      } else {
        delete detailsObj.expiration_ts;
      }
    }
  }

  // vehicle_model — только для транспортных категорий (в таблице services тоже поддерживаем)
  const vehicleModelStr = isTransportCategory(catStr)
    ? String(vehicle_model || "").trim() || null
    : null;

  return {
    title: titleStr,
    descriptionStr: descStr,
    priceNum,
    category: catStr,
    imagesArr,
    availabilityArr,
    detailsObj,
    vehicleModelStr,
  };
}

// Нормализация payload для provider_services (каскад в профиле)
function normalizeProviderServicePayload(body = {}, fallbackCategory = null) {
  // если category не прислали, используем текущую (fallbackCategory)
  const category = String(body.category ?? fallbackCategory ?? "").trim();
  const title = String(body.title ?? "").trim() || null;

  // цена
  let price = null;
  if (body.price !== undefined && body.price !== null && String(body.price).trim() !== "") {
    const p = parseMoneySafe(body.price);
    price = Number.isFinite(p) ? p : null;
  }

  // валюта (по UI сейчас только UZS)
  const currency = (String(body.currency || "UZS").trim() || "UZS").toUpperCase();

  // details
  let details = {};
  if (body.details) {
    if (typeof body.details === "string") {
      try {
        details = JSON.parse(body.details) || {};
      } catch {
        details = {};
      }
    } else if (typeof body.details === "object") {
      details = { ...body.details };
    }
  }

  // seats только для транспортных категорий
  if (Object.prototype.hasOwnProperty.call(details, "seats")) {
    if (isTransportCategory(category)) {
      const n = Number(details.seats);
      if (Number.isInteger(n) && n > 0) details.seats = n;
      else delete details.seats;
    } else {
      delete details.seats;
    }
  }

  // При создании UI хранит модель и в details; поддерживаем оба формата.
  const vehicle_model = isTransportCategory(category)
    ? String(body.vehicle_model || details.vehicle_model || "").trim() || null
    : null;

  // is_active
  const is_active = body.is_active === false ? false : true;

  return { category, title, price, currency, details, vehicle_model, is_active };
}

async function getProviderType(providerId, db = pool) {
  const result = await db.query(`SELECT type FROM providers WHERE id = $1 LIMIT 1`, [providerId]);
  return result.rows[0]?.type || null;
}

function sendInvalidProviderServiceCategory(res, providerType, category) {
  return res.status(400).json({
    code: "invalid_provider_service_category",
    message: "Эта услуга недоступна для типа поставщика",
    providerType: String(providerType || ""),
    category: String(category || ""),
  });
}

function providerServiceIdentity(service = {}) {
  const details = service.details && typeof service.details === "object" ? service.details : {};
  const normalize = (value) => String(value || "").trim().toLowerCase();
  return {
    category: normalize(service.category),
    city: normalize(details.city_slug),
    origin: normalize(details.origin_city),
    destination: normalize(details.destination_city),
    vehicle: normalize(details.vehicle_model || service.vehicle_model),
    vehicleType: normalize(details.service_options?.vehicle),
    duration: normalize(details.service_options?.duration),
    pricingMode: normalize(details.pricing_mode || "fixed"),
    customName: String(service.category||"").startsWith("author_") ? normalize(details.service_name||details.author_value_name) : "",
  };
}

async function findProviderServiceDuplicate(providerId, service, excludeId = null) {
  const identity = providerServiceIdentity(service);
  const result = await pool.query(
    `SELECT id
       FROM provider_services
      WHERE provider_id = $1
        AND LOWER(TRIM(category)) = $2
        AND LOWER(TRIM(COALESCE(details->>'city_slug', ''))) = $3
        AND LOWER(TRIM(COALESCE(details->>'origin_city', ''))) = $4
        AND LOWER(TRIM(COALESCE(details->>'destination_city', ''))) = $5
        AND LOWER(TRIM(COALESCE(details->>'vehicle_model', vehicle_model, ''))) = $6
        AND LOWER(TRIM(COALESCE(details->>'pricing_mode', 'fixed'))) = $7
        AND ($8::bigint IS NULL OR id <> $8::bigint)
        AND LOWER(TRIM(CASE WHEN category LIKE 'author_%' THEN COALESCE(details->>'service_name',details->>'author_value_name','') ELSE '' END)) = $9
        AND COALESCE(details #>> '{service_options,vehicle}', '') = $10
        AND COALESCE(details #>> '{service_options,duration}', '') = $11
      LIMIT 1`,
    [
      providerId,
      identity.category,
      identity.city,
      identity.origin,
      identity.destination,
      identity.vehicle,
      identity.pricingMode,
      excludeId,
      identity.customName,
      identity.vehicleType,
      identity.duration,
    ]
  );
  return result.rows[0]?.id || null;
}

function sendDuplicateProviderService(res, duplicateId) {
  return res.status(409).json({
    code: "duplicate_provider_service",
    message: "Такая услуга уже создана. Измените существующий тариф.",
    duplicateId,
  });
}

// ---------- Auth ----------
const registerProvider = async (req, res) => {
  const db = await pool.connect();
  try {
    const { name, email, password, type, location, phone, social, photo, address } =
      req.body || {};
    const emailNorm = normalizeProviderEmail(email);
    const phoneNorm = normalizeProviderPhone(phone);

    if (!name || !email || !password || !type || !location || !phone) {
      return res.status(400).json({ message: "Заполните все обязательные поля" });
    }
    if (photo && typeof photo !== "string") {
      return res.status(400).json({ message: "Некорректный формат изображения" });
    }

    await db.query("BEGIN");
    await lockProviderIdentity(db, { email: emailNorm, phone: phoneNorm });
    const existing = await findProviderIdentityMatches(db, {
      email: emailNorm,
      phone: phoneNorm,
    });
    if (existing.length) {
      await db.query("ROLLBACK");
      const hasTelegram = existing.some((row) => row.matchedFields?.includes("phone") && (
        row.telegram_chat_id || row.tg_chat_id || row.telegram_web_chat_id || row.telegram_refused_chat_id
      ));
      return res.status(409).json({
        code: "PROVIDER_ACCOUNT_EXISTS",
        message: "register.errors.provider_exists",
        login_method: hasTelegram ? "telegram" : "email",
      });
    }

    const hashed = await bcrypt.hash(password, 10);
    const inserted = await db.query(
      `INSERT INTO providers (name, email, password, type, location, phone, social, photo, address)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id`,
      [
        name,
        emailNorm,
        hashed,
        type,
        location,
        phoneNorm ? `+${phoneNorm}` : phone,
        social ?? null,
        photo ?? null,
        address ?? null,
      ]
    );
    await db.query("COMMIT");
    res.status(201).json({ message: "Регистрация успешна", provider_id: inserted.rows[0]?.id });
  } catch (err) {
    try { await db.query("ROLLBACK"); } catch {}
    console.error("❌ Ошибка регистрации:", err);
    res.status(500).json({ message: "Ошибка сервера" });
  } finally {
    db.release();
  }
};

const loginProvider = async (req, res) => {
  try {
    const { email, password } = req.body || {};
    const emailNorm = String(email || "").trim().toLowerCase();
    const q = await pool.query("SELECT * FROM providers WHERE lower(email) = $1", [emailNorm]);
    if (!q.rows.length || q.rows[0].account_status === "disabled") {
      return res.status(400).json({ message: "Неверный email или пароль" });
    }
    const row = q.rows[0];
    const plain = String(password || "");
    const stored = String(row.password || "");
    let ok = false;

    if (/^\$2[aby]\$/.test(stored)) ok = await bcrypt.compare(plain, stored);
    else {
      ok = plain === stored;
      if (ok) {
        try {
          const newHash = await bcrypt.hash(plain, 10);
          await pool.query("UPDATE providers SET password=$1 WHERE id=$2", [newHash, row.id]);
        } catch (e) {
          console.warn("rehash-on-login failed:", e);
        }
      }
    }
    if (!ok) return res.status(400).json({ message: "Неверный email или пароль" });

    // проверим, есть ли колонка hotel_id
    const cols = await tableHasColumns(pool, "providers", ["hotel_id"]);
    const isAdmin = row.is_admin === true;
    const payload = {
      id: row.id,
      role: "provider",
      roles: isAdmin ? ["admin"] : [],
      is_admin: isAdmin,
    };
    const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: "7d" });

    res.json({
      message: "Вход успешен",
      provider: {
        id: row.id,
        hotel_id: cols.hotel_id ? row.hotel_id ?? null : null,
        name: row.name,
        email: row.email,
        type: row.type,
        location: row.location,
        phone: row.phone,
        social: row.social,
        photo: row.photo,
        address: row.address,
        certificate: row.certificate,
        telegram_chat_id: row.telegram_chat_id || null,
        tg_chat_id: row.telegram_chat_id || null,
        languages: normalizeLanguagesISO(row.languages ?? []),
        role: "provider",
        is_admin: isAdmin,
        city_slugs: row.city_slugs || [],
        car_fleet: Array.isArray(row.car_fleet) ? row.car_fleet : [],
      },
      token,
    });
  } catch (err) {
    console.error("❌ Ошибка входа:", err);
    res.status(500).json({ message: "Ошибка сервера" });
  }
};

// ---------- Profile ----------
const getProviderProfile = async (req, res) => {
  try {
    const id = req.user.id;

    // Repair profiles created before service destinations were mirrored to location.
    const { syncProviderCitiesFromServices } = require("./providerServicesController");
    const serviceRows = await pool.query(
      `SELECT category, title, COALESCE(details, '{}'::jsonb) AS details
         FROM provider_services
        WHERE provider_id = $1`,
      [id]
    );
    await syncProviderCitiesFromServices(pool, id, serviceRows.rows);

    const cols = await tableHasColumns(pool, "providers", ["hotel_id"]);
    const hotelSelect = cols.hotel_id ? "hotel_id" : "NULL::int AS hotel_id";

    const r = await pool.query(
      `SELECT id, name, email, type, location, phone, social, photo, certificate, address,
              telegram_chat_id, languages, is_admin, city_slugs, car_fleet,
              to_jsonb(providers)->'is_verified' AS is_verified,
              to_jsonb(providers)->>'verification_status' AS verification_status,
              ${hotelSelect}
         FROM providers WHERE id = $1`,
      [id]
    );
    const p = r.rows[0] || null;
    if (!p) return res.json(null);

    res.json({
      id: p.id,
      hotel_id: p.hotel_id ?? null,
      name: p.name,
      email: p.email,
      type: p.type,
      location: p.location,
      phone: p.phone,
      social: p.social,
      photo: p.photo,
      certificate: p.certificate,
      address: p.address,
      telegram_chat_id: p.telegram_chat_id || null,
      tg_chat_id: p.telegram_chat_id || null,
      avatar_url: p.photo || null,
      is_verified: p.is_verified === true,
      verification_status: p.verification_status || null,
      languages: normalizeLanguagesISO(p.languages ?? []),
      role: "provider",
      is_admin: p.is_admin === true,
      city_slugs: p.city_slugs || [],
      car_fleet: Array.isArray(p.car_fleet) ? p.car_fleet : [],
    });
  } catch (err) {
    console.error("❌ Ошибка получения профиля:", err);
    res.status(500).json({ message: "Ошибка сервера" });
  }
};

const updateProviderProfile = async (req, res) => {
  try {
    const id = req.user.id;

    // читаем текущее состояние
    const oldQ = await pool.query(
      `SELECT name, email, location, phone, social, photo, certificate, address, languages, telegram_chat_id, city_slugs, car_fleet
         FROM providers
        WHERE id = $1`,
      [id]
    );
    if (!oldQ.rows.length) {
      return res.status(404).json({ message: "Провайдер не найден" });
    }
    const old = oldQ.rows[0];
    const missingEmail = !String(old.email || '').trim();
    const suppliedEmail = Object.prototype.hasOwnProperty.call(req.body || {}, 'email');
    const newEmail = suppliedEmail ? normalizeProviderEmail(req.body.email) : null;
    if (suppliedEmail && missingEmail) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail || '')) return res.status(400).json({message:'Укажите корректный email'});
      const duplicate = await pool.query('SELECT id FROM providers WHERE lower(email)=$1 AND id<>$2 LIMIT 1',[newEmail,id]);
      if (duplicate.rowCount) return res.status(409).json({code:'email_taken',message:'Этот email уже используется'});
    }

    // location как массив (text[])
    const toTextArray = (v, fallback) => {
      if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
      if (typeof v === "string") return [v.trim()].filter(Boolean);
      return Array.isArray(fallback) ? fallback : typeof fallback === "string" ? [fallback] : [];
    };

    // прислали ли social в payload?
    const hasSocial = Object.prototype.hasOwnProperty.call(req.body || {}, "social");
    const newSocialNorm = hasSocial ? normalizeTelegramUsername(req.body.social) : old.social;

    // сравнение username без "@"
    const canon = (v) => (normalizeTelegramUsername(v) || "").replace(/^@/, "").toLowerCase();
    const tgChanged = hasSocial && canon(newSocialNorm) !== canon(old.social);

    // базовые поля
    const updated = {
      name: req.body.name ?? old.name,
      location: toTextArray(req.body.location, old.location),
      phone: req.body.phone ?? old.phone,
      social: newSocialNorm,
      photo: req.body.photo ?? old.photo,
      certificate: req.body.certificate ?? old.certificate,
      address: req.body.address ?? old.address,
      languages: normalizeLanguagesISO(req.body.languages, old.languages), // jsonb
    };

    // car_fleet (массив авто) — опционально; если не прислали, оставляем как было
    const hasFleet = Object.prototype.hasOwnProperty.call(req.body || {}, "car_fleet");
    const nextFleet = hasFleet ? normalizeCarFleet(req.body.car_fleet) : old.car_fleet || [];

    // city_slugs: можно прислать готовые (city_slugs), а можно — только location
    let incomingSlugs = Array.isArray(req.body.city_slugs)
      ? req.body.city_slugs.filter(Boolean).map(String)
      : null;

    if (!incomingSlugs) {
      // строим из location
      incomingSlugs = await resolveCitySlugs(pool, updated.location);
    }

    // формируем UPDATE динамически
    const fields = [
      `name = $1`,
      `location = $2`,
      `phone = $3`,
      `social = $4`,
      `photo = $5`,
      `certificate = $6`,
      `address = $7`,
      `languages = $8::jsonb`,
      `city_slugs = $9::text[]`,
      `car_fleet = $10::jsonb`,
      `telegram_chat_id = CASE WHEN $12::bool THEN NULL ELSE telegram_chat_id END`,
      `updated_at = NOW()`,
    ];
    const values = [
      updated.name,
      updated.location,
      updated.phone,
      updated.social,
      updated.photo,
      updated.certificate,
      updated.address,
      JSON.stringify(updated.languages ?? []),
      incomingSlugs || [], // $9
      JSON.stringify(nextFleet || []), // $10
      id, // $11 — WHERE id = $11
      tgChanged, // $12 — для CASE WHEN $12::bool
    ];

    if (suppliedEmail && missingEmail) { values.push(newEmail); fields.push('email = $13'); }
    const upd = await pool.query(
      `UPDATE providers
          SET ${fields.join(", ")}
        WHERE id = $11
        RETURNING id, name, email, type, location, phone, social, photo, certificate, address,
                  telegram_chat_id, languages, city_slugs, car_fleet, is_admin
      `,
      values
    );

    const p = upd.rows[0] || null;

    if (hasFleet) {
      try {
        await upsertFleet(nextFleet);
      } catch (catalogError) {
        console.warn("vehicle catalog update failed:", catalogError?.message || catalogError);
      }
    }

    res.json({
      message: "Профиль обновлён успешно",
      provider: p
        ? {
            id: p.id,
            hotel_id: p.hotel_id ?? null,
            name: p.name,
            email: p.email,
            type: p.type,
            location: p.location,
            phone: p.phone,
            social: p.social,
            photo: p.photo,
            certificate: p.certificate,
            address: p.address,
            telegram_chat_id: p.telegram_chat_id || null,
            tg_chat_id: p.telegram_chat_id || null,
            avatar_url: p.photo || null,
            languages: normalizeLanguagesISO(p.languages ?? []),
            city_slugs: p.city_slugs || [],
            car_fleet: Array.isArray(p.car_fleet) ? p.car_fleet : [],
            is_admin: p.is_admin === true,
          }
        : null,
    });
  } catch (err) {
    console.error("❌ Ошибка обновления профиля:", err);
    res.status(500).json({ message: "Ошибка сервера" });
  }
};

// ---------- Change password ----------
const changeProviderPassword = async (req, res) => {
  try {
    const id = req.user.id;
    const { oldPassword, newPassword } = req.body || {};

    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ message: "Пароль слишком короткий" });
    }

    const q = await pool.query("SELECT password FROM providers WHERE id=$1", [id]);
    if (!q.rows.length) return res.status(404).json({ message: "Провайдер не найден" });

    const plain = String(oldPassword || "");
    const stored = String(q.rows[0].password || "");

    let ok;
    if (/^\$2[aby]\$/.test(stored)) {
      // В БД bcrypt-хэш
      ok = await bcrypt.compare(plain, stored);
    } else {
      // В БД пароль в открытом виде
      ok = plain === stored;
    }

    if (!ok) return res.status(400).json({ message: "Неверный старый пароль" });

    const hashed = await bcrypt.hash(String(newPassword), 10);
    await pool.query("UPDATE providers SET password=$1 WHERE id=$2", [hashed, id]);
    res.json({ message: "Пароль обновлён" });
  } catch (err) {
    console.error("❌ Ошибка смены пароля:", err);
    res.status(500).json({ message: "Ошибка сервера" });
  }
};

// ---------- Services CRUD ----------
const addService = async (req, res) => {
  try {
    const requested = String(req.body?.category ?? '').trim();
    if (!marketplaceAllowed(await getProviderType(req.user.id), requested)) return categoryDenied(res, requested);
    const providerId = req.user.id;
    const {
      title,
      category,
      imagesArr,
      availabilityArr,
      priceNum,
      descriptionStr,
      detailsObj,
      vehicleModelStr,
    } = normalizeServicePayload(req.body);

    let normalizedDetailsObj = detailsObj ?? {};
    
    normalizedDetailsObj = normalizeIncludedOptions(normalizedDetailsObj);
    
    const cat = String(category || "").toLowerCase();
    if (cat === "author_tour") {
      normalizedDetailsObj = normalizeAuthorTourDetails(normalizedDetailsObj);
    }
    const isRefused = cat.startsWith("refused_") || cat === "author_tour";
    if (isRefused) {
      normalizedDetailsObj = normalizeRefusedStartDate(normalizedDetailsObj, category);
    }

    const extended = isExtendedCategory(category);

    // For regular services, expiry is the service end boundary.
    // For refused deals, expiry is the sales deadline and may be before departure/start.
    const startRaw =
      pickFirst(req.body, ["start_date", "startDate"]) ??
      pickFirst(normalizedDetailsObj, ["startDate", "start_date", "start_at", "begin_date"]);
    const expireRaw = applyServiceExpiry(req.body, detailsObj, normalizedDetailsObj);
    if (expireRaw && !parseDateSafe(expireRaw)) {
      return res.status(400).json({ code: 'INVALID_EXPIRATION', message: 'Укажите корректный срок продажи' });
    }
    const startDate = parseDateSafe(startRaw);
    const expireDate = parseDateSafe(expireRaw);
    if (!isRefused && startDate && expireDate && expireDate < startDate) {
      return res.status(400).json({
        code: "EXPIRY_BEFORE_START",
        message: "Expiration must not be earlier than start date",
      });
    }

    const ins = await pool.query(
      `INSERT INTO services
       (provider_id, title, description, price, category, images, availability, details, vehicle_model,
        status, moderation_status, submitted_at, updated_at)
     VALUES
       ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9,
        'draft','draft', NULL, NOW())
     RETURNING *`,
      [
        providerId,
        title,
        extended ? null : descriptionStr,
        extended ? null : priceNum,
        category,
        JSON.stringify(imagesArr),
        JSON.stringify(extended ? [] : availabilityArr),
        JSON.stringify(normalizedDetailsObj ?? {}),
        vehicleModelStr,
      ]
    );

    // Создание из веб-кабинета сохраняет черновик.
    // На модерацию услуга отправляется только отдельным действием
    // POST /api/providers/services/:id/submit, где проверяется proof.
    await logProviderServiceAction({
      req,
      action: "service_created",
      providerId,
      serviceId: ins.rows[0]?.id,
      newService: ins.rows[0],
      meta: { note: "created_from_provider_dashboard" },
    });

    await logProviderFunnelEvent({
      source: "web_provider_dashboard",
      actorRole: "provider",
      actorId: providerId,
      providerId,
      serviceId: ins.rows[0]?.id,
      category,
      eventName: "wizard_saved_draft",
      status: "draft",
      meta: { note: "created_from_provider_dashboard_funnel" },
    });

    res.status(201).json(ins.rows[0]);
  } catch (err) {
    console.error("❌ Ошибка добавления услуги:", err);
    // дружелюбный маппинг pg: time zone displacement out of range (22009)
    const msg = (err && err.message) || "";
    const where = (err && err.where) || "";
    const routine = (err && err.routine) || "";
    const isTzOutOfRange =
      err?.code === "22009" ||
      /time zone displacement out of range/i.test(msg) ||
      /parse_iso_minute_utc/i.test(where) ||
      /DateTimeParseError/i.test(routine);
    if (isTzOutOfRange) {
      return res.status(400).json({
        code: "EXPIRY_BEFORE_START",
        message: "Expiration must not be earlier than start date",
      });
    }
    res.status(500).json({ message: "Ошибка сервера" });
  }
};

const getServices = async (req, res) => {
  try {
    const providerId = req.user.id;
    if (req.query.limit !== undefined) {
      const limit = Number(req.query.limit);
      const before = req.query.before ?? null;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100 || (before !== null && !/^\d{1,18}$/.test(before))) {
        return res.status(400).json({ message: "Invalid service page" });
      }
      const { rows } = await pool.query(
        `SELECT *, to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS edit_version FROM services
         WHERE provider_id = $1 AND ($2::bigint IS NULL OR id < $2)
         ORDER BY id DESC LIMIT $3`,
        [providerId, before, limit + 1]
      );
      const items = rows.slice(0, limit);
      return res.json({ items, nextBefore: rows.length > limit ? String(items[items.length - 1].id) : null });
    }
    const r = await pool.query(`SELECT *, to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS edit_version FROM services WHERE provider_id=$1 ORDER BY id DESC`, [
      providerId,
    ]);
    res.json(r.rows);
  } catch (err) {
    console.error("❌ Ошибка получения услуг:", err);
    res.status(500).json({ message: "Ошибка сервера" });
  }
};

const updateService = async (req, res) => {
  let db,transactionOpen=false;
  try {
    db=await pool.connect();await db.query("BEGIN");transactionOpen=true;
    const providerId = req.user.id;
    const serviceId = req.params.id;

    // 1) Узнаём текущий статус и владение
    const cur = await db.query(
      `SELECT *, ${versionSql} AS edit_version
         FROM services
        WHERE id=$1 AND provider_id=$2 FOR UPDATE`,
      [serviceId, providerId]
    );
    if (!cur.rowCount) {
      return res.status(404).json({ message: "Услуга не найдена" });
    }

    if (cur.rows[0].deleted_at) {
      return res.status(409).json({
        message: "Услуга находится в корзине. Сначала восстановите её.",
        code: "SERVICE_DELETED",
      });
    }

    const currentStatus = String(cur.rows[0].status || "").toLowerCase();
    const currentModerationStatus = String(cur.rows[0].moderation_status || "").toLowerCase();

    const prevSvcRow = cur.rows[0];
    const type = await getProviderType(providerId, db);
    const requested = String(req.body?.category ?? prevSvcRow.category).trim();
    if (!marketplaceAllowed(type, prevSvcRow.category)) return categoryDenied(res, prevSvcRow.category);
    if (!marketplaceAllowed(type, requested)) return categoryDenied(res, requested);
    const prevPrices = extractPrices(prevSvcRow);

    // 2) Правила редактирования по статусу
    if (currentStatus === "pending" || currentModerationStatus === "pending") {
      return res.status(409).json({
        message: "Услуга на модерации. Дождитесь решения или снимите с модерации.",
        code: "SERVICE_PENDING",
      });
    }

    // 3) Нормализуем вход
    const {
      title,
      category,
      imagesArr,
      availabilityArr,
      priceNum,
      descriptionStr,
      detailsObj,
      vehicleModelStr,
    } = normalizeServicePayload({ ...req.body, category: requested });
    
    const oldDetailsObj = toPlainObject(cur.rows[0]?.details);
    
    let normalizedDetailsObj = {
      ...oldDetailsObj,
      ...(detailsObj ?? {}),
    };
    
    normalizedDetailsObj = normalizeIncludedOptions(normalizedDetailsObj);
    
    const cat = String(category || "").toLowerCase();
    if (cat === "author_tour") {
      normalizedDetailsObj = normalizeAuthorTourDetails(normalizedDetailsObj);
    }
    const isRefused = cat.startsWith("refused_") || cat === "author_tour";
    if (isRefused) {
      normalizedDetailsObj = normalizeRefusedStartDate(normalizedDetailsObj, category);
    }

    const extended = isExtendedCategory(category);

    // For regular services, expiry is the service end boundary.
    // For refused deals, expiry is the sales deadline and may be before departure/start.
    const startRaw =
      pickFirst(req.body, ["start_date", "startDate"]) ??
      pickFirst(normalizedDetailsObj, ["startDate", "start_date", "start_at", "begin_date"]);
    const expireRaw = applyServiceExpiry(req.body, detailsObj, normalizedDetailsObj);
    if (expireRaw && !parseDateSafe(expireRaw)) {
      return res.status(400).json({ code: 'INVALID_EXPIRATION', message: 'Укажите корректный срок продажи' });
    }
    const startDate = parseDateSafe(startRaw);
    const expireDate = parseDateSafe(expireRaw);
    if (!isRefused && startDate && expireDate && expireDate < startDate) {
      return res.status(400).json({
        code: "EXPIRY_BEFORE_START",
        message: "Expiration must not be earlier than start date",
      });
    }

    if (published(prevSvcRow)) {
      if (req.body.expected_edit_version && req.body.expected_edit_version !== prevSvcRow.edit_version) {
        return res.status(409).json({ code: "SERVICE_REVISION_STALE", message: "Карточка изменилась. Откройте актуальную версию перед отправкой." });
      }
      const revision = await saveServiceRevision(db, prevSvcRow, {
        title, category, description: extended ? null : descriptionStr, price: extended ? null : priceNum,
        images: imagesArr, availability: extended ? [] : availabilityArr, details: normalizedDetailsObj,
        vehicle_model: vehicleModelStr,
      });
      await db.query("COMMIT"); transactionOpen = false;
      return res.status(202).json({ ...prevSvcRow, service_revision: revision });
    }

    if (currentStatus === "rejected" || currentModerationStatus === "approved" || currentModerationStatus === "rejected") {
      await db.query(
        `UPDATE services
            SET status='draft',
                moderation_status='draft',
                submitted_at=NULL,
                published_at=NULL,
                approved_at=NULL,
                rejected_at=CASE WHEN status='rejected' OR moderation_status='rejected' THEN rejected_at ELSE NULL END,
                rejected_reason=CASE WHEN status='rejected' OR moderation_status='rejected' THEN rejected_reason ELSE NULL END
          WHERE id=$1 AND provider_id=$2
          RETURNING *`,
        [serviceId, providerId]
      );
    }

    // 4) Обновляем основное содержимое
    const upd = await db.query(
      `UPDATE services
          SET title=$1,
              description=$2,
              price=$3,
              category=$4,
              images=$5::jsonb,
              availability=$6::jsonb,
              details=$7::jsonb,
              vehicle_model=$8,
              updated_at=NOW()
        WHERE id=$9 AND provider_id=$10
        RETURNING *`,
      [
        title,
        extended ? null : descriptionStr,
        extended ? null : priceNum,
        category,
        JSON.stringify(imagesArr ?? []),
        JSON.stringify(extended ? [] : availabilityArr ?? []),
        JSON.stringify(normalizedDetailsObj ?? {}),
        vehicleModelStr,
        serviceId,
        providerId,
      ]
    );

    if (!upd.rowCount) {
      return res.status(404).json({ message: "Услуга не найдена" });
    }

    await db.query("COMMIT");transactionOpen=false;

    await logProviderServiceAction({
      req,
      action: "service_updated",
      providerId,
      serviceId,
      oldService: prevSvcRow,
      newService: upd.rows[0],
    });

    await logProviderFunnelEvent({
      source: "web_provider_dashboard",
      actorRole: "provider",
      actorId: providerId,
      providerId,
      serviceId,
      category: upd.rows[0]?.category || category || prevSvcRow?.category || null,
      eventName: "service_updated",
      status: upd.rows[0]?.status || "draft",
      meta: {
        note: "updated_from_provider_dashboard_funnel",
        previous_status: prevSvcRow?.status || null,
        moderation_status: upd.rows[0]?.moderation_status || null,
      },
    });

    // ✅ PRICE DROP BROADCAST (если цена снижена)
    try {
      const nextSvcRow = upd.rows[0];
      const nextPrices = extractPrices(nextSvcRow);

      const drop = isPriceDrop(prevPrices, nextPrices);

      // Рассылаем только для refused_* (логика внутри broadcastPriceDropCard)
      if (drop.any && ["published","approved","active"].includes(String(nextSvcRow.status || "").toLowerCase()) && ["approved","published","active"].includes(String(nextSvcRow.moderation_status || "").toLowerCase())) {
        await broadcastPriceDropCard(nextSvcRow.id, "🔥 <b>ЦЕНА СНИЖЕНА!</b>");
      }
    } catch (e) {
      console.error("[price drop] broadcast failed (web):", e?.message || e);
    }

    return res.json(upd.rows[0]);
  } catch (err) {
    if (err?.status >= 400 && err.status < 500) {
      const labels = err.blockerDetails?.map(item => item.label).filter(Boolean);
      return res.status(err.status).json({ code: err.code, message: labels?.length ? labels.join(" · ") : err.message });
    }
    console.error("❌ Ошибка обновления услуги:", err);
    // дружелюбный маппинг pg: time zone displacement out of range (22009)
    const msg = (err && err.message) || "";
    const where = (err && err.where) || "";
    const routine = (err && err.routine) || "";
    const isTzOutOfRange =
      err?.code === "22009" ||
      /time zone displacement out of range/i.test(msg) ||
      /parse_iso_minute_utc/i.test(where) ||
      /DateTimeParseError/i.test(routine);
    if (isTzOutOfRange) {
      return res.status(400).json({
        code: "EXPIRY_BEFORE_START",
        message: "Expiration must not be earlier than start date",
      });
    }
    return res.status(500).json({ message: "Ошибка сервера" });
  } finally {if(transactionOpen) await db.query("ROLLBACK");db?.release();}
};


const serviceAction = async (req, res) => {
  try {
    const providerId = req.user.id;
    const serviceId = Number(req.params.id);
    const action = String(req.body?.action || "").trim();

    const allowed = new Set(["extend7", "unpublish", "archive", "restore_active", "withdraw_review"]);
    if (!Number.isFinite(serviceId) || !allowed.has(action)) {
      return res.status(400).json({ message: "Некорректное действие" });
    }

    const beforeRes = await pool.query(
      `SELECT * FROM services WHERE id=$1 AND provider_id=$2 LIMIT 1`,
      [serviceId, providerId]
    );
    if (!beforeRes.rowCount) {
      return res.status(404).json({ message: "Услуга не найдена" });
    }

    const before = beforeRes.rows[0];
    const applied = await applyServiceLifecycleAction(pool, {
      providerId,
      serviceId,
      action,
      expectedEditVersion: req.body?.expected_edit_version,
    });

    if (!applied.rowCount || !applied.service) {
      return res.status(404).json({ message: "Услуга не найдена или находится в корзине" });
    }

    const actionMap = {
      extend7: "service_extended_7_days",
      unpublish: "service_unpublished",
      archive: "service_archived",
      restore_active: "service_restored_active",
      withdraw_review: "service_review_withdrawn",
    };

    await logProviderServiceAction({
      req,
      action: actionMap[action] || "service_action",
      providerId,
      serviceId,
      oldService: before,
      newService: applied.service,
      meta: { source: "provider_dashboard", action },
    });

    const funnelActionMap = {
      extend7: "published",
      unpublish: "archived",
      archive: "archived",
      restore_active: applied.service.status,
      withdraw_review: "wizard_saved_draft",
    };

    await logProviderFunnelEvent({
      source: "web_provider_dashboard",
      actorRole: "provider",
      actorId: providerId,
      providerId,
      serviceId,
      category: applied?.service?.category || before?.category || null,
      eventName: funnelActionMap[action] || "service_lifecycle_action",
      status: applied?.service?.status || null,
      meta: { source: "provider_dashboard_lifecycle_funnel", action },
    });

    return res.json(applied.service);
  } catch (err) {
    console.error("❌ Ошибка действия с услугой:", err);
    return res.status(err?.status || 500).json({
      message: err?.message || "Ошибка сервера",
      code: err?.code || "SERVICE_ACTION_ERROR",
      blockers: err?.blockers || undefined,
    });
  }
};

const deleteService = async (req, res) => {
  try {
    const providerId = req.user.id;
    const serviceId = Number(req.params.id);

    const applied = await applyServiceLifecycleAction(pool, {
      providerId,
      serviceId,
      action: "delete",
    });

    await logProviderServiceAction({
      req,
      action: "service_deleted",
      providerId,
      serviceId,
      oldService: applied.before,
      newService: applied.service,
      meta: { deleted_by_provider: true },
    });

    await logProviderFunnelEvent({
      source: "web_provider_dashboard",
      actorRole: "provider",
      actorId: providerId,
      providerId,
      serviceId,
      category: applied?.before?.category || applied?.service?.category || null,
      eventName: "deleted",
      status: applied?.service?.status || "deleted",
      meta: { deleted_by_provider_funnel: true },
    });

    return res.json({ message: "Удалено", service: applied.service });
  } catch (err) {
    console.error("❌ Ошибка удаления услуги:", err);
    return res.status(err?.status || 500).json({
      message: err?.code || "Ошибка сервера",
      code: err?.code,
      blockers: err?.blockers,
    });
  }
};

const restoreService = async (req, res) => {
  try {
    const providerId = req.user.id;
    const serviceId = Number(req.params.id);

    const applied = await applyServiceLifecycleAction(pool, {
      providerId,
      serviceId,
      action: "restore_deleted",
    });

    await logProviderServiceAction({
      req,
      action: "service_restored",
      providerId,
      serviceId,
      oldService: applied.before,
      newService: applied.service,
      meta: { restored_to: "draft" },
    });

    await logProviderFunnelEvent({
      source: "web_provider_dashboard",
      actorRole: "provider",
      actorId: providerId,
      providerId,
      serviceId,
      category: applied?.service?.category || applied?.before?.category || null,
      eventName: "wizard_saved_draft",
      status: "draft",
      meta: { restored_to_draft_funnel: true },
    });

    return res.json(applied.service);
  } catch (err) {
    console.error("❌ Ошибка восстановления услуги:", err);
    return res.status(err?.status || 500).json({
      message: err?.code || "Ошибка сервера",
      code: err?.code,
      blockers: err?.blockers,
    });
  }
};

const purgeService = async (req, res) => {
  try {
    const providerId = req.user.id;
    const serviceId = Number(req.params.id);

    const applied = await applyServiceLifecycleAction(pool, {
      providerId,
      serviceId,
      action: "purge",
    });

    await logProviderServiceAction({
      req,
      action: "service_purged",
      providerId,
      serviceId,
      oldService: applied.before,
      newService: null,
      meta: { purged_by_provider: true },
    });

    await logProviderFunnelEvent({
      source: "web_provider_dashboard",
      actorRole: "provider",
      actorId: providerId,
      providerId,
      serviceId,
      category: applied?.before?.category || null,
      eventName: "purged",
      status: "purged",
      meta: { purged_by_provider_funnel: true },
    });

    return res.json({ ok: true, purgedId: applied.purgedId });
  } catch (err) {
    console.error("❌ Ошибка удаления навсегда:", err);
    return res.status(err?.status || 500).json({
      message: err?.code || "Ошибка сервера",
      code: err?.code,
      blockers: err?.blockers,
    });
  }
};

// Только обновление картинок
const updateServiceImagesOnly = async (req, res) => {
  let db, transactionOpen = false;
  try {
    db = await pool.connect();
    await db.query("BEGIN"); transactionOpen = true;
    const providerId = req.user.id;
    const serviceId = req.params.id;
    const imagesArr = sanitizeImages(req.body.images);

    const cur = await db.query(
      `SELECT *, ${versionSql} AS edit_version
         FROM services
        WHERE id=$1 AND provider_id=$2 FOR UPDATE`,
      [serviceId, providerId]
    );
    if (!cur.rowCount) return res.status(404).json({ message: "Услуга не найдена" });

    const row = cur.rows[0];
    if (!marketplaceAllowed(await getProviderType(providerId, db), row.category)) return categoryDenied(res, row.category);
    const status = String(row.status || "").toLowerCase();
    const moderationStatus = String(row.moderation_status || "").toLowerCase();

    if (row.deleted_at || status === "deleted") {
      return res.status(409).json({
        message: "Услуга находится в корзине. Сначала восстановите её.",
        code: "SERVICE_DELETED",
      });
    }

    if (status === "pending" || moderationStatus === "pending") {
      return res.status(409).json({
        message: "Услуга на модерации. Дождитесь решения или снимите с модерации.",
        code: "SERVICE_PENDING",
      });
    }

    if (published(row)) {
      const revision = await saveServiceRevision(db, row, { ...row, images:imagesArr });
      await db.query("COMMIT"); transactionOpen = false;
      return res.status(202).json({ ...row, service_revision:revision });
    }

    const shouldResetToDraft = ["published", "approved", "active", "rejected"].includes(status) || ["approved", "rejected"].includes(moderationStatus);

    const upd = await db.query(
      `UPDATE services
          SET images=$1::jsonb,
              status = CASE WHEN $4::boolean THEN 'draft' ELSE status END,
              moderation_status = CASE WHEN $4::boolean THEN 'draft' ELSE moderation_status END,
              submitted_at = CASE WHEN $4::boolean THEN NULL ELSE submitted_at END,
              published_at = CASE WHEN $4::boolean THEN NULL ELSE published_at END,
              approved_at = CASE WHEN $4::boolean THEN NULL ELSE approved_at END,
              rejected_at = CASE WHEN $4::boolean AND status<>'rejected' AND COALESCE(moderation_status,'')<>'rejected' THEN NULL ELSE rejected_at END,
              rejected_reason = CASE WHEN $4::boolean AND status<>'rejected' AND COALESCE(moderation_status,'')<>'rejected' THEN NULL ELSE rejected_reason END,
              updated_at=NOW()
        WHERE id=$2 AND provider_id=$3 AND deleted_at IS NULL
          AND status IS DISTINCT FROM 'pending' AND moderation_status IS DISTINCT FROM 'pending'
        RETURNING *`,
      [JSON.stringify(imagesArr), serviceId, providerId, shouldResetToDraft]
    );
    if (!upd.rowCount) return res.status(409).json({ message: "Статус услуги изменился. Обновите страницу перед редактированием.", code:"SERVICE_EDIT_CONFLICT" });

    await db.query("COMMIT"); transactionOpen = false;

    await logProviderFunnelEvent({
      source: "web_provider_dashboard",
      actorRole: "provider",
      actorId: providerId,
      providerId,
      serviceId,
      category: upd.rows[0]?.category || null,
      eventName: "service_images_updated",
      status: upd.rows[0]?.status || null,
      meta: { images_count: imagesArr.length },
    });

    res.json(upd.rows[0]);
  } catch (err) {
    if (err?.status >= 400 && err.status < 500) return res.status(err.status).json({ code:err.code, message:err.message });
    console.error("❌ Ошибка обновления картинок:", err);
    res.status(500).json({ message: "Ошибка сервера" });
  } finally {
    try { if (transactionOpen) await db.query("ROLLBACK"); } finally { db?.release(); }
  }
};

// ---------- Public provider card ----------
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
  if (!viewer || !providerId) return false;

  const role = String(viewer.role || "").toLowerCase();
  const viewerId = Number(viewer.id);
  const pid = Number(providerId);
  const sid = Number(serviceId);

  if (!Number.isFinite(pid) || pid <= 0) return false;

  if (role === "admin") return true;

  // provider видит контакты всех
  if (role === "provider") {
    return true;
  }

  if (role === "client") {
    if (!Number.isFinite(viewerId) || viewerId <= 0) return false;

    const unlockSettings = await getContactUnlockSettings(pool);

    // Бесплатный режим: все клиенты видят контакты
    if (!unlockSettings.is_paid) {
      return true;
    }

    // Платный режим: если профиль открыт из конкретной услуги
    if (Number.isFinite(sid) && sid > 0) {
      const q = await pool.query(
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

    // Платный режим: если клиент уже unlock-нул любую услугу этого провайдера
    const qAny = await pool.query(
      `
      SELECT 1
      FROM client_service_contact_unlocks u
      JOIN services s ON s.id = u.service_id
      WHERE u.client_id = $1
        AND s.provider_id = $2
      LIMIT 1
      `,
      [viewerId, pid]
    );

    return qAny.rowCount > 0;
  }

  return false;
}

async function getUnlockedProviderIdSetForViewer(viewer) {
  const role = String(viewer?.role || "").toLowerCase();
  const viewerId = Number(viewer?.id);

  if (!viewer) {
    return new Set();
  }

  if (role === "admin" || role === "provider") {
    return "__ALL__";
  }

  if (role !== "client" || !Number.isFinite(viewerId) || viewerId <= 0) {
    return new Set();
  }

  const unlockSettings = await getContactUnlockSettings(pool);

  // Бесплатный режим: клиент видит контакты всех провайдеров
  if (!unlockSettings.is_paid) {
    return "__ALL__";
  }

  const q = await pool.query(
    `
    SELECT DISTINCT s.provider_id
    FROM client_service_contact_unlocks u
    JOIN services s ON s.id = u.service_id
    WHERE u.client_id = $1
      AND s.provider_id IS NOT NULL
    `,
    [viewerId]
  );

  return new Set(
    (q.rows || [])
      .map((r) => Number(r.provider_id))
      .filter((n) => Number.isFinite(n) && n > 0)
  );
}

function applyProviderContactVisibility(row, viewer, unlockedSet) {
  const pid = Number(row?.provider_id ?? row?.id);
  const role = String(viewer?.role || "").toLowerCase();

  const canSeeContacts =
    unlockedSet === "__ALL__" ||
    role === "provider" ||
    (unlockedSet instanceof Set && unlockedSet.has(pid));

  return {
    ...row,
    phone: Object.prototype.hasOwnProperty.call(row, "phone")
      ? canSeeContacts
        ? row.phone
        : null
      : row.phone,
    social: Object.prototype.hasOwnProperty.call(row, "social")
      ? canSeeContacts
        ? row.social
        : null
      : row.social,
    telegram: Object.prototype.hasOwnProperty.call(row, "telegram")
      ? canSeeContacts
        ? row.telegram
        : null
      : row.telegram,
    provider_phone: Object.prototype.hasOwnProperty.call(row, "provider_phone")
      ? canSeeContacts
        ? row.provider_phone
        : null
      : row.provider_phone,
    provider_social: Object.prototype.hasOwnProperty.call(row, "provider_social")
      ? canSeeContacts
        ? row.provider_social
        : null
      : row.provider_social,
    contacts_unlocked: !!canSeeContacts,
  };
}

function redactProviderContacts(obj) {
  if (!obj || typeof obj !== "object") return obj;
  return {
    ...obj,
    phone: null,
    social: null,
    telegram: null,
    telegram_chat_id: null,
    tg_chat_id: null,
    whatsapp: null,
    contact_phone: null,
    provider_phone: null,
    provider_telegram: null,
    supplier_phone: null,
    supplier_telegram: null,
  };
}

const getProviderPublicById = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const serviceId = Number(req.query.serviceId);
    const viewer = getOptionalUserFromReq(req);

    const r = await pool.query(
      `
      SELECT id, name, type, location, phone, social, photo, address, languages, city_slugs
      FROM providers
      WHERE id = $1
      LIMIT 1
      `,
      [id]
    );

    const row = r.rows[0] || null;
    if (!row) return res.json(null);

    const canSeeContacts = await canViewerSeeProviderContacts({
      viewer,
      providerId: row.id,
      serviceId,
    });

    return res.json({
      id: row.id,
      name: row.name,
      type: row.type,
      location: row.location,
      phone: canSeeContacts ? row.phone : null,
      social: canSeeContacts ? row.social : null,
      photo: row.photo,
      address: row.address,
      languages: normalizeLanguagesISO(row.languages ?? []),
      city_slugs: row.city_slugs || [],
      contacts_unlocked: canSeeContacts,
    });
  } catch (err) {
    console.error("❌ Ошибка getProviderPublicById:", err);
    return res.status(500).json({ message: "Ошибка сервера" });
  }
};

// ---------- Calendar ----------
const getBookedDates = async (req, res) => {
  try {
    const providerId = req.user.id;
    const q = await pool.query(
      `SELECT DISTINCT COALESCE(bd.date, b.date)::text AS date
         FROM bookings b
         LEFT JOIN booking_dates bd ON bd.booking_id = b.id
        WHERE b.provider_id = $1
          AND b.status IN ('awaiting_payment','confirmed','active','accepted')
          AND COALESCE(bd.date, b.date) IS NOT NULL
        ORDER BY 1`,
      [providerId]
    );
    res.json(q.rows);
  } catch (err) {
    console.error("getBookedDates error:", err);
    res.status(500).json({ message: "booked-dates error" });
  }
};

const getBlockedDates = async (req, res) => {
  try {
    const providerId = req.user.id;
    const q = await pool.query(
      `SELECT date::text AS date
         FROM provider_blocked_dates
        WHERE provider_id=$1
        ORDER BY 1`,
      [providerId]
    );
    res.json(q.rows);
  } catch (err) {
    console.error("getBlockedDates error:", err);
    res.status(500).json({ message: "blocked-dates error" });
  }
};

// полная замена: { dates: ["YYYY-MM-DD", ...] }
const saveBlockedDates = async (req, res) => {
  const providerId = req.user.id;
  const incoming = Array.isArray(req.body?.dates) ? req.body.dates : [];
  const dates = Array.from(new Set(incoming.map((v) => String(v).slice(0, 10)).filter(Boolean)));

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`DELETE FROM provider_blocked_dates WHERE provider_id = $1`, [providerId]);

    if (dates.length) {
      const values = dates.map((_, i) => `($1, $${i + 2}::date)`).join(",");
      await client.query(
        `INSERT INTO provider_blocked_dates (provider_id, date)
         VALUES ${values}
         ON CONFLICT (provider_id, date) DO NOTHING`,
        [providerId, ...dates]
      );
    }

    await client.query("COMMIT");
    res.json({ ok: true, count: dates.length });
  } catch (e) {
    await client.query("ROLLBACK");
    console.error("saveBlockedDates error:", e);
    res.status(500).json({ message: "blocked-dates save error" });
  } finally {
    client.release();
  }
};

const getCalendarPublic = async (req, res) => {
  try {
    const providerId = Number(req.params.providerId);
    if (!Number.isFinite(providerId)) {
      return res.status(400).json({ message: "Bad providerId" });
    }

    const [booked, blocked] = await Promise.all([
      pool.query(
        `SELECT DISTINCT COALESCE(bd.date, b.date)::text AS date
           FROM bookings b
           LEFT JOIN booking_dates bd ON bd.booking_id = b.id
          WHERE b.provider_id = $1
            AND b.status IN ('awaiting_payment','confirmed','active','accepted')
            AND COALESCE(bd.date, b.date) IS NOT NULL
          ORDER BY 1`,
        [providerId]
      ),
      pool.query(
        `SELECT date::text AS date
           FROM provider_blocked_dates
          WHERE provider_id=$1
          ORDER BY 1`,
        [providerId]
      ),
    ]);

    res.json({ booked: booked.rows, blocked: blocked.rows });
  } catch (err) {
    console.error("❌ Ошибка getCalendarPublic:", err);
    res.status(500).json({ message: "Ошибка сервера" });
  }
};

// ---------- Stats ----------
const getProviderStats = async (req, res) => {
  try {
    const providerId = Number(req.user?.id);
    if (!Number.isInteger(providerId) || providerId <= 0) {
      return res.status(401).json({ message: "Требуется авторизация поставщика" });
    }
    const result = await pool.query(
      `SELECT
         COUNT(*) FILTER (
           WHERE b.provider_id=$1
              OR NULLIF(to_jsonb(b)->>'requester_provider_id','')::bigint=$1
         )::int AS bookings_total,
         COUNT(*) FILTER (
           WHERE (b.provider_id=$1 AND b.status='pending')
              OR (NULLIF(to_jsonb(b)->>'requester_provider_id','')::bigint=$1
                  AND b.status IN ('quoted','awaiting_payment'))
         )::int AS pending,
         COUNT(*) FILTER (
           WHERE (b.provider_id=$1
              OR NULLIF(to_jsonb(b)->>'requester_provider_id','')::bigint=$1)
             AND b.status IN ('confirmed','active','paid')
         )::int AS booked,
         COUNT(*) FILTER (
           WHERE (b.provider_id=$1
              OR NULLIF(to_jsonb(b)->>'requester_provider_id','')::bigint=$1)
             AND b.status IN ('cancelled','cancelled_unpaid','rejected','expired')
         )::int AS cancelled
       FROM bookings b`,
      [providerId]
    );
    const stats = result.rows[0] || {};
    return res.json({
      new: Number(stats.pending || 0),
      pending: Number(stats.pending || 0),
      awaiting: Number(stats.pending || 0),
      booked: Number(stats.booked || 0),
      bookings_total: Number(stats.bookings_total || 0),
      cancelled: Number(stats.cancelled || 0),
    });
  } catch (error) {
    console.error("getProviderStats error:", error);
    return res.status(500).json({ message: "Ошибка сервера" });
  }
};

// ---------- Favorites ----------
const listProviderFavorites = async (req, res) => {
  try {
    const providerId = req.user.id;
    const q = await pool.query(
      `SELECT s.*,
              COALESCE( (s.details->>'netPrice')::numeric, s.price ) AS net_price
         FROM provider_favorites f
         JOIN services s ON s.id = f.service_id
        WHERE f.provider_id = $1
        ORDER BY f.created_at DESC`,
      [providerId]
    );
    res.json(q.rows);
  } catch (err) {
    console.error("❌ listProviderFavorites:", err);
    res.status(500).json({ message: "Ошибка сервера" });
  }
};

const toggleProviderFavorite = async (req, res) => {
  try {
    const providerId = req.user.id;
    const { service_id } = req.body || {};
    if (!service_id) return res.status(400).json({ message: "service_id обязателен" });

    const ins = await pool.query(
      `INSERT INTO provider_favorites(provider_id, service_id)
       VALUES ($1,$2)
       ON CONFLICT (provider_id, service_id) DO NOTHING
       RETURNING id`,
      [providerId, service_id]
    );

    if (ins.rowCount) return res.json({ added: true });

    await pool.query(`DELETE FROM provider_favorites WHERE provider_id=$1 AND service_id=$2`, [
      providerId,
      service_id,
    ]);
    res.json({ added: false });
  } catch (err) {
    console.error("❌ toggleProviderFavorite:", err);
    res.status(500).json({ message: "Ошибка сервера" });
  }
};

const removeProviderFavorite = async (req, res) => {
  try {
    const providerId = req.user.id;
    const serviceId = Number(req.params.serviceId);
    await pool.query(`DELETE FROM provider_favorites WHERE provider_id=$1 AND service_id=$2`, [
      providerId,
      serviceId,
    ]);
    res.json({ ok: true });
  } catch (err) {
    console.error("❌ removeProviderFavorite:", err);
    res.status(500).json({ message: "Ошибка сервера" });
  }
};

/* ============================
 * PROVIDER SERVICES (каскад)
 * ============================ */

// GET /api/providers/:providerId/services
const listProviderServices = async (req, res) => {
  try {
    const providerId = Number(req.params.providerId);
    if (!Number.isFinite(providerId) || providerId !== req.user.id) {
      return res.status(403).json({ message: "Forbidden" });
    }
    const r = await pool.query(
      `SELECT id, provider_id, category, title, price, currency, is_active, details, vehicle_model, created_at, updated_at
         FROM provider_services
        WHERE provider_id = $1
        ORDER BY id DESC`,
      [providerId]
    );
    res.json(r.rows);
  } catch (err) {
    console.error("listProviderServices error:", err);
    res.status(500).json({ message: "Ошибка сервера" });
  }
};

// GET /api/providers/:providerId/services/public
// Публичный просмотр каскадных услуг провайдера (без аутентификации владельца).
// Отдаём только активные позиции, включая vehicle_model.
const getProviderServicesPublic = async (req, res) => {
  try {
    const providerId = Number(req.params.providerId);
    if (!Number.isFinite(providerId)) {
      return res.status(400).json({ message: "Bad providerId" });
    }
    const r = await pool.query(
      `SELECT id, provider_id, category, title, price, currency, is_active, details, vehicle_model, created_at, updated_at
         FROM provider_services
        WHERE provider_id = $1
          AND is_active = TRUE
        ORDER BY id DESC`,
      [providerId]
    );
    res.json(r.rows);
  } catch (err) {
    console.error("getProviderServicesPublic error:", err);
    res.status(500).json({ message: "Ошибка сервера" });
  }
};

// POST /api/providers/:providerId/services
const createProviderService = async (req, res) => {
  try {
    const providerId = Number(req.params.providerId);
    if (!Number.isFinite(providerId) || providerId !== req.user.id) {
      return res.status(403).json({ message: "Forbidden" });
    }

    const { category, title, price, currency, details, vehicle_model, is_active } =
      normalizeProviderServicePayload(req.body);

    if (!category) {
      return res.status(400).json({ message: "category обязателен" });
    }

    const providerType = await getProviderType(providerId);
    if (!providerType) return res.status(404).json({ message: "Поставщик не найден" });
    if (!isProviderServiceCategoryAllowed(providerType, category)) {
      return sendInvalidProviderServiceCategory(res, providerType, category);
    }

    if(category.startsWith('author_')){const profile=(await pool.query('SELECT location,city_slugs FROM providers WHERE id=$1',[providerId])).rows[0]||{};const error=validateAuthorServiceProfile(profile,category,details);if(error)return res.status(400).json({code:'invalid_service_region',message:error});}
    const rateVariantError = require("../utils/providerServicePricing").validateRateVariants(details);
    if (rateVariantError) {
      return res.status(400).json({ code: rateVariantError, message: "Некорректные условия цены" });
    }

    const duplicateId = await findProviderServiceDuplicate(providerId, {
      category,
      details,
      vehicle_model,
    });
    if (duplicateId) return sendDuplicateProviderService(res, duplicateId);

    const ins = await pool.query(
      `INSERT INTO provider_services
         (provider_id, category, title, price, currency, is_active, details, vehicle_model)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)
       RETURNING id, provider_id, category, title, price, currency, is_active, details, vehicle_model, created_at, updated_at`,
      [providerId, category, title, price, currency, is_active, JSON.stringify(details || {}), vehicle_model]
    );
    res.status(201).json(ins.rows[0]);
  } catch (err) {
    console.error("createProviderService error:", err);
    if (err?.code === "23505" && err?.constraint === "ux_provider_services_business_identity") {
      return sendDuplicateProviderService(res, null);
    }
    res.status(500).json({ message: "Ошибка сервера" });
  }
};

// PATCH /api/providers/:providerId/services/:id
const patchProviderService = async (req, res) => {
  try {
    const providerId = Number(req.params.providerId);
    const id = Number(req.params.id);
    if (!Number.isFinite(providerId) || providerId !== req.user.id) {
      return res.status(403).json({ message: "Forbidden" });
    }

    // убедимся, что запись принадлежит провайдеру
    const cur = await pool.query(`SELECT * FROM provider_services WHERE id=$1 AND provider_id=$2`, [
      id,
      providerId,
    ]);
    if (!cur.rowCount) return res.status(404).json({ message: "Услуга не найдена" });

    // 1) Определяем эффективную категорию: из тела или из текущей строки
    const current = cur.rows[0];
    const effectiveCategory =
      Object.prototype.hasOwnProperty.call(req.body, "category") && req.body.category
        ? String(req.body.category).trim()
        : String(current.category || "").trim();

    const providerType = await getProviderType(providerId);
    if (!providerType) return res.status(404).json({ message: "Поставщик не найден" });
    if (!require("../utils/providerServiceCatalog").canEditProviderServiceCategory(providerType, effectiveCategory, String(current.category || "").trim())) {
      return sendInvalidProviderServiceCategory(res, providerType, effectiveCategory);
    }

    // 2) применяем только присланные поля; подставляем текущую категорию, если её не прислали
    const currentCategory = cur.rows[0].category;
    const patch = normalizeProviderServicePayload(req.body, currentCategory);

    const nextDetails = Object.prototype.hasOwnProperty.call(req.body, "details")
      ? patch.details
      : current.details || {};
    const rateVariantError = require("../utils/providerServicePricing").validateRateVariants(nextDetails);
    if (rateVariantError) {
      return res.status(400).json({ code: rateVariantError, message: "Некорректные условия цены" });
    }
    if(effectiveCategory.startsWith('author_')){const profile=(await pool.query('SELECT location,city_slugs FROM providers WHERE id=$1',[providerId])).rows[0]||{};const error=validateAuthorServiceProfile(profile,effectiveCategory,nextDetails);if(error)return res.status(400).json({code:'invalid_service_region',message:error});}
    const nextVehicle = isTransportCategory(effectiveCategory)
      ? String(req.body.vehicle_model || nextDetails.vehicle_model || current.vehicle_model || "").trim() || null
      : null;
    const duplicateId = await findProviderServiceDuplicate(
      providerId,
      { category: effectiveCategory, details: nextDetails, vehicle_model: nextVehicle },
      id
    );
    if (duplicateId) return sendDuplicateProviderService(res, duplicateId);

    const sets = [];
    const vals = [];
    const push = (sql, v) => {
      sets.push(sql);
      vals.push(v);
    };

    if (patch.title !== null && Object.prototype.hasOwnProperty.call(req.body, "title"))
      push(`title = $${vals.length + 1}`, patch.title);
    if (Object.prototype.hasOwnProperty.call(req.body, "price"))
      push(`price = $${vals.length + 1}`, patch.price);
    if (Object.prototype.hasOwnProperty.call(req.body, "currency"))
      push(`currency = $${vals.length + 1}`, patch.currency);
    if (Object.prototype.hasOwnProperty.call(req.body, "is_active"))
      push(`is_active = $${vals.length + 1}`, patch.is_active);
    if (Object.prototype.hasOwnProperty.call(req.body, "details"))
      push(`details = $${vals.length + 1}::jsonb`, JSON.stringify(patch.details || {}));

    // 3) Категория — если пришла в payload
    if (Object.prototype.hasOwnProperty.call(req.body, "category") && patch.category) {
      push(`category = $${vals.length + 1}`, patch.category);
    }

    // При смене типа услуги нормализуем зависимые поля даже для частичного PATCH.
    if (
      effectiveCategory !== currentCategory &&
      !Object.prototype.hasOwnProperty.call(req.body, "details")
    ) {
      const normalized = normalizeProviderServicePayload(
        { details: current.details || {} },
        effectiveCategory
      );
      push(`details = $${vals.length + 1}::jsonb`, JSON.stringify(normalized.details));
    }

    // 4) vehicle_model — можно менять и без category в body.
    //    Если эффективная категория не транспортная — обнуляем.
    if (
      Object.prototype.hasOwnProperty.call(req.body, "vehicle_model") ||
      effectiveCategory !== currentCategory
    ) {
      const vm = String(req.body.vehicle_model || current.vehicle_model || "").trim() || null;
      const vmToSave = isTransportCategory(effectiveCategory) ? vm : null;
      push(`vehicle_model = $${vals.length + 1}`, vmToSave);
    }

    if (!sets.length) {
      return res.json(current); // нечего менять
    }

    vals.push(id); // $n-1
    vals.push(providerId); // $n

    const upd = await pool.query(
      `UPDATE provider_services
          SET ${sets.join(", ")}, updated_at = NOW()
        WHERE id = $${vals.length - 1} AND provider_id = $${vals.length}
        RETURNING id, provider_id, category, title, price, currency, is_active, details, vehicle_model, created_at, updated_at`,
      vals
    );
    res.json(upd.rows[0]);
  } catch (err) {
    console.error("patchProviderService error:", err);
    if (err?.code === "23505" && err?.constraint === "ux_provider_services_business_identity") {
      return sendDuplicateProviderService(res, null);
    }
    res.status(500).json({ message: "Ошибка сервера" });
  }
};

// POST /api/providers/:providerId/services/bulk
const bulkCreateProviderServices = async (req, res) => {
  try {
    const providerId = Number(req.params.providerId);
    if (!Number.isFinite(providerId) || providerId !== req.user.id) {
      return res.status(403).json({ message: "Forbidden" });
    }
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!items.length) return res.json({ items: [] });

    const providerType = await getProviderType(providerId);
    if (!providerType) return res.status(404).json({ message: "Поставщик не найден" });

    const rows = [];
    const batchIdentities = new Set();
    for (const it of items) {
      const p = normalizeProviderServicePayload(it);
      if (!p.category) continue;
      if (!isProviderServiceCategoryAllowed(providerType, p.category)) {
        return sendInvalidProviderServiceCategory(res, providerType, p.category);
      }
      if(p.category.startsWith('author_')){const profile=(await pool.query('SELECT location,city_slugs FROM providers WHERE id=$1',[providerId])).rows[0]||{};const error=validateAuthorServiceProfile(profile,p.category,p.details);if(error)return res.status(400).json({code:'invalid_service_region',message:error});}
      const identity = providerServiceIdentity(p);
      const identityKey = Object.values(identity).join("\u001f");
      if (batchIdentities.has(identityKey)) return sendDuplicateProviderService(res, null);
      const duplicateId = await findProviderServiceDuplicate(providerId, p);
      if (duplicateId) return sendDuplicateProviderService(res, duplicateId);
      batchIdentities.add(identityKey);
      rows.push(p);
      if (rows.length >= 200) break; // защитимся от перегруза
    }
    if (!rows.length) return res.json({ items: [] });

    const values = [];
    const params = [];
    rows.forEach((r, i) => {
      const base = i * 8;
      params.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}::jsonb, $${base + 8})`
      );
      values.push(
        providerId,
        r.category,
        r.title,
        r.price,
        r.currency,
        r.is_active,
        JSON.stringify(r.details || {}),
        r.vehicle_model
      );
    });

    const q = await pool.query(
      `INSERT INTO provider_services
         (provider_id, category, title, price, currency, is_active, details, vehicle_model)
       VALUES ${params.join(",")}
       RETURNING id, provider_id, category, title, price, currency, is_active, details, vehicle_model, created_at, updated_at`,
      values
    );
    res.status(201).json({ items: q.rows });
  } catch (err) {
    console.error("bulkCreateProviderServices error:", err);
    if (err?.code === "23505" && err?.constraint === "ux_provider_services_business_identity") {
      return sendDuplicateProviderService(res, null);
    }
    res.status(500).json({ message: "Ошибка сервера" });
  }
};

// DELETE /api/providers/:providerId/services/:id
const deleteProviderService = async (req, res) => {
  try {
    const providerId = Number(req.params.providerId);
    const id = Number(req.params.id);
    if (!Number.isFinite(providerId) || providerId !== req.user.id) {
      return res.status(403).json({ message: "Forbidden" });
    }
    const del = await pool.query(
      `
      DELETE FROM provider_services
       WHERE id = $1
         AND provider_id = $2
       RETURNING id
      `,
      [id, providerId]
    );
    if (!del.rowCount) return res.status(404).json({ message: "Услуга не найдена" });
    res.json({ ok: true, deletedId: id });
  } catch (err) {
    console.error("deleteProviderService error:", err);
    res.status(500).json({ message: "Ошибка сервера" });
  }
};

// GET /api/providers/:providerId/services/deleted
const getProviderDeletedServices = async (req, res) => {
  try {
    const providerId = Number(req.params.providerId);
    if (!Number.isFinite(providerId) || providerId !== req.user.id) {
      return res.status(403).json({ message: "Forbidden" });
    }

    const q = await pool.query(
      `
      SELECT
        id, provider_id, title, description, category, price, currency,
        images, availability, details, status,
        created_at, updated_at,
        deleted_at, deleted_by
      FROM services
      WHERE provider_id = $1
        AND deleted_at IS NOT NULL
      ORDER BY deleted_at DESC
      LIMIT 200
      `,
      [providerId]
    );

    return res.json({ ok: true, items: q.rows });
  } catch (err) {
    console.error("getProviderDeletedServices error:", err);
    return res.status(500).json({ message: "Ошибка сервера" });
  }
};

// POST /api/providers/:providerId/services/:id/restore
const restoreProviderService = async (req, res) => {
  try {
    const providerId = Number(req.params.providerId);
    const id = Number(req.params.id);
    if (!Number.isFinite(providerId) || providerId !== req.user.id) {
      return res.status(403).json({ message: "Forbidden" });
    }

    const applied = await applyServiceLifecycleAction(pool, {
      providerId,
      serviceId: id,
      action: "restore_deleted",
    });

    await logProviderServiceAction({
      req,
      action: "provider_service_restored",
      providerId,
      serviceId: id,
      oldService: applied.before,
      newService: applied.service,
      meta: { restored_to: "draft", source: "provider_dashboard_nested_route" },
    });

    await logProviderFunnelEvent({
      source: "web_provider_dashboard",
      actorRole: "provider",
      actorId: providerId,
      providerId,
      serviceId: id,
      category: applied?.service?.category || applied?.before?.category || null,
      eventName: "wizard_saved_draft",
      status: "draft",
      meta: { restored_to_draft_funnel: true, route: "nested_provider_service_restore" },
    });

    return res.json(applied.service);
  } catch (err) {
    console.error("restoreProviderService error:", err);
    return res.status(err?.status || 500).json({
      message: err?.code || "Ошибка сервера",
      code: err?.code,
      blockers: err?.blockers,
    });
  }
};

// DELETE /api/providers/:providerId/services/:id/purge
const purgeProviderService = async (req, res) => {
  try {
    const providerId = Number(req.params.providerId || req.user.id);
    const id = Number(req.params.id);
    if (!Number.isFinite(providerId) || providerId !== req.user.id) {
      return res.status(403).json({ message: "Forbidden" });
    }

    const applied = await applyServiceLifecycleAction(pool, {
      providerId,
      serviceId: id,
      action: "purge",
    });

    await logProviderServiceAction({
      req,
      action: "provider_service_purged",
      providerId,
      serviceId: id,
      oldService: applied.before,
      newService: null,
      meta: { purged_by_provider: true },
    });

    await logProviderFunnelEvent({
      source: "web_provider_dashboard",
      actorRole: "provider",
      actorId: providerId,
      providerId,
      serviceId: id,
      category: applied?.before?.category || null,
      eventName: "purged",
      status: "purged",
      meta: { purged_by_provider_funnel: true, route: "nested_provider_service_purge" },
    });

    return res.json({ ok: true, purgedId: applied.purgedId });
  } catch (err) {
    console.error("purgeProviderService error:", err);
    return res.status(err?.status || 500).json({
      message: err?.code || "Ошибка сервера",
      code: err?.code,
      blockers: err?.blockers,
    });
  }
};

module.exports = {
  isExtendedCategory,
  registerProvider,
  loginProvider,
  getProviderProfile,
  updateProviderProfile,
  changeProviderPassword,
  addService,
  getServices,
  updateService,
  deleteService,
  restoreService,
  purgeService,
  serviceAction,
  updateServiceImagesOnly,
  getProviderPublicById,
  // календарь
  getBookedDates,
  getBlockedDates,
  saveBlockedDates,
  getCalendarPublic,
  // остальное
  getProviderStats,
  listProviderFavorites,
  toggleProviderFavorite,
  removeProviderFavorite,
  // provider_services (каскад)
  listProviderServices,
  createProviderService,
  patchProviderService,
  bulkCreateProviderServices,
  deleteProviderService,
  // public provider_services
  getProviderServicesPublic,
  // korzina for deleted services
  getProviderDeletedServices,
  restoreProviderService,
  purgeProviderService,
};

/* ===========================
 *  PUBLIC: SEARCH / AVAILABLE
 * =========================== */

// Категории для каскада (как в UI)
const GUIDE_CATS_PUBLIC = GUIDE_SERVICE_CATEGORIES;
const TRANSPORT_CATS_PUBLIC = TRANSPORT_SERVICE_CATEGORIES;
function catsForPublic(type) {
  const t = String(type || "").toLowerCase();
  if (t === "guide" || t === "gid") return GUIDE_CATS_PUBLIC;
  if (t === "transport") return [...new Set([...TRANSPORT_CATS_PUBLIC,...require('../utils/providerServiceCatalog').getAllowedProviderServiceCategories(t)])];
  if (['activity','media','restaurant','hotel'].includes(t)) return require('../utils/providerServiceCatalog').getAllowedProviderServiceCategories(t);
  return [...GUIDE_CATS_PUBLIC, ...TRANSPORT_CATS_PUBLIC];
}
function parsePublicQuery(qs = {}) {
  const type = String(qs.type || "").trim();
  const city = String(qs.city || qs.location || "").trim();
  const q = String(qs.q || "").trim();
  const language = String(qs.language || qs.lang || "").trim();
  const date = String(qs.date || "").trim();
  const start = String(qs.start || "").trim();
  const end = String(qs.end || "").trim();
  const limit = Math.min(Math.max(parseInt(qs.limit, 10) || 30, 1), 100);
  return { type, city, q, language, date, start, end, limit };
}
// Универсальный фильтр по p.languages (text | text[] | jsonb[])
function pushLangWhere(where, vals, lang) {
  if (!lang) return;
  vals.push(lang);
  const iLang = vals.length;
  where.push(`
    (
      (pg_typeof(p.languages)::text = 'text'
        AND LOWER(p.languages::text) = LOWER($${iLang}))
      OR
      EXISTS (
        SELECT 1
        FROM jsonb_array_elements_text(
               CASE
                 WHEN jsonb_typeof(to_jsonb(p.languages)) = 'array'
                   THEN to_jsonb(p.languages)
                 ELSE NULL::jsonb
               END
             ) AS lang(code)
        WHERE LOWER(lang.code) = LOWER($${iLang})
      )
    )
  `);
}

// SELECT из provider_services (каскад), затем join на providers и доп.фильтры
async function baseSearchFromServices({
  type,
  city,
  q,
  language,
  limit,
  date,
  start,
  end,
  viewer = null,
}) {
  const vals = [];
  const whereProv = [];

  let citySlug = null;
  if (city) {
    try {
      const slugs = await resolveCitySlugs(pool, [city]);
      citySlug = slugs?.[0] || null;
    } catch {}
  }

  const categories = catsForPublic(type);
  vals.push(categories);
  const iCats = 1;

  const svcCTE = `
    WITH svc AS (
      SELECT DISTINCT s.provider_id
      FROM provider_services s
      WHERE s.is_active = TRUE
        AND COALESCE( (s.details->>'netPrice')::numeric, s.price ) > 0
        AND s.category = ANY($${iCats})
    )
  `;

  if (q) {
    vals.push(`%${q}%`);
    const i = vals.length;
    const conditions = [`p.name ILIKE $${i}`, `p.email ILIKE $${i}`, `p.phone ILIKE $${i}`];
    // Only roles with access to supplier contacts may search by Telegram handle.
    if (["provider", "admin"].includes(String(viewer?.role || "").toLowerCase()) && /^@?[a-z0-9_]{5,32}$/i.test(q)) {
      vals.push(q.replace(/^@/, "").toLowerCase());
      conditions.push(`lower(regexp_replace(trim(p.social), '^(@|(https?://)?t[.]me/)', '', 'i')) = $${vals.length}`);
    }
    whereProv.push(`(${conditions.join(" OR ")})`);
  }

  pushLangWhere(whereProv, vals, language);

  if (citySlug) {
    vals.push(citySlug);
    const iSlug = vals.length;
    whereProv.push(`
      (
        EXISTS (
          SELECT 1
          FROM provider_services s2
          WHERE s2.provider_id = p.id
            AND LOWER(s2.details->>'city_slug') = LOWER($${iSlug})
        )
        OR EXISTS (
          SELECT 1
          FROM unnest(COALESCE(p.city_slugs, ARRAY[]::text[])) cs
          WHERE LOWER(cs) = LOWER($${iSlug})
        )
      )
    `);
  }

  let busyClause = "";
  if (date) {
    vals.push(date);
    const i = vals.length;
    busyClause = `
      AND NOT EXISTS (
        SELECT 1
        FROM bookings b
        JOIN booking_dates bd ON bd.booking_id = b.id
        WHERE b.provider_id = p.id
          AND b.status IN ('awaiting_payment','confirmed','active','accepted')
          AND bd.date = $${i}::date
      )
      AND NOT EXISTS (
        SELECT 1
        FROM provider_blocked_dates d
        WHERE d.provider_id = p.id
          AND d.date = $${i}::date
      )
    `;
  } else if (start && end) {
    vals.push(start);
    const is = vals.length;
    vals.push(end);
    const ie = vals.length;
    busyClause = `
      AND NOT EXISTS (
        SELECT 1
        FROM bookings b
        JOIN booking_dates bd ON bd.booking_id = b.id
        WHERE b.provider_id = p.id
          AND b.status IN ('awaiting_payment','confirmed','active','accepted')
          AND bd.date BETWEEN $${is}::date AND $${ie}::date
      )
      AND NOT EXISTS (
        SELECT 1
        FROM provider_blocked_dates d
        WHERE d.provider_id = p.id
          AND d.date BETWEEN $${is}::date AND $${ie}::date
      )
    `;
  }

  vals.push(Math.min(Math.max(Number(limit) || 30, 1), 100));
  const iLimit = vals.length;

  const sql = `
    ${svcCTE}
    SELECT
      p.id,
      p.name,
      p.type,
      p.location,
      p.city_slugs,
      p.phone,
      p.email,
      p.photo,
      p.languages,
      p.social AS telegram
    FROM providers p
    JOIN svc ON svc.provider_id = p.id
    ${whereProv.length ? "WHERE " + whereProv.join(" AND ") : ""}
    ${busyClause}
    ORDER BY p.name ASC
    LIMIT $${iLimit};
  `;

  const { rows } = await pool.query(sql, vals);

  const unlockedSet = await getUnlockedProviderIdSetForViewer(viewer);
  return rows.map((row) => applyProviderContactVisibility(row, viewer, unlockedSet));
}

// GET /api/providers/search
async function searchProvidersPublic(req, res) {
  try {
    const params = parsePublicQuery(req.query);
    const viewer = getOptionalUserFromReq(req);
    const items = await baseSearchFromServices({
      ...params,
      viewer,
    });
    res.json({ items });
  } catch (e) {
    console.error("GET /api/providers/search", e);
    res.status(500).json({ error: "Failed to search providers" });
  }
}

// GET /api/providers/available
async function availableProvidersPublic(req, res) {
  try {
    const params = parsePublicQuery(req.query);
    const viewer = getOptionalUserFromReq(req);

    if (!params.date && !(params.start && params.end)) {
      const items = await baseSearchFromServices({
        ...params,
        viewer,
      });
      return res.json({ items });
    }

    const items = await baseSearchFromServices({
      ...params,
      viewer,
    });
    res.json({ items });
  } catch (e) {
    console.error("GET /api/providers/available", e);
    res.status(500).json({ error: "Failed to get available providers" });
  }
}

// экспортируем публичные обработчики
module.exports.searchProvidersPublic = searchProvidersPublic;
module.exports.availableProvidersPublic = availableProvidersPublic;
