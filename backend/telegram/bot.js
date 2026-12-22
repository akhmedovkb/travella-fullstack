const { activityPrompt, activityKeyboard } = require("../utils/telegramActivityStep");
const { formatTelegramExpiration } = require("../utils/telegramDateDisplay");
const { serviceButtonVersion } = require("../utils/telegramServiceActionGuard");
const { correctionCounts } = require("../utils/telegramCorrectionService");
const { replyProviderProfile } = require("../utils/telegramProviderProfile");
// backend/telegram/bot.js
const { normalizeRefusedFlightDetails } = require("../utils/flightDetailsNormalizer");
require("dotenv").config();

const { Telegraf, session, Markup } = require("telegraf");
const axiosBase = require("axios");
const {
  parseDateFlexible,
  isServiceActual,
  normalizeDateTimeInput: normalizeDateTimeInputHelper,
} = require("./helpers/serviceActual");
const { buildSvcActualKeyboard } = require("./keyboards/serviceActual");
const { handleServiceActualCallback } = require("./handlers/serviceActualHandler");
const { buildServiceMessage } = require("../utils/telegramServiceCard");
const { telegramActivityMiddleware } = require("../utils/activityLogger");
const { sanitizeTelegramText, sanitizeTelegramMethodArgs } = require("../utils/telegramText");
const { getDraftProgress } = require("../utils/serviceFieldMatrix");
const {
  SERVICE_FIELD_OPTIONS,
  findOptionByCode,
  normalizeOptionValue,
} = require("../utils/serviceFieldOptions");
const { getServiceUrgency } = require("../utils/serviceUrgency");
const {
  getServiceWizardSteps,
  getNextWizardStep,
  getPreviousWizardStep,
  getEditWizardSteps,
  getNextEditWizardStep,
  isOptionalWizardStep,
  isWizardStep,
} = require("../utils/serviceWizardEngine");
const { getServiceDisplayTitle: getCanonicalServiceDisplayTitle } = require("../utils/serviceDisplay");
const { getContactUnlockSettings } = require("../utils/contactUnlockSettings");
const {
  isClickConfigured,
  normalizePhone: normalizeClickPhone,
  createClickOrderAndInvoice,
} = require("../utils/clickMerchant");
const {
  createProviderSupportDonationOrder,
  getProviderSupportSettings,
} = require("../controllers/providerSupportController");
const {
  resolveProviderByTelegramActorId,
  ProviderTelegramResolutionError,
} = require("../utils/providerTelegramResolver");
const { verifyProviderTelegramLinkPayload } = require("../utils/providerTelegramLink");
const { isRegistrationCallbackData } = require("../utils/telegramRegistration");
const { respondToSupplierServiceOrder, beginSupplierServiceOrderReply, consumeSupplierServiceOrderReply, consumeSupplierServiceOrderAttachment } = require("../utils/tourServiceOrderResponse");
const {
  getEnrollmentWithLesson,
  setEnrollmentStatus,
  snoozeEnrollment,
  restartEnrollment,
  completeCurrentLesson,
  formatLesson,
  lessonKeyboard,
} = require("../services/telegramLearningService");
const {
  createTicket,
  listTickets,
  getPreferences,
  togglePreference,
  logEvent: logTelegramOperationEvent,
  getAdminSummary,
  updateTicketStatus,
  addTicketMessage,
  getTicket: getTelegramSupportTicket,
  resolveActor: resolveTelegramOperationActor,
} = require("../services/telegramOperationsService");

/* ===================== CONFIG ===================== */
const OFFER_VERSION = process.env.OFFER_VERSION || "v1.0";
const CALLBACK_SECRET = (process.env.TG_CALLBACK_SECRET || "").trim();
// TTL подписи кнопок (сек)
const CALLBACK_TTL_SEC = Number(process.env.TG_CALLBACK_TTL_SEC || 180); // 15 минут
const CLIENT_TOKEN = process.env.TELEGRAM_CLIENT_BOT_TOKEN || "";
if (!CLIENT_TOKEN) {
  throw new Error(
    "TELEGRAM_CLIENT_BOT_TOKEN is required for backend/telegram/bot.js"
  );
}
const BOT_TOKEN = CLIENT_TOKEN;

// Username бота (без @). Нужен для стабильных ссылок в inline.
const BOT_USERNAME = (process.env.TELEGRAM_BOT_USERNAME || "")
  .replace(/^@/, "")
  .trim();

// Шаблон ссылки на карточку услуги на сайте.
const SERVICE_URL_TEMPLATE = (
  process.env.SERVICE_URL_TEMPLATE || "{SITE_URL}?service={id}"
).trim();

// Публичный URL Travella для кнопок "Подробнее"
const SITE_URL = (
  process.env.SITE_PUBLIC_URL ||
  process.env.SITE_URL ||
  "https://travella.uz"
).replace(/\/+$/, "");

// ⚠️ Плейсхолдер НЕ форсим — лучше article без thumb_url, чем 404 -> "Не найдено"
const INLINE_PLACEHOLDER_THUMB = "";

function buildPaymeGuideUrlForTelegram(payUrl, options = {}) {
  const url = String(payUrl || "").trim();
  if (!url) return "";

  const params = new URLSearchParams();
  params.set("pay_url", url);
  if (options.purpose) params.set("purpose", String(options.purpose));
  if (options.amount != null && options.amount !== "") params.set("amount", String(options.amount));
  if (options.orderId != null && options.orderId !== "") params.set("order_id", String(options.orderId));
  if (options.serviceId != null && options.serviceId !== "") params.set("service_id", String(options.serviceId));

  return `${SITE_URL}/payme/guide?${params.toString()}`;
}

const PAYME_CARD_ONLY_HINT =
  "⚠️ <b>Важно перед оплатой Payme</b>\n\n" +
  "На странице Payme вводите только:\n" +
  "💳 номер карты\n" +
  "📅 срок действия карты\n\n" +
  "<b>Не вводите телефон для авторизации Payme.</b> Это необязательно для оплаты картой и может задержать SMS/оплату.";

// Кому отправлять "быстрые запросы" из бота
const MANAGER_CHAT_ID = process.env.TELEGRAM_MANAGER_CHAT_ID || "";

function getContactOperator(index) {
  const i = Number(index) || 1;
  const name = (
    process.env[`CONTACT_OPERATOR_${i}_NAME`] ||
    process.env[`TELEGRAM_CONTACT_OPERATOR_${i}_NAME`] ||
    process.env[`TELEGRAM_OPERATOR_${i}_NAME`] ||
    `Оператор ${i}`
  ).trim();
  const chatId = (
    process.env[`CONTACT_OPERATOR_${i}_CHAT_ID`] ||
    process.env[`TELEGRAM_CONTACT_OPERATOR_${i}_CHAT_ID`] ||
    process.env[`TELEGRAM_OPERATOR_${i}_CHAT_ID`] ||
    MANAGER_CHAT_ID ||
    ""
  ).trim();
  const url = (
    process.env[`CONTACT_OPERATOR_${i}_URL`] ||
    process.env[`TELEGRAM_CONTACT_OPERATOR_${i}_URL`] ||
    process.env[`TELEGRAM_OPERATOR_${i}_URL`] ||
    ""
  ).trim();

  return { index: i, name, chatId, url };
}

function getContactOperators() {
  return [getContactOperator(3)];
}

// Куда админ может публиковать public-safe карточки напрямую ботом.
// Важно: бот должен быть администратором этого канала/группы.
const PUBLIC_CHANNEL_CHAT_ID_RAW = (
  process.env.TELEGRAM_PUBLIC_CHANNEL_ID ||
  process.env.TG_PUBLIC_CHANNEL_ID ||
  process.env.TELEGRAM_ANNOUNCE_CHANNEL_ID ||
  process.env.TELEGRAM_CHANNEL_ID ||
  ""
).trim();

function normalizeTelegramPublishChatId(value) {
  let raw = String(value || "").trim();
  if (!raw) return "";

  // Разрешаем вставлять ссылку вида https://t.me/channel или t.me/channel
  raw = raw
    .replace(/^https?:\/\/t\.me\//i, "@")
    .replace(/^t\.me\//i, "@")
    .replace(/\?.*$/, "")
    .replace(/\/.*$/, "")
    .trim();

  if (!raw) return "";

  // Публичный username канала/группы.
  if (raw.startsWith("@")) return raw;

  // Уже готовый Bot API id канала/супергруппы.
  if (/^-100\d+$/.test(raw)) return raw;

  // Обычные отрицательные chat_id тоже оставляем как есть.
  if (/^-\d+$/.test(raw)) return raw;

  // В Telegram Desktop в профиле канала показывается id без -100.
  // Bot API принимает такой канал только как -100<id>.
  if (/^\d+$/.test(raw)) return `-100${raw}`;

  return raw;
}

const PUBLIC_CHANNEL_CHAT_ID = normalizeTelegramPublishChatId(PUBLIC_CHANNEL_CHAT_ID_RAW);

function isTelegramAdminUserId(userId) {
  const id = String(userId || "").trim();
  if (!id) return false;
  const ids = new Set(
    String(process.env.TELEGRAM_ADMIN_CHAT_IDS || "")
      .split(/[\s,;]+/)
      .map((x) => x.trim())
      .filter(Boolean)
  );
  if (MANAGER_CHAT_ID) ids.add(String(MANAGER_CHAT_ID));
  return ids.has(id);
}

// Валюта отображения цены
const PRICE_CURRENCY = (process.env.PRICE_CURRENCY || "USD").trim();

// Для /tour_123 и inline-поиска — работаем с отказными категориями
const { REFUSED_CATEGORIES, PROOF_REQUIRED_CATEGORIES } = require("../utils/serviceCategories");
const { buildRefusedQuality, formatQualityText } = require("../utils/refusedQuality");
const { logProviderFunnelEvent } = require("../utils/providerFunnel");

const API_BASE = (
  process.env.API_BASE_URL ||
  process.env.SITE_API_URL ||
  "http://localhost:8080"
).replace(/\/+$/, "");

// Публичная база для отдачи картинок (если API проксируется через домен)
const API_PUBLIC_BASE = (
  process.env.API_PUBLIC_URL ||
  process.env.SITE_API_PUBLIC_URL ||
  process.env.API_BASE_PUBLIC_URL ||
  process.env.SITE_API_URL ||
  SITE_URL
).replace(/\/+$/, "");

// ✅ ВАЖНО для Telegram inline-картинок:
// Используем прямой публичный backend (Railway), НЕ сайт (travella.uz), чтобы не было редиректов/прокси.
const TG_IMAGE_BASE = (
  process.env.TG_IMAGE_BASE ||            // <-- добавим в env (Railway URL)
  process.env.API_PUBLIC_URL ||           // если уже задано, тоже ок
  process.env.SITE_API_PUBLIC_URL ||
  process.env.API_BASE_PUBLIC_URL ||
  API_BASE                                // fallback
).replace(/\/+$/, "");

console.log("=== BOT.JS LOADED ===");
console.log("[tg-bot] Using TELEGRAM_CLIENT_BOT_TOKEN (polling)");
console.log("[tg-bot] API_BASE =", API_BASE);
console.log("[tg-bot] API_PUBLIC_BASE =", API_PUBLIC_BASE || "(not set)");
console.log("[tg-bot] TG_IMAGE_BASE =", TG_IMAGE_BASE || "(not set)");
console.log("[tg-bot] SITE_URL =", SITE_URL);
console.log("[tg-bot] BOT_USERNAME =", BOT_USERNAME || "(not set)");
console.log("[tg-bot] SERVICE_URL_TEMPLATE =", SERVICE_URL_TEMPLATE);
console.log(
  "[tg-bot] MANAGER_CHAT_ID =",
  MANAGER_CHAT_ID ? MANAGER_CHAT_ID : "(not set)"
);
console.log(
  "[tg-bot] PUBLIC_CHANNEL_CHAT_ID =",
  PUBLIC_CHANNEL_CHAT_ID ? PUBLIC_CHANNEL_CHAT_ID : "(not set)",
  PUBLIC_CHANNEL_CHAT_ID_RAW && PUBLIC_CHANNEL_CHAT_ID_RAW !== PUBLIC_CHANNEL_CHAT_ID
    ? `(raw: ${PUBLIC_CHANNEL_CHAT_ID_RAW})`
    : ""
);
console.log("[tg-bot] PRICE_CURRENCY =", PRICE_CURRENCY);

// =====================
// HMAC SIGN / VERIFY
// =====================

function signUnlockPayload({ serviceId, clientId, ts }) {
  const payload = `${serviceId}:${clientId}:${ts}`;
  return crypto
    .createHmac("sha256", HMAC_SECRET)
    .update(payload)
    .digest("hex")
    .slice(0, 16); // короткая подпись
}

function verifyUnlockPayload({ serviceId, clientId, ts, sig }) {
  if (!sig) return false;

  // TTL защита
  const now = Date.now();
  if (Math.abs(now - Number(ts)) > HMAC_TTL_MS) {
    return false;
  }

  const expected = signUnlockPayload({ serviceId, clientId, ts });

  try {
    return crypto.timingSafeEqual(
      Buffer.from(expected),
      Buffer.from(sig)
    );
  } catch {
    return false;
  }
}

/* ===================== PROCESS HARD SHIELD ===================== */
process.on("unhandledRejection", (reason) => {
  console.error("[tg-bot] UNHANDLED REJECTION:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("[tg-bot] UNCAUGHT EXCEPTION:", err);
});

/* ===================== AXIOS ===================== */

const axios = axiosBase.create({
  baseURL: API_BASE,
  timeout: 10000,
});

function guessMimeByPath(path) {
  const p = String(path || "").toLowerCase();
  if (p.endsWith(".png")) return "image/png";
  if (p.endsWith(".webp")) return "image/webp";
  if (p.endsWith(".gif")) return "image/gif";
  return "image/jpeg";
}

async function tgFileIdToDataUrlForProof(fileId) {
  if (!fileId) return null;

  const link = await bot.telegram.getFileLink(fileId);
  const url = String(link || "").trim();
  if (!url) return null;

  const r = await axiosBase.get(url, {
    responseType: "arraybuffer",
    timeout: 15000,
  });

  const buf = Buffer.from(r.data);
  const MAX = 6 * 1024 * 1024; // 6MB
  if (!buf.length || buf.length > MAX) return null;

  let pathname = "";
  try {
    pathname = new URL(url).pathname || "";
  } catch {
    pathname = "";
  }

  const mime = guessMimeByPath(pathname);
  return `data:${mime};base64,${buf.toString("base64")}`;
}

/* ===================== PG ADVISORY LOCK (ANTI DOUBLE SPEND) ===================== */

async function withServiceLock(pool, clientId, serviceId, fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // BANK-GRADE: advisory lock на пару (clientId, serviceId) в ЭТОЙ же транзакции
    // Лучше использовать hashtext (меньше риска переполнений)
    await client.query(
      `SELECT pg_advisory_xact_lock(hashtext($1))`,
      [`unlock:${Number(clientId)}:${Number(serviceId)}`]
    );

    const res = await fn(client);

    await client.query("COMMIT");
    return res;
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch {}
    throw e;
  } finally {
    client.release();
  }
}

/* ===================== CONTACT UNLOCK (per service) ===================== */

// Legacy fallback из env. Реальная цена открытия контактов берётся из БД через contact_unlock_settings.
const CONTACT_UNLOCK_PRICE = Number(process.env.CONTACT_UNLOCK_PRICE || "10000");

// =========================
// Telegram Payments (top-up inside bot)
// =========================
// Set provider token via @BotFather → Payments.
// Example env: TELEGRAM_PAYMENTS_PROVIDER_TOKEN=12345:TEST:...
const PAYMENTS_PROVIDER_TOKEN =
  process.env.TELEGRAM_PAYMENTS_PROVIDER_TOKEN ||
  process.env.TG_PAYMENTS_TOKEN ||
  process.env.PAYMENTS_PROVIDER_TOKEN ||
  "";
const PAYMENTS_CURRENCY = String(process.env.TELEGRAM_PAYMENTS_CURRENCY || "UZS");
const CLICK_TELEGRAM_PAYMENTS_ENABLED = String(process.env.CLICK_TELEGRAM_PAYMENTS_ENABLED || "1") !== "0";
function shouldUseClickTelegramPayments() {
  return CLICK_TELEGRAM_PAYMENTS_ENABLED && isClickConfigured();
}
const TOPUP_AMOUNTS = [10000, 50000, 100000];
function currencyMinorFactor(ccy) {
  const c = String(ccy || "").toUpperCase().trim();
  if (c === "UZS") return 100;
  if (c === "RUB") return 100;
  if (c === "USD") return 100;
  if (c === "EUR") return 100;
  return 1;
}
function tiyinToSum(x) {
  const n = Number(x || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.trunc(n / 100);
}
function buildPaymeCheckoutUrl({ merchantId, checkoutBase, orderId, amountTiyin, lang, callbackUrl }) {
  const parts = [
    `m=${merchantId}`,
    `ac.order_id=${orderId}`,
    `a=${amountTiyin}`, // в тийинах :contentReference[oaicite:5]{index=5}
    `l=${lang || "ru"}`,
  ];
  if (callbackUrl) parts.push(`c=${callbackUrl}`);
  const params = parts.join(";");
  const b64 = Buffer.from(params, "utf8").toString("base64");
  return `${checkoutBase.replace(/\/+$/, "")}/${b64}`;
}

// Создаём таблицы (на всякий случай), но SQL миграцию всё равно лучше прогнать отдельно
let _unlockTablesReady = false;

async function ensureUnlockTables(pool) {
  if (!pool || _unlockTablesReady) return;

  try {
    // 1) баланс клиента
    await pool.query(`
      ALTER TABLE clients
        ADD COLUMN IF NOT EXISTS contact_balance INTEGER NOT NULL DEFAULT 0;
    `);

    // 2) таблица unlock (у тебя уже была)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS client_service_contact_unlocks (
        id BIGSERIAL PRIMARY KEY,
        client_id BIGINT NOT NULL,
        service_id BIGINT NOT NULL,
        price_charged INTEGER DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (client_id, service_id)
      );
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_cs_unlocks_client
      ON client_service_contact_unlocks(client_id);
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_cs_unlocks_service
      ON client_service_contact_unlocks(service_id);
    `);

    // 3) ledger таблица (если уже есть — просто ничего не сделает)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS contact_balance_ledger (
        id BIGSERIAL PRIMARY KEY,
        client_id BIGINT NOT NULL,
        amount INTEGER NOT NULL,
        reason TEXT NOT NULL,
        service_id BIGINT,
        source TEXT,
        meta JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_contact_ledger_client
      ON contact_balance_ledger(client_id);
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_contact_ledger_service
      ON contact_balance_ledger(service_id);
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_contact_ledger_reason
      ON contact_balance_ledger(reason);
    `);

    // ✅ ВАЖНО: bank-grade идемпотентность списания unlock
    // один unlock = одно списание (client_id, service_id, reason='unlock_contacts')
    await pool.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS ux_contact_ledger_unlock_once
      ON contact_balance_ledger (client_id, service_id, reason)
      WHERE reason = 'unlock_contacts';
    `);

    _unlockTablesReady = true;
  } catch (e) {
    console.error("[tg-bot] ensureUnlockTables error:", e?.message || e);
    _unlockTablesReady = false;
  }
}

// найти client по telegram_chat_id
async function getClientRowByChatId(pool, chatId) {
  if (!pool) return null;

  const cid = Number(chatId);
  if (!Number.isFinite(cid) || cid <= 0) return null;

  try {
    // 1) client id
    const r = await pool.query(
      `SELECT id
         FROM clients
        WHERE telegram_chat_id = $1
        LIMIT 1`,
      [cid]
    );
    const row = r.rows?.[0] || null;
    if (!row?.id) return null;

    return { id: Number(row.id) };
  } catch (e) {
    console.error("[tg-bot] getClientRowByChatId error:", e?.message || e);
    return null;
  }
}

/* ===================== BALANCE (UNIFIED READS) ===================== */

const _tgBalanceCache = { cols: new Map() };

async function getRelationColumns(pool, relName, schema = "public") {
  const key = `${schema}.${relName}`;
  if (_tgBalanceCache.cols.has(key)) return _tgBalanceCache.cols.get(key);

  const { rows } = await pool.query(
    `
    SELECT column_name
      FROM information_schema.columns
     WHERE table_schema = $1
       AND table_name = $2
  `,
    [schema, relName]
  );
  const set = new Set((rows || []).map((r) => r.column_name));
  _tgBalanceCache.cols.set(key, set);
  return set;
}

async function hasRelation(pool, relName, schema = "public") {
  try {
    // tables
    const t = await pool.query(
      `
      SELECT 1
        FROM information_schema.tables
       WHERE table_schema = $1
         AND table_name = $2
       LIMIT 1
    `,
      [schema, relName]
    );
    if (t.rows?.length) return true;

    // views
    const v = await pool.query(
      `
      SELECT 1
        FROM information_schema.views
       WHERE table_schema = $1
         AND table_name = $2
       LIMIT 1
    `,
      [schema, relName]
    );
    return !!v.rows?.length;
  } catch {
    return false;
  }
}

function toNum(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
}

async function getClientBalanceUnified(pool, clientId) {
  const r = await pool.query(
    `SELECT COALESCE(SUM(amount),0) AS bal
       FROM contact_balance_ledger
      WHERE client_id = $1`,
    [Number(clientId)]
  );
  return toNum(r.rows?.[0]?.bal);
}

async function getLastBalanceOpsUnified(pool, clientId, limit = 5) {
  const hasView = await hasRelation(pool, "v_client_balance_ledger_all");
  if (hasView) {
    const cols = await getRelationColumns(pool, "v_client_balance_ledger_all").catch(() => new Set());
    const hasServiceId = cols.has("service_id");
    const hasReason = cols.has("reason");
    const hasSource = cols.has("source");
    const hasCreatedAt = cols.has("created_at");
    const hasId = cols.has("id");

    const sel = [
      hasId ? "id" : "NULL::bigint AS id",
      "client_id",
      "amount",
      hasReason ? "reason" : "NULL::text AS reason",
      hasServiceId ? "service_id" : "NULL::bigint AS service_id",
      hasSource ? "source" : "NULL::text AS source",
      hasCreatedAt ? "created_at" : "now() AS created_at",
    ].join(", ");

    const order = `${hasCreatedAt ? "created_at" : "1"} DESC, ${hasId ? "id" : "1"} DESC`;

    const r = await pool.query(
      `
      SELECT ${sel}
        FROM v_client_balance_ledger_all
       WHERE client_id = $1
       ORDER BY ${order}
       LIMIT $2
      `,
      [Number(clientId), Math.max(1, Math.min(25, Number(limit) || 5))]
    );
    return r.rows || [];
  }

  // fallback
  const r = await pool.query(
    `
    SELECT id, client_id, amount, reason, service_id, source, created_at
      FROM contact_balance_ledger
     WHERE client_id = $1
     ORDER BY created_at DESC, id DESC
     LIMIT $2
    `,
    [Number(clientId), Math.max(1, Math.min(25, Number(limit) || 5))]
  );
  return r.rows || [];
}

// транзакция: если уже unlocked — не списываем повторно
async function unlockContactsForService(db, { clientId, serviceId, price }) {
  const safePrice = Math.abs(Number(price) || 0);

  // 1. lock клиента
  await db.query(`SELECT id FROM clients WHERE id=$1 FOR UPDATE`, [clientId]);

  // 2. уже открыт?
  const existing = await db.query(
    `
    SELECT id
    FROM client_service_contact_unlocks
    WHERE client_id=$1 AND service_id=$2
    LIMIT 1
    `,
    [clientId, serviceId]
  );

  if (existing.rows.length) {
    const balance = await getClientBalanceUnified(db, clientId);
  
    return {
      ok: true,
      already: true,
      balance: Number(balance || 0),
    };
  }

  // 3. баланс через ledger
  const balance = Number(await getClientBalanceUnified(db, clientId) || 0);

  if (balance < safePrice) {
    return {
      ok: false,
      reason: "no_balance",
      balance,
      need: safePrice,
    };
  }

  // 4. фиксируем unlock
  await db.query(
    `
    INSERT INTO client_service_contact_unlocks
      (client_id, service_id, price_charged, source)
    VALUES ($1,$2,$3,'telegram')
    ON CONFLICT DO NOTHING
    `,
    [clientId, serviceId, safePrice]
  );

  // 5. списание через ledger
  await db.query(
    `
    INSERT INTO contact_balance_ledger
      (client_id, amount, reason, service_id, source, meta)
    VALUES ($1,$2,'unlock_contact',$3,'telegram',$4::jsonb)
    `,
    [
      clientId,
      -safePrice,
      serviceId,
      JSON.stringify({ service_id: serviceId }),
    ]
  );

  const newBal = await getClientBalanceUnified(db, clientId);

  return {
    ok: true,
    already: false,
    charged: safePrice,
    balance: Number(newBal || 0),
  };
}

// ===================== CONTACT BALANCE (top-up) =====================
// Credit/debit contact balance via the canonical ledger table used by admin UI.
async function addContactBalanceLedgerTx(db, {
  clientId,
  amount,
  reason,
  serviceId = null,
  source = "bot",
  meta = {},
}) {
  const cid = Number(clientId);
  const amt = Number(amount);
  if (!Number.isFinite(cid) || cid <= 0) throw new Error("bad clientId");
  if (!Number.isFinite(amt) || amt === 0) throw new Error("bad amount");

  const r1 = await db.query(
    `INSERT INTO contact_balance_ledger (client_id, amount, reason, service_id, source, meta)
     VALUES ($1,$2,$3,$4,$5,$6)
     RETURNING id`,
    [cid, Math.trunc(amt), String(reason || "bot"), serviceId, String(source || "bot"), meta || {}]
  );

  const r2 = await db.query(
    `SELECT COALESCE(SUM(amount),0) AS balance
       FROM contact_balance_ledger
      WHERE client_id = $1`,
    [cid]
  );

  return {
    ledger_id: r1.rows?.[0]?.id,
    balance: Number(r2.rows?.[0]?.balance || 0),
  };
}

// проверить: клиент уже открыл контакты по этой услуге?
async function isContactsUnlocked(pool, { clientId, serviceId }) {
  if (!pool) return false;
  await ensureUnlockTables(pool);

  const cid = Number(clientId);
  const sid = Number(serviceId);
  if (!Number.isFinite(cid) || cid <= 0 || !Number.isFinite(sid) || sid <= 0) return false;

  try {
    const r = await pool.query(
      `SELECT 1
         FROM client_service_contact_unlocks
        WHERE client_id=$1 AND service_id=$2
        LIMIT 1`,
      [cid, sid]
    );
    return !!r.rowCount;
  } catch (e) {
    console.error("[tg-bot] isContactsUnlocked error:", e?.message || e);
    return false;
  }
}

// для inline: получить множество service_id, которые уже unlocked
async function getUnlockedServiceIdSet(pool, { clientId, serviceIds }) {
  const out = new Set();
  if (!pool) return out;
  await ensureUnlockTables(pool);

  const cid = Number(clientId);
  const ids = (serviceIds || [])
    .map((x) => Number(x))
    .filter((n) => Number.isFinite(n) && n > 0);

  if (!Number.isFinite(cid) || cid <= 0 || !ids.length) return out;

  try {
    const r = await pool.query(
      `SELECT service_id
         FROM client_service_contact_unlocks
        WHERE client_id=$1 AND service_id = ANY($2::bigint[])`,
      [cid, ids]
    );
    for (const row of r.rows || []) {
      const sid = Number(row.service_id);
      if (Number.isFinite(sid)) out.add(sid);
    }
  } catch (e) {
    console.error("[tg-bot] getUnlockedServiceIdSet error:", e?.message || e);
  }
  return out;
}

/* ===================== UNLOCK HELPERS (UI gating) ===================== */

/* ===================== ENTERPRISE SAFE HELPERS ===================== */

// безопасный answerCbQuery
async function safeCb(ctx, text, alert = false) {
  try {
    await ctx.answerCbQuery(text, { show_alert: alert });
  } catch {}
}

// проверка принятия оферты
async function ensureOfferAccepted(chatId) {
  const q = await pool.query(
    `SELECT 1
       FROM user_offer_accepts
      WHERE user_role = 'client'
        AND user_id = $1
        AND offer_version = $2
      LIMIT 1`,
    [chatId, OFFER_VERSION]
  );
  return q.rowCount > 0;
}

// показать оферту
function cbNowSec() {
  return Math.floor(Date.now() / 1000);
}

/* ===================== SIGNED CALLBACK DATA (HMAC) ===================== */
const crypto = require("crypto");

const TG_CALLBACK_SECRET = String(process.env.TG_CALLBACK_SECRET || "").trim();
const TG_CALLBACK_TTL_SEC = Number(process.env.TG_CALLBACK_TTL_SEC || "900"); // 15 минут

function cbNowSec() {
  return Math.floor(Date.now() / 1000);
}

function signUnlock({ action, chatId, serviceId, ts }) {
  const base = `${action}|${chatId}|${serviceId}|${ts}`;
  const secret = TG_CALLBACK_SECRET;
  return crypto.createHmac("sha256", secret).update(base).digest("hex").slice(0, 12);
}

/**
 * u:<serviceId>:<chatId>:<ts>:<sig>
 */
function buildUnlockCbData(chatId, serviceId) {
  const ts = Math.floor(Date.now() / 1000);

  const sig = signUnlock({
    action: "u",
    chatId: Number(chatId),
    serviceId: Number(serviceId),
    ts,
  });

  return `u:${serviceId}:${chatId}:${ts}:${sig}`;
}

/**
 * verifyUnlockCbData принимает ОБЪЕКТ (как ты вызываешь сейчас)
 */
function verifyUnlockCbData(a, b, c, d) {
  let chatId, serviceId, ts, sig;

  if (a && typeof a === "object") {
    chatId = a.chatId;
    serviceId = a.serviceId;
    ts = a.ts;
    sig = a.sig;
  } else {
    chatId = a;
    serviceId = b;
    ts = c;
    sig = d;
  }

  if (!TG_CALLBACK_SECRET) {
    console.error("[tg-bot] TG_CALLBACK_SECRET is empty");
    return { ok: false, reason: "no_secret" };
  }

  const now = cbNowSec();
  const t = Number(ts);
  if (!Number.isFinite(t)) return { ok: false, reason: "bad_ts" };

  // ✅ защита от будущего времени
  if (t > now + 30) return { ok: false, reason: "future_ts" };

  if (Math.abs(now - t) > TG_CALLBACK_TTL_SEC) return { ok: false, reason: "expired" };

  const cid = Number(chatId);
  const sid = Number(serviceId);
  if (!Number.isFinite(cid) || cid <= 0) return { ok: false, reason: "bad_chat" };
  if (!Number.isFinite(sid) || sid <= 0) return { ok: false, reason: "bad_service" };

  // signUnlock в этом файле уже возвращает первые 12 hex
  const expected = signUnlock({ action: "u", chatId: cid, serviceId: sid, ts: t });

  const sigStr = String(sig || "").trim().toLowerCase();
  // допускаем старые форматы (например 24 hex), сравниваем только первые 12
  if (!/^[a-f0-9]{12}$/.test(sigStr)) return { ok: false, reason: "bad_sig" };

  const exp = Buffer.from(String(expected), "utf8");
  const got = Buffer.from(sigStr.slice(0, 12), "utf8");
  if (exp.length !== got.length) return { ok: false, reason: "bad_sig" };

  try {
    if (!crypto.timingSafeEqual(exp, got)) return { ok: false, reason: "bad_sig" };
  } catch {
    return { ok: false, reason: "bad_sig" };
  }

  return { ok: true };
}
// ===================== OFFER GATE (BANK++) =====================

// использовать тот же секрет, что и для unlock (или отдельный)
const TG_OFFER_SECRET = TG_CALLBACK_SECRET; // можно вынести отдельным env при желании
const TG_OFFER_TTL_SEC = TG_CALLBACK_TTL_SEC; // TTL как у unlock

function signOfferAccept({ action, chatId, serviceId, ts }) {
  // action = "oa"
  const payload = `${action}:${chatId}:${serviceId}:${ts}`;
  return crypto.createHmac("sha256", String(TG_OFFER_SECRET)).update(payload).digest("hex");
}

function buildOfferAcceptCbData(chatId, serviceId) {
  const ts = cbNowSec();

  const fullSig = signOfferAccept({
    action: "oa",
    chatId: Number(chatId),
    serviceId: Number(serviceId),
    ts,
  });

  // BANK: режем подпись до 12 байт (24 hex символа)
  const shortSig = String(fullSig).slice(0, 24);

  return `oa:${serviceId}:${ts}:${shortSig}`;
}

function verifyOfferAcceptCbData(a, b, c, d, e) {
  // поддержка: verifyOfferAcceptCbData({chatId, serviceId, ts, sig})
  // или verifyOfferAcceptCbData(chatId, serviceId, ts, sig)
  let chatId, serviceId, ts, sig;

  if (a && typeof a === "object") {
    chatId = a.chatId;
    serviceId = a.serviceId;
    ts = a.ts;
    sig = a.sig;
  } else {
    chatId = a;
    serviceId = b;
    ts = c;
    sig = d;
  }

  if (!TG_OFFER_SECRET) {
    console.error("[tg-bot] TG_OFFER_SECRET is empty");
    return { ok: false, reason: "no_secret" };
  }

  const now = cbNowSec();
  const t = Number(ts);
  if (!Number.isFinite(t)) return { ok: false, reason: "bad_ts" };
  if (t > now + 30) return { ok: false, reason: "future_ts" };
  if (Math.abs(now - t) > TG_OFFER_TTL_SEC) return { ok: false, reason: "expired" };

  const cid = Number(chatId);
  const sid = Number(serviceId);
  if (!Number.isFinite(cid) || cid <= 0) return { ok: false, reason: "bad_chat" };
  if (!Number.isFinite(sid) || sid <= 0) return { ok: false, reason: "bad_service" };

  const expectedFull = signOfferAccept({ action: "oa", chatId: cid, serviceId: sid, ts: t });
  
  // мы кладём 24 hex в callback_data → значит и expected режем до 24
  const expected = String(expectedFull).slice(0, 24);
  
  const sigStr = String(sig || "").trim().toLowerCase();
  if (!/^[a-f0-9]{24}$/.test(sigStr)) return { ok: false, reason: "bad_sig" };
  
  const exp = Buffer.from(expected, "utf8");
  const got = Buffer.from(sigStr, "utf8");
  
  try {
    if (!crypto.timingSafeEqual(exp, got)) return { ok: false, reason: "bad_sig" };
  } catch {
    return { ok: false, reason: "bad_sig" };
  }
  
  return { ok: true };

  try {
    if (!crypto.timingSafeEqual(exp, got)) return { ok: false, reason: "bad_sig" };
  } catch {
    return { ok: false, reason: "bad_sig" };
  }

  return { ok: true };
}

/**
 * Универсальный подписанный callback_data для действий типа "o" (offer)
 * Формат: o:<serviceId>:<ts>:<sig>
 * ВАЖНО: verifyCbData(...) у тебя уже ждёт именно этот формат.
 */
function buildCbData(ctx, action, serviceId) {
  const chatId = ctx?.from?.id;
  const sid = Number(serviceId);
  if (!chatId || !Number.isFinite(sid) || sid <= 0) {
    // fallback без падения — но лучше не использовать
    return `${action}:${sid}:0:0`;
  }

  const ts = cbNowSec(); // сек
  const sig = signUnlock({
    action: String(action || "").trim(),
    chatId: Number(chatId),
    serviceId: sid,
    ts: Number(ts),
  });

  return `${String(action)}:${sid}:${ts}:${sig}`;
}

/**
 * BANK-GRADE Offer Gate:
 * - безопасно для callback_query / inline (через safeReply)
 * - подписанная кнопка (buildCbData)
 * - без ctx.reply напрямую
 */
async function showOfferGate(ctx, serviceId) {
  await safeCb(ctx, "⚠️ Для открытия контактов нужно принять оферту", true);

  const chatId = ctx.from?.id;
  if (!chatId) return { ok: false, reason: "no_chat" };

  // ⚠️ callback_query из inline часто без chat — ctx.reply падает.
  // Поэтому отправляем в личку через bot.telegram.sendMessage.
  const cb = buildOfferAcceptCbData(chatId, serviceId);

  try {
    await bot.telegram.sendMessage(
      chatId,
      "📄 Перед открытием контактов необходимо принять условия Travella.uz",
      {
        reply_markup: {
          inline_keyboard: [
            [{ text: "📄 Открыть оферту", url: "https://travella.uz/page/oferta" }],
            [{ text: "✅ Я принимаю условия", callback_data: cb }],
          ],
        },
      }
    );
  } catch (e) {
    console.error("[tg-bot] showOfferGate sendMessage error:", e?.message || e);
  }

  return { ok: false, reason: "offer_required" };
}

async function getPublishedAdditionalContact(serviceId) {
  try {
    const { rows } = await pool.query(`
      SELECT details->>'additionalContact' AS contact
      FROM services
      WHERE id=$1 AND deleted_at IS NULL
        AND left(category, 8) = 'refused_' AND status IN ('published','approved','active')
        AND (moderation_status = 'approved' OR (status = 'approved' AND moderation_status IS NULL))
    `, [serviceId]);
    return rows[0]?.contact || "";
  } catch {
    return "";
  }
}

// обновление карточки после unlock
async function refreshUnlockedCard(ctx, serviceId) {
  const { data } = await axios.get(
    `/api/telegram/service/${serviceId}`,
    { params: { role: "client", chatId: ctx.from?.id } }
  );

  if (!data?.success || !data?.service) return;

  const svc = data.service;
  const category = String(svc.category || "").toLowerCase();

  const isUnlocked = data?.unlocked === true;
  
  const { text, photoUrl, serviceUrl, kbExtra } =
    buildServiceMessage(svc, category, "client", { unlocked: isUnlocked, additionalContact: isUnlocked && ctx.chat?.type === "private" ? await getPublishedAdditionalContact(serviceId) : "" });
  
let kb = {
  inline_keyboard: [
    [{ text: "Подробнее на сайте", url: serviceUrl }],
    [{ text: "📩 Быстрый запрос", callback_data: `quick:${serviceId}` }],
  ],
};

const isAuthorTour =
  String(svc?.category || "").toLowerCase() === "author_tour";

if (kbExtra?.inline_keyboard?.length) {
  if (isAuthorTour) {
    kb.inline_keyboard = kbExtra.inline_keyboard;
  } else {
    kb.inline_keyboard = kbExtra.replaceDefault
      ? kbExtra.inline_keyboard
      : [...kbExtra.inline_keyboard, ...kb.inline_keyboard];
  }
}

  try {
    await ctx.editMessageCaption(text, {
      parse_mode: "HTML",
      reply_markup: kb,
    });
    return;
  } catch {}

  try {
    await ctx.editMessageText(text, {
      parse_mode: "HTML",
      reply_markup: kb,
      disable_web_page_preview: true,
    });
    return;
  } catch {}

  try {
    await ctx.editMessageReplyMarkup(kb);
  } catch {}
}


function getCallbackChatType(ctx) {
  return String(
    ctx?.chat?.type ||
      ctx?.callbackQuery?.message?.chat?.type ||
      ""
  ).trim();
}

function isInlineMessageCallback(ctx) {
  return !!ctx?.callbackQuery?.inline_message_id;
}

function buildUnlockedCardKeyboard(serviceUrl, serviceId, kbExtra, svc = {}) {
  const rows = [];
  const category = String(svc?.category || "").toLowerCase();
  const isAuthorTour = category === "author_tour";

  if (kbExtra?.inline_keyboard?.length) {
    if (kbExtra.replaceDefault || isAuthorTour) {
      return { inline_keyboard: kbExtra.inline_keyboard };
    }
    rows.push(...kbExtra.inline_keyboard);
  }

  if (serviceUrl) rows.push([{ text: "🌐 Подробнее на сайте", url: serviceUrl }]);
  rows.push([{ text: "💬 Быстрый запрос", callback_data: `quick:${serviceId}` }]);
  return { inline_keyboard: rows };
}

async function sendUnlockedCardToPrivate(ctx, serviceId) {
  const chatId = Number(ctx?.from?.id);
  if (!Number.isFinite(chatId) || chatId <= 0) return false;

  const { data } = await axios.get(
    `/api/telegram/service/${serviceId}`,
    { params: { role: "client", chatId } }
  );

  if (!data?.success || !data?.service) return false;

  const svc = data.service;
  const category = String(svc.category || "").toLowerCase();
  const { text, photoUrl, serviceUrl, kbExtra } = buildServiceMessage(
    svc,
    category,
    "client",
    { unlocked: true, additionalContact: await getPublishedAdditionalContact(serviceId) }
  );
  const kb = buildUnlockedCardKeyboard(serviceUrl, serviceId, kbExtra, svc);

  try {
    if (photoUrl) {
      await bot.telegram.sendPhoto(chatId, photoUrl, {
        caption: text,
        parse_mode: "HTML",
        reply_markup: kb,
      });
    } else {
      await bot.telegram.sendMessage(chatId, text, {
        parse_mode: "HTML",
        reply_markup: kb,
        disable_web_page_preview: true,
      });
    }
    return true;
  } catch (e) {
    console.error("[tg-bot] sendUnlockedCardToPrivate failed:", e?.message || e);
    try {
      await bot.telegram.sendMessage(chatId, text, {
        parse_mode: "HTML",
        reply_markup: kb,
        disable_web_page_preview: true,
      });
      return true;
    } catch (e2) {
      console.error("[tg-bot] sendUnlockedCardToPrivate fallback failed:", e2?.message || e2);
      return false;
    }
  }
}

// Убираем из текста любые "Подробнее ... открыть(ссылка)" до оплаты
function stripLockedLinks(text, options = {}) {
  const unlockPrice = Number(
    options?.unlockPrice ??
    options?.effectivePrice ??
    options?.contactUnlockPrice ??
    0
  );

  const isFreeMode = unlockPrice <= 0;

  let s = String(text || "");

  // 1) HTML вариант: 👉 Подробнее ...: <a href="...">открыть</a>
  s = s.replace(/\n?\s*👉\s*Подробнее[^\n]*?:\s*<a[^>]*>[^<]*<\/a>\s*/gi, "\n");

  // 2) plain вариант: 👉 Подробнее ...: открыть (https://... )
  s = s.replace(/\n?\s*👉\s*Подробнее[^\n]*?:\s*открыть\s*\([^)]+\)\s*/gi, "\n");

  // 3) на всякий случай — любая строка где есть ?service=123
  s = s.replace(/\n?[^\n]*\?service=\d+[^\n]*\n?/gi, "\n");

  s = s.replace(/\n{3,}/g, "\n\n").trim();

  const tail = isFreeMode
    ? "🔓 Подробнее на сайте и быстрый запрос будут доступны после открытия контактов."
    : "🔒 Подробнее на сайте и быстрый запрос будут доступны после оплаты открытия контактов.";

  if (s) s += `\n\n${tail}`;
  else s = tail;

  return s;
}

/* ===================== OPTIONAL DB (requests MVP: id + status) ===================== */
// ⚠️ Мягко: если db.js недоступен/не настроен — бот продолжит работать как раньше (без request_id/статусов)
let pool = null;
try {
  // bot.js обычно лежит в backend/telegram/, db.js в backend/db.js
  pool = require("../db");
} catch (e) {
  console.warn("[tg-bot] DB pool not available (requests MVP disabled):", e?.message || e);
}

const {
  parseBookingDate,
  parseGuestCount,
  parseBookingAmount,
  telegramBookingStatusLabel,
  bookingFilterStatuses,
  bookingReviewAction,
} = require("../utils/telegramQuickBooking");

let _reqTablesReady = false;
async function ensureReqTables() {
  if (!pool || _reqTablesReady) return;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS telegram_service_requests (
        id BIGSERIAL PRIMARY KEY,
        service_id BIGINT NOT NULL,
        client_tg_id BIGINT NOT NULL,
        client_username TEXT,
        client_first_name TEXT,
        client_last_name TEXT,
        source TEXT,
        status TEXT NOT NULL DEFAULT 'new',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await pool.query(`
      ALTER TABLE telegram_service_requests
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS booking_id BIGINT REFERENCES bookings(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS idx_telegram_service_requests_client
        ON telegram_service_requests(client_tg_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_telegram_service_requests_service
        ON telegram_service_requests(service_id, updated_at DESC);
    `);
    await pool.query(`ALTER TABLE bookings ADD COLUMN IF NOT EXISTS hold_until TIMESTAMPTZ`);
    // ✅ Таблица логов сообщений по заявкам
    await pool.query(`
      CREATE TABLE IF NOT EXISTS telegram_service_request_messages (
        id BIGSERIAL PRIMARY KEY,
        request_id BIGINT NOT NULL
          REFERENCES telegram_service_requests(id)
          ON DELETE CASCADE,
        sender_role TEXT NOT NULL, -- 'client' | 'manager'
        sender_tg_id BIGINT,
        text TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    _reqTablesReady = true;
  } catch (e) {
    console.error("[tg-bot] ensureReqTables error:", e?.message || e);
    _reqTablesReady = false;
  }
}

async function createReqRow({ serviceId, from, source }) {
  try {
    await ensureReqTables();
    if (!pool) return null;
    const r = await pool.query(
      `INSERT INTO telegram_service_requests
       (service_id, client_tg_id, client_username, client_first_name, client_last_name, source)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id`,
      [
        Number(serviceId),
        Number(from?.id || 0),
        from?.username ? String(from.username) : null,
        from?.first_name ? String(from.first_name) : null,
        from?.last_name ? String(from.last_name) : null,
        source ? String(source) : null,
      ]
    );
    return r?.rows?.[0]?.id ? Number(r.rows[0].id) : null;
  } catch (e) {
    console.error("[tg-bot] createReqRow error:", e?.message || e);
    return null;
  }
}

async function updateReqStatus(requestId, status) {
  try {
    await ensureReqTables();
    if (!pool) return false;
    await pool.query(
      `UPDATE telegram_service_requests SET status=$2, updated_at=NOW() WHERE id=$1`,
      [Number(requestId), String(status)]
    );
    return true;
  } catch (e) {
    console.error("[tg-bot] updateReqStatus error:", e?.message || e);
    return false;
  }
}

async function getReqById(requestId) {
  try {
    await ensureReqTables();
    if (!pool) return null;

    const r = await pool.query(
      `SELECT r.id, r.service_id, r.client_tg_id, r.client_username,
              r.client_first_name, r.client_last_name, r.status,
              r.created_at, r.updated_at, r.booking_id, s.title AS service_title
       FROM telegram_service_requests r
       LEFT JOIN services s ON s.id = r.service_id
       WHERE r.id = $1
       LIMIT 1`,
      [Number(requestId)]
    );

    return r?.rows?.[0] || null;
  } catch (e) {
    console.error("[tg-bot] getReqById error:", e?.message || e);
    return null;
  }
}

async function createBookingFromTelegramRequest({ requestId, providerChatId, date, guests, amount }) {
  await ensureReqTables();
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const requestResult = await db.query(
      `SELECT r.id,r.status,r.booking_id,r.client_tg_id,r.service_id,
              s.provider_id,s.title AS service_title
         FROM telegram_service_requests r
         JOIN services s ON s.id=r.service_id
        WHERE r.id=$1 FOR UPDATE`,
      [requestId]
    );
    const request = requestResult.rows[0];
    if (!request) throw Object.assign(new Error("request_not_found"), { code: "request_not_found" });
    const providerId = await resolveProviderIdByTelegramChatId(providerChatId, { action: "create_quick_booking" });
    if (!providerId || Number(request.provider_id) !== Number(providerId)) {
      throw Object.assign(new Error("forbidden"), { code: "forbidden" });
    }
    if (request.booking_id) throw Object.assign(new Error("booking_exists"), { code: "booking_exists", bookingId: request.booking_id });
    if (String(request.status) !== "accepted") throw Object.assign(new Error("request_not_accepted"), { code: "request_not_accepted" });
    const client = await getClientRowByChatId(pool, request.client_tg_id);
    if (!client?.id) throw Object.assign(new Error("client_not_linked"), { code: "client_not_linked" });

    const conflict = await db.query(
      `SELECT 1 FROM bookings b
        WHERE b.provider_id=$1 AND b.date=$2::date
          AND b.status IN ('pending','quoted','awaiting_payment','confirmed','active','accepted')
        LIMIT 1`,
      [providerId, date]
    );
    if (conflict.rowCount) throw Object.assign(new Error("date_busy"), { code: "date_busy" });

    const attachments = {
      telegram_request_id: Number(requestId),
      guests: Number(guests),
      source: "telegram_quick_request",
    };
    const inserted = await db.query(
      `INSERT INTO bookings
        (service_id,provider_id,client_id,date,status,client_message,attachments,provider_price,currency,provider_note)
       VALUES ($1,$2,$3,$4::date,'quoted',$5,$6::jsonb,$7,'UZS',$8)
       RETURNING id,status,provider_id,client_id,date,provider_price,currency`,
      [request.service_id, providerId, client.id, date,
       `Бронь создана из быстрого запроса #${requestId}`, JSON.stringify(attachments), amount,
       `Согласовано поставщиком в Telegram по заявке #${requestId}`]
    );
    const booking = inserted.rows[0];
    await db.query(`INSERT INTO booking_dates (booking_id,date) VALUES ($1,$2::date)`, [booking.id, date]);
    await db.query(
      `UPDATE telegram_service_requests SET booking_id=$2,status='booked',updated_at=NOW() WHERE id=$1`,
      [requestId, booking.id]
    );
    await db.query("COMMIT");
    return { ...booking, request, guests: Number(guests), service_title: request.service_title };
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

async function getTelegramBooking(bookingId) {
  const result = await pool.query(
    `SELECT b.id,b.service_id,b.provider_id,b.client_id,b.date,b.status,b.provider_price,b.currency,
            b.attachments,s.title AS service_title,p.name AS provider_name,
            c.name AS client_name,c.telegram_chat_id AS client_chat_id,
            COALESCE(p.telegram_refused_chat_id,p.telegram_chat_id,p.tg_chat_id) AS provider_chat_id
       FROM bookings b
       LEFT JOIN services s ON s.id=b.service_id
       JOIN providers p ON p.id=b.provider_id
       LEFT JOIN clients c ON c.id=b.client_id
      WHERE b.id=$1 LIMIT 1`,
    [bookingId]
  );
  return result.rows[0] || null;
}

function telegramBookingText(booking) {
  const guests = Number(booking?.attachments?.guests || 0);
  return [
    `📄 <b>Бронь #${Number(booking.id)}</b>`,
    `📦 ${escapeHtml(booking.service_title || `Услуга #${booking.service_id}`)}`,
    `🏢 ${escapeHtml(booking.provider_name || "Поставщик")}`,
    `📅 ${escapeHtml(String(booking.date || "").slice(0, 10))}`,
    guests ? `👥 Туристов: ${guests}` : "",
    `💳 ${Number(booking.provider_price || 0).toLocaleString("ru-RU")} ${escapeHtml(booking.currency || "UZS")}`,
    `Статус: <b>${escapeHtml(telegramBookingStatusLabel(booking.status))}</b>`,
  ].filter(Boolean).join("\n");
}

async function isTelegramBookingParticipant(ctx, booking, side) {
  const actor = String(ctx.from?.id || ctx.chat?.id || "");
  if (side === "client") return actor === String(booking?.client_chat_id || "");
  if (side === "provider") return actor === String(booking?.provider_chat_id || "");
  return actor === String(booking?.client_chat_id || "") || actor === String(booking?.provider_chat_id || "");
}

async function renderTelegramBookings(ctx, role, filter = "active", offset = 0) {
  const actorId = Number(ctx.from?.id || 0);
  const limit = 8;
  const statuses = bookingFilterStatuses(filter);
  const normalizedFilter = ["active", "completed", "cancelled"].includes(filter) ? filter : "active";
  let result;
  let counts;
  if (role === "provider") {
    const providerId = await resolveProviderIdByTelegramChatId(actorId, { action: "list_quick_bookings" });
    if (!providerId) return safeReply(ctx, "Профиль поставщика не найден.");
    result = await pool.query(
      `SELECT b.*,s.title AS service_title,p.name AS provider_name,
              EXISTS(SELECT 1 FROM reviews r WHERE r.booking_id=b.id
                AND r.target_type='client' AND r.author_role='provider' AND r.author_id=b.provider_id) AS has_review
         FROM bookings b LEFT JOIN services s ON s.id=b.service_id JOIN providers p ON p.id=b.provider_id
        WHERE b.provider_id=$1 AND b.status=ANY($2::text[])
        ORDER BY b.created_at DESC LIMIT $3 OFFSET $4`,
      [providerId, statuses, limit, offset]
    );
    counts = await pool.query(
      `SELECT COUNT(*) FILTER (WHERE status=ANY($2::text[]))::int AS active,
              COUNT(*) FILTER (WHERE status='completed')::int AS completed,
              COUNT(*) FILTER (WHERE status=ANY($3::text[]))::int AS cancelled
         FROM bookings WHERE provider_id=$1`,
      [providerId, bookingFilterStatuses("active"), bookingFilterStatuses("cancelled")]
    );
  } else {
    const client = await getClientRowByChatId(pool, actorId);
    if (!client) return safeReply(ctx, "Профиль клиента не найден.");
    result = await pool.query(
      `SELECT b.*,s.title AS service_title,p.name AS provider_name,
              EXISTS(SELECT 1 FROM reviews r WHERE r.booking_id=b.id
                AND r.target_type='provider' AND r.author_role='client' AND r.author_id=b.client_id) AS has_review
         FROM bookings b LEFT JOIN services s ON s.id=b.service_id JOIN providers p ON p.id=b.provider_id
        WHERE b.client_id=$1 AND b.status=ANY($2::text[])
        ORDER BY b.created_at DESC LIMIT $3 OFFSET $4`,
      [client.id, statuses, limit, offset]
    );
    counts = await pool.query(
      `SELECT COUNT(*) FILTER (WHERE status=ANY($2::text[]))::int AS active,
              COUNT(*) FILTER (WHERE status='completed')::int AS completed,
              COUNT(*) FILTER (WHERE status=ANY($3::text[]))::int AS cancelled
         FROM bookings WHERE client_id=$1`,
      [client.id, bookingFilterStatuses("active"), bookingFilterStatuses("cancelled")]
    );
  }
  const rows = result.rows || [];
  const totals = counts?.rows?.[0] || {};
  if (!offset) await safeReply(ctx, role === "provider" ? "📄 Брони ваших услуг" : "📄 Мои бронирования", {
    reply_markup: { inline_keyboard: [[
      { text: `Активные ${Number(totals.active || 0)}`, callback_data: `tgbook:filter:${role}:active` },
      { text: `Завершённые ${Number(totals.completed || 0)}`, callback_data: `tgbook:filter:${role}:completed` },
      { text: `Отменённые ${Number(totals.cancelled || 0)}`, callback_data: `tgbook:filter:${role}:cancelled` },
    ]] },
  });
  if (!rows.length) {
    const empty = { active: "Активных броней нет.", completed: "Завершённых броней пока нет.", cancelled: "Отменённых броней нет." };
    await safeReply(ctx, `📭 ${empty[normalizedFilter]}`);
    return;
  }
  for (const booking of rows) {
    const buttons = [[{ text: "Открыть", callback_data: `tgbook:open:${booking.id}` }]];
    const reviewAction = bookingReviewAction(role, booking);
    if (reviewAction) {
      buttons.unshift([1, 2, 3, 4, 5].map((rating) => ({
        text: `${rating} ⭐`,
        callback_data: `tgbook:${reviewAction}:${booking.id}:${rating}`,
      })));
    }
    if (role === "client" && ["pending", "quoted"].includes(String(booking.status))) {
      buttons.unshift([
        { text: "✅ Подтвердить", callback_data: `tgbook:confirm:${booking.id}` },
        { text: "❌ Отклонить", callback_data: `tgbook:decline:${booking.id}` },
      ]);
    }
    if (role === "client" && booking.status === "awaiting_payment") {
      buttons.unshift([{ text: "💳 Перейти к оплате", url: `${SITE_URL}/client/dashboard?tab=bookings&payment_booking=${booking.id}` }]);
    }
    await safeReply(ctx, telegramBookingText(booking), { parse_mode: "HTML", reply_markup: { inline_keyboard: buttons } });
  }
  if (rows.length === limit) await safeReply(ctx, "Показать более ранние брони?", {
    reply_markup: { inline_keyboard: [[{ text: "Показать ещё", callback_data: `tgbook:list:${role}:${normalizedFilter}:${offset + limit}` }]] },
  });
}

async function renderTelegramReviews(ctx, role, mode = "received", offset = 0) {
  const actorId = Number(ctx.from?.id || 0);
  const limit = 5;
  const profileId = role === "provider"
    ? await resolveProviderIdByTelegramChatId(actorId, { action: "list_reviews" })
    : (await getClientRowByChatId(pool, actorId))?.id;
  if (!profileId) return safeReply(ctx, role === "provider" ? "Профиль поставщика не найден." : "Профиль клиента не найден.");

  const normalizedMode = mode === "given" ? "given" : "received";
  const targetType = role === "provider" ? "provider" : "client";
  const safeOffset = Math.max(0, Number(offset) || 0);
  const received = normalizedMode === "received";
  const statsSql = received
    ? `SELECT COUNT(*)::int AS count,COALESCE(AVG(rating),0)::float AS average
         FROM reviews WHERE target_type=$1 AND target_id=$2`
    : `SELECT COUNT(*)::int AS count,0::float AS average
         FROM reviews WHERE author_role=$1 AND author_id=$2`;
  const listSql = received
    ? `SELECT r.id,r.rating,r.text,r.created_at,r.booking_id,r.author_role,r.response_text,r.response_at,
              CASE WHEN r.author_role='client' THEN c.name ELSE p.name END AS person_name
         FROM reviews r
         LEFT JOIN clients c ON c.id=r.author_id AND r.author_role='client'
         LEFT JOIN providers p ON p.id=r.author_id AND r.author_role='provider'
        WHERE r.target_type=$1 AND r.target_id=$2
        ORDER BY r.created_at DESC,r.id DESC LIMIT $3 OFFSET $4`
    : `SELECT r.id,r.rating,r.text,r.created_at,r.booking_id,r.target_type,
              CASE r.target_type
                WHEN 'client' THEN tc.name
                WHEN 'provider' THEN tp.name
                WHEN 'service' THEN ts.title
                ELSE NULL
              END AS person_name
         FROM reviews r
         LEFT JOIN clients tc ON tc.id=r.target_id AND r.target_type='client'
         LEFT JOIN providers tp ON tp.id=r.target_id AND r.target_type='provider'
         LEFT JOIN services ts ON ts.id=r.target_id AND r.target_type='service'
        WHERE r.author_role=$1 AND r.author_id=$2
        ORDER BY r.created_at DESC,r.id DESC LIMIT $3 OFFSET $4`;
  const [statsResult, listResult] = await Promise.all([
    pool.query(statsSql, [received ? targetType : role, profileId]),
    pool.query(listSql, [received ? targetType : role, profileId, limit, safeOffset]),
  ]);
  const stats = statsResult.rows?.[0] || { count: 0, average: 0 };
  const rows = listResult.rows || [];
  if (!safeOffset) {
    const average = Number(stats.average || 0);
    await safeReply(ctx, [
      received ? "<b>⭐ Отзывы обо мне</b>" : "<b>✍️ Мои оценки</b>",
      received ? `Средняя оценка: <b>${average ? average.toFixed(1) : "—"} / 5</b>` : "",
      `Всего: <b>${Number(stats.count || 0)}</b>`,
    ].filter(Boolean).join("\n"), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[
        { text: received ? "• Обо мне" : "Обо мне", callback_data: `tgreview:list:${role}:received:0` },
        { text: received ? "Мои оценки" : "• Мои оценки", callback_data: `tgreview:list:${role}:given:0` },
      ]] },
    });
  }
  if (!rows.length) {
    if (!safeOffset) await safeReply(ctx, received
      ? "Пока отзывов о вас нет. Они появятся после завершённых бронирований."
      : "Вы пока не оставляли оценок.");
    return;
  }
  for (const review of rows) {
    const rating = Math.max(1, Math.min(5, Number(review.rating || 0)));
    const date = review.created_at
      ? new Date(review.created_at).toLocaleDateString("ru-RU", { timeZone: "Asia/Tashkent" })
      : "";
    const lines = [
      `${"⭐".repeat(rating)}${"☆".repeat(5 - rating)} <b>${rating}/5</b>`,
      `${received ? "Автор" : "Кому"}: ${escapeHtml(review.person_name || "Пользователь Travella")}`,
      date ? `Дата: ${escapeHtml(date)}` : "",
      review.booking_id ? "✅ Подтверждённая поездка" : "",
      review.text ? `\n${escapeHtml(review.text)}` : "\nБез комментария",
      review.response_text ? `\n<b>Ваш ответ:</b> ${escapeHtml(review.response_text)}` : "",
    ].filter(Boolean);
    const reviewButtons = received ? [[
      { text: review.response_text ? "✏️ Изменить ответ" : "💬 Ответить", callback_data: `tgreview:respond:${role}:${review.id}` },
      { text: "⚖️ Апелляция", callback_data: `tgreview:appeal:${role}:${review.id}` },
    ]] : [];
    await safeReply(ctx, lines.join("\n"), { parse_mode: "HTML", reply_markup: { inline_keyboard: reviewButtons } });
  }
  if (safeOffset + rows.length < Number(stats.count || 0)) {
    await safeReply(ctx, "Показать более ранние отзывы?", {
      reply_markup: { inline_keyboard: [[{
        text: "Показать ещё",
        callback_data: `tgreview:list:${role}:${normalizedMode}:${safeOffset + limit}`,
      }]] },
    });
  }
}

async function logReqMessage({ requestId, senderRole, senderTgId, text }) {
  try {
    await ensureReqTables();
    if (!pool) return false;

    const cleanText = String(text || "").trim();
    if (!cleanText) return false;

    await pool.query(
      `INSERT INTO telegram_service_request_messages (request_id, sender_role, sender_tg_id, text)
       VALUES ($1, $2, $3, $4)`,
      [Number(requestId), String(senderRole), senderTgId ? Number(senderTgId) : null, cleanText]
    );
    await pool.query(
      `UPDATE telegram_service_requests SET updated_at=NOW() WHERE id=$1`,
      [Number(requestId)]
    );

    return true;
  } catch (e) {
    console.error("[tg-bot] logReqMessage error:", e?.message || e);
    return false;
  }
}

async function getReqMessages(requestId, limit = 20) {
  try {
    await ensureReqTables();
    if (!pool) return [];

    const r = await pool.query(
      `SELECT sender_role, sender_tg_id, text, created_at
       FROM telegram_service_request_messages
       WHERE request_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [Number(requestId), Number(limit)]
    );

    return Array.isArray(r?.rows) ? r.rows : [];
  } catch (e) {
    console.error("[tg-bot] getReqMessages error:", e?.message || e);
    return [];
  }
}

function isManagerChat(ctx) {
  return String(ctx?.chat?.id || "") === String(MANAGER_CHAT_ID || "");
}

// Callback buttons belong to the bot hosting the conversation. Other senders
// use an authenticated deep link to that thread rather than dead callbacks.
async function sendRequestNotice(serviceId, requestId, chatId, text, options) {
  const { notificationToken, isRefused } = require("../utils/notificationBot");
  const { rows } = await pool.query("SELECT category FROM services WHERE id=$1", [serviceId]);
  if (!rows.length) throw new Error("Request service not found");
  const category = rows[0].category;
  const extra = { parse_mode: undefined, ...options };
  if (!isRefused(category)) {
    delete extra.reply_markup;
    const username = bot.botInfo?.username || process.env.TELEGRAM_CLIENT_BOT_USERNAME?.replace(/^@/, "");
    if (requestId && username) extra.reply_markup = { inline_keyboard: [[{
      text: "Открыть переписку", url: "https://t.me/" + username + "?start=thread_" + Number(requestId)
    }]] };
  }
  return require("../utils/telegram").tgSend(chatId, text, extra, notificationToken(category), true);
}

async function getOwnerChatIdByServiceId(serviceId) {
  try {
    await ensureReqTables();
    if (!pool) return null;

    const sid = Number(serviceId);
    if (!sid) return null;

    const r = await pool.query(
      `
      SELECT
        s.provider_id, s.category, p.telegram_refused_chat_id, p.telegram_chat_id,
        p.telegram_web_chat_id, p.tg_chat_id
      FROM services s
      JOIN providers p ON p.id = s.provider_id
      WHERE s.id = $1
      LIMIT 1
      `,
      [sid]
    );

    const row = r?.rows?.[0];
    if (row) row.chat_id = require("../utils/notificationBot").notificationChat(row, row.category);
    if (!row || !row.chat_id) {
      console.warn("[tg-bot] owner tg chat_id is NULL", {
        serviceId: sid,
        providerId: row?.provider_id,
      });
      return null;
    }

    const chatIdNum = Number(String(row.chat_id).trim());
    if (!chatIdNum) {
      console.warn("[tg-bot] owner tg chat_id invalid", {
        serviceId: sid,
        providerId: row.provider_id,
        chat_id: row.chat_id,
      });
      return null;
    }

    return String(chatIdNum);
  } catch (e) {
    console.error("[tg-bot] getOwnerChatIdByServiceId error:", e?.message || e);
    return null;
  }
}


async function isOwnerOfService(serviceId, chatId) {
  const ownerChatId = await getOwnerChatIdByServiceId(serviceId);
  return ownerChatId && String(ownerChatId) === String(chatId);
}

async function isRequestOperatorChat(ctx, requestId) {
  // менеджеру можно оставить полный доступ (если хочешь)
  if (isManagerChat(ctx)) return true;

  const req = await getReqById(requestId);
  if (!req?.service_id) return false;

  return await isOwnerOfService(req.service_id, ctx?.chat?.id);
}

async function isRequestClient(ctx, requestId) {
  const req = await getReqById(requestId);
  return Boolean(req && String(req.client_tg_id) === String(ctx?.from?.id || ctx?.chat?.id || ""));
}

async function isRequestParticipant(ctx, requestId) {
  return (await isRequestClient(ctx, requestId)) || (await isRequestOperatorChat(ctx, requestId));
}

async function listTelegramRequests({ role, chatId, limit = 10, offset = 0 }) {
  await ensureReqTables();
  if (!pool) return [];

  const safeLimit = Math.min(20, Math.max(1, Number(limit) || 10));
  const safeOffset = Math.max(0, Number(offset) || 0);
  if (role === "provider") {
    const providerId = await resolveProviderIdByTelegramChatId(chatId, {
      action: "list_telegram_requests",
    });
    if (!providerId) return [];
    const result = await pool.query(
      `SELECT r.id, r.service_id, r.client_tg_id, r.client_username,
              r.client_first_name, r.client_last_name, r.status,
              r.created_at, r.updated_at, s.title AS service_title,
              (SELECT m.text FROM telegram_service_request_messages m
                WHERE m.request_id=r.id ORDER BY m.created_at DESC LIMIT 1) AS last_message,
              (SELECT COUNT(*)::int FROM telegram_service_request_messages m
                WHERE m.request_id=r.id) AS message_count
         FROM telegram_service_requests r
         JOIN services s ON s.id=r.service_id
        WHERE s.provider_id=$1
        ORDER BY COALESCE(r.updated_at, r.created_at) DESC
        LIMIT $2 OFFSET $3`,
      [providerId, safeLimit, safeOffset]
    );
    return result.rows || [];
  }

  const result = await pool.query(
    `SELECT r.id, r.service_id, r.client_tg_id, r.client_username,
            r.client_first_name, r.client_last_name, r.status,
            r.created_at, r.updated_at, s.title AS service_title,
            (SELECT m.text FROM telegram_service_request_messages m
              WHERE m.request_id=r.id ORDER BY m.created_at DESC LIMIT 1) AS last_message,
            (SELECT COUNT(*)::int FROM telegram_service_request_messages m
              WHERE m.request_id=r.id) AS message_count
       FROM telegram_service_requests r
       LEFT JOIN services s ON s.id=r.service_id
      WHERE r.client_tg_id=$1
      ORDER BY COALESCE(r.updated_at, r.created_at) DESC
      LIMIT $2 OFFSET $3`,
    [Number(chatId), safeLimit, safeOffset]
  );
  return result.rows || [];
}

function requestListItemText(row, role) {
  const title = escapeHtml(row.service_title || `Услуга #${row.service_id}`);
  const last = String(row.last_message || "").replace(/\s+/g, " ").trim();
  const preview = last.length > 90 ? `${last.slice(0, 87)}…` : last;
  const clientName = [row.client_first_name, row.client_last_name].filter(Boolean).join(" ").trim();
  return [
    `<b>Заявка #${Number(row.id)}</b> · ${escapeHtml(statusLabelForManager(row.status || "new"))}`,
    `📦 ${title}`,
    role === "provider" && clientName ? `👤 ${escapeHtml(clientName)}` : "",
    preview ? `💬 ${escapeHtml(preview)}` : "",
    `🗨 Сообщений: ${Number(row.message_count || 0)}`,
  ].filter(Boolean).join("\n");
}

async function renderTelegramRequests(ctx, role, offset = 0) {
  const items = await listTelegramRequests({ role, chatId: ctx.from?.id, offset });
  const heading = role === "provider" ? "📨 Входящие запросы" : "📨 Мои запросы";
  if (!items.length) {
    await safeReply(ctx, offset
      ? "Больше заявок нет."
      : `${heading}\n\nЗдесь появятся быстрые запросы по отказным предложениям.`);
    return;
  }

  if (!offset) await safeReply(ctx, `${heading}\n\nПоследние заявки и переписка по ним:`);
  for (const row of items) {
    await safeReply(ctx, requestListItemText(row, role), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [[
          { text: "Открыть", callback_data: `reqopen:${row.id}` },
          { text: "История", callback_data: `reqhist:${row.id}` },
        ]],
      },
    });
  }
  if (items.length === 10) {
    await safeReply(ctx, "Показать более ранние заявки?", {
      reply_markup: { inline_keyboard: [[{
        text: "Показать ещё",
        callback_data: `reqlist:${role}:${Number(offset) + 10}`,
      }]] },
    });
  }
}

// ===================== DEDUP HELPERS =====================
// защита от двойной отправки одного и того же сообщения

function makeDedupKey(ctx, prefix, id) {
  const chatId = ctx?.chat?.id || "0";
  return `${prefix}:${chatId}:${id}`;
}

function isDuplicateAndMark(ctx, key, ttlMs = 10_000) {
  if (!ctx.session) ctx.session = {};
  if (!ctx.session.__dedup) ctx.session.__dedup = {};

  const now = Date.now();
  const last = ctx.session.__dedup[key];

  if (last && now - last < ttlMs) {
    return true; // дубликат
  }

  ctx.session.__dedup[key] = now;
  return false;
}

/* ===================== INLINE CACHE (LRU + inflight + per-key TTL) ===================== */

const INLINE_CACHE_TTL_MS = 15000;          // общий дефолт (fallback)
const INLINE_CACHE_MAX = 250;               // лимит записей, чтобы не раздувать память

const inlineCache = new Map();              // key -> { ts, ttl, data }
const inlineInflight = new Map();           // key -> Promise

function cacheGet(key) {
  const v = inlineCache.get(key);
  if (!v) return null;

  const ttl = Number(v.ttl || INLINE_CACHE_TTL_MS);
  if (Date.now() - v.ts > ttl) {
    inlineCache.delete(key);
    return null;
  }

  // LRU: освежаем порядок (последний использованный -> в конец)
  inlineCache.delete(key);
  inlineCache.set(key, v);

  return v.data;
}

function cacheSet(key, data, ttlMs = INLINE_CACHE_TTL_MS) {
  inlineCache.set(key, { ts: Date.now(), ttl: ttlMs, data });

  // LRU-prune
  while (inlineCache.size > INLINE_CACHE_MAX) {
    const oldestKey = inlineCache.keys().next().value;
    inlineCache.delete(oldestKey);
  }
}

async function answerInlineResults(ctx, results, options) {
  try {
    return await ctx.answerInlineQuery(results, options);
  } catch (error) {
    // Telegram rejects the complete inline response when even one remote thumbnail
    // cannot be fetched. Retry the same cards without thumbnails so actual offers
    // remain visible instead of replacing the whole list with an empty response.
    const withoutThumbs = (Array.isArray(results) ? results : []).map((result) => {
      const safeResult = { ...result };
      delete safeResult.thumb_url;
      delete safeResult.thumbnail_url;
      return safeResult;
    });

    console.error(
      "[tg-bot] answerInlineQuery retry without thumbnails:",
      error?.response?.data || error?.message || error
    );
    return ctx.answerInlineQuery(withoutThumbs, {
      ...options,
      cache_time: 0,
      is_personal: true,
    });
  }
}

// Чтобы не долбить API при быстрых inline-вводах (Telegram шлёт много запросов)
async function getOrFetchCached(key, ttlMs, fetcher, hardTimeoutMs = 9000) {
  const cached = cacheGet(key);
  if (cached) return cached;

  if (inlineInflight.has(key)) {
    try {
      return await inlineInflight.get(key);
    } catch (_) {
      inlineInflight.delete(key);
    }
  }

  const controller = new AbortController();

  const timeoutPromise = new Promise((_, rej) => {
    const t = setTimeout(() => {
      try { controller.abort(); } catch {}
      rej(new Error("INLINE_FETCH_TIMEOUT"));
    }, hardTimeoutMs);
    t.unref?.();
  });

  const p = (async () => {
    const data = await Promise.race([
      // fetcher может принимать signal или нет — передаем безопасно
      (async () => {
        try {
          return await fetcher(controller.signal);
        } catch (e) {
          // если fetcher не принимает аргументы — попробуем без него
          if (String(e?.message || "").includes("is not a function")) throw e;
          throw e;
        }
      })(),
      timeoutPromise,
    ]);

    // кэшируем только успешный результат
    cacheSet(key, data, ttlMs);
    return data;
  })();

  inlineInflight.set(key, p);

  try {
    return await p;
  } finally {
    inlineInflight.delete(key);
    try { controller.abort(); } catch {}
  }
}

/* ===================== BLACK-HOLE++ GLOBAL SHIELD ===================== */

// in-flight защита (race)
const unlockInFlight = new Map();

// velocity limiter
const unlockVelocity = new Map();

// suspicious score
const unlockSuspicious = new Map();

// recent unlock window
const unlockRecent = new Map();

function hasInFlight(key) {
  return unlockInFlight.has(key);
}

function setInFlight(key, ttl = 20000) {
  unlockInFlight.set(key, Date.now());
  setTimeout(() => unlockInFlight.delete(key), ttl).unref?.();
}

function markRecent(key) {
  unlockRecent.set(key, Date.now());
  setTimeout(() => unlockRecent.delete(key), 30000).unref?.();
}

function isRecent(key, windowMs = 5000) {
  const ts = unlockRecent.get(key);
  return ts && Date.now() - ts < windowMs;
}

function checkVelocity(userId, limit = 6, windowMs = 60000) {
  const now = Date.now();
  const arr = unlockVelocity.get(userId) || [];
  const fresh = arr.filter((t) => now - t < windowMs);
  fresh.push(now);
  unlockVelocity.set(userId, fresh);
  return fresh.length <= limit;
}

function markSuspicious(userId) {
  const v = (unlockSuspicious.get(userId) || 0) + 1;
  unlockSuspicious.set(userId, v);
  return v;
}

function isHardBlocked(userId) {
  return (unlockSuspicious.get(userId) || 0) >= 6;
}
// ===================== AUTH REHYDRATE (FIX PENDING STUCK) =====================
// Если админ одобрил лид через сайт, Telegraf-сессия про это не знает.
// Поэтому при pending/!linked мы раз в несколько секунд перепроверяем БД
// и обновляем ctx.session (pending=false, linked=true, role=...).
const AUTH_RECHECK_TTL_MS = 6000;

async function rehydrateAuthSessionIfNeeded(ctx) {
  try {
    if (!ctx.session) ctx.session = {};

    const actorId = ctx?.from?.id || ctx?.chat?.id || null;
    if (!actorId) return false;

    const needCheck = !!ctx.session.pending || !ctx.session.linked;
    if (!needCheck) return false;

    const last = Number(ctx.session._authRecheckTs || 0);
    if (Date.now() - last < AUTH_RECHECK_TTL_MS) return false;
    ctx.session._authRecheckTs = Date.now();

    // 1) provider? Use the canonical resolver shared with provider service routes.
    try {
      const providerId = await resolveProviderIdByTelegramChatId(actorId, {
        action: "rehydrate_auth_session",
      });
      if (providerId) {
        ctx.session.pending = false;
        ctx.session.linked = true;
        ctx.session.role = "provider";
        ctx.session.requestedRole = null;
        ctx.session.__providerFunnelProviderId = providerId;
        return true;
      }
    } catch (e) {
      console.log("[tg-bot] provider auth rehydrate error:", e?.message || e);
    }

    // 2) client?
    try {
      const r = await axios.get(`/api/telegram/profile/client/${actorId}`);
      if (r?.data?.success && r?.data?.user?.id) {
        ctx.session.pending = false;
        ctx.session.linked = true;
        ctx.session.role = "client";
        ctx.session.requestedRole = null;
        return true;
      }
    } catch (e) {
      // not found -> still pending/unlinked
    }

    return false;
  } catch (e) {
    console.error("[tg-bot] rehydrateAuthSessionIfNeeded error:", e?.message || e);
    return false;
  }
}

/* ===================== INIT BOT ===================== */

const bot = new Telegraf(BOT_TOKEN);
const { createGroupIncoming, deliveryError } = require('../services/telegramGroupIncoming');
const groupIncoming = createGroupIncoming(pool);
// ============================================================
// HARDENING: бот не должен падать из-за ошибок Telegram API
// ============================================================
function logTgErr(prefix, err) {
  const msg = err?.response?.description || err?.message || String(err);
  const code = err?.code || err?.response?.error_code;
  console.error(prefix, code ? `(code=${code})` : "", msg);
}

// 1) Ловим любые ошибки, которые Telegraf “видит” в хендлерах
bot.catch((err, ctx) => {
  const who = ctx?.from?.id ? `from=${ctx.from.id}` : "";
  const chat = ctx?.chat?.id ? `chat=${ctx.chat.id}` : "";
  logTgErr(`[tg-bot] handler error ${who} ${chat}`.trim(), err);
});

// 2) Оборачиваем основные методы ctx.*, чтобы sendMessage/edit/etc
//    никогда не приводили к unhandled rejection
bot.use(async (ctx, next) => {
  const wrap = (name, fn) => {
    if (!fn) return fn;
    return (...args) => {
      try {
        const p = fn(...sanitizeTelegramMethodArgs(name, args));
        // если это Promise — гасим ошибки отправки
        if (p && typeof p.then === "function" && typeof p.catch === "function") {
          return p.catch((err) => {
            if (name === 'ctx.reply') deliveryError(ctx, err);
            logTgErr(`[tg-bot] ${name} failed`, err);
            return null;
          });
        }
        return p;
      } catch (err) {
        if (name === 'ctx.reply') deliveryError(ctx, err);
        logTgErr(`[tg-bot] ${name} threw`, err);
        return null;
      }
    };
  };

  // reply / media
  ctx.reply = wrap("ctx.reply", ctx.reply?.bind(ctx));
  ctx.replyWithPhoto = wrap("ctx.replyWithPhoto", ctx.replyWithPhoto?.bind(ctx));
  ctx.replyWithDocument = wrap("ctx.replyWithDocument", ctx.replyWithDocument?.bind(ctx));
  ctx.replyWithMediaGroup = wrap("ctx.replyWithMediaGroup", ctx.replyWithMediaGroup?.bind(ctx));

  // callbacks / edits
  ctx.answerCbQuery = wrap("ctx.answerCbQuery", ctx.answerCbQuery?.bind(ctx));
  ctx.editMessageText = wrap("ctx.editMessageText", ctx.editMessageText?.bind(ctx));
  ctx.editMessageCaption = wrap("ctx.editMessageCaption", ctx.editMessageCaption?.bind(ctx));
  ctx.editMessageReplyMarkup = wrap(
    "ctx.editMessageReplyMarkup",
    ctx.editMessageReplyMarkup?.bind(ctx)
  );

  return next();
});

// Group assistance is read-only and must run before private sessions and draft restoration.
const groupAssistant = require("./handlers/groupAssistantPrivate").createPrivateGroupAssistant({ pool, autoTours:true,
  analytics:require('../services/telegramSearchAnalytics').createTelegramSearchAnalytics(pool),
  resolveOfferContacts:require('../ai/groupAssistantContacts').createAssistantContactResolver({
    resolveAudience:resolveContactButtonAudience,
    loadService:loadAssistantContactService,
    pickContacts:pickServiceProviderContactFields,normalizeTelegram:normalizeTelegramUsernameForLink,
  }),
  onContacts:async(ctx,id)=>{const audience=await resolveContactButtonAudience(ctx);return audience.privileged?sendPrivilegedProviderContacts(ctx,id,audience):doUnlockFlow(ctx,id);},
});
bot.use(groupIncoming.middleware);
bot.use(groupAssistant);
if (process.env.NODE_ENV !== 'test') {
  const purgeIncoming = () => groupIncoming.purge().catch(() => console.warn('[group-incoming] cleanup unavailable'));
  purgeIncoming();
  setInterval(purgeIncoming, 3600000).unref();
}
if(process.env.NODE_ENV!=='test' && process.env.DISABLE_REMINDER_SCHEDULER!=='1'){
  const timer=setInterval(()=>groupAssistant.checkAlerts(bot.telegram).catch(()=>console.warn('[group-tour] scheduler unavailable')),60000);
  timer.unref();
}
groupAssistant.initialize().then(() => console.info("[group-assistant] storage and public search ready")).catch(() => console.warn("[group-assistant] storage/search initialization unavailable"));
console.info("[group-assistant] mode loaded", { aiConfigured: Boolean(process.env.OPENAI_API_KEY) && process.env.TELEGRAM_GROUP_AI_ENABLED !== "false" });

// ✅ Сессия всегда по пользователю (важно для inline/групп -> ЛС)
bot.use(
  session({
    getSessionKey: (ctx) => String(ctx?.from?.id || ctx?.chat?.id || "anon"),
  })
);

// Unified activity/audit log for all Telegram updates. Must be after session middleware
// so actor role/state can be attached, and before business handlers.
bot.use(telegramActivityMiddleware());
bot.use(require("./handlers/offerWishFlow").createWishFlow(pool));

// ===================== PERSISTENT PROVIDER SERVICE DRAFTS =====================
// Railway redeploy restarts the Node process, so Telegraf session can be lost.
// This middleware keeps the provider creation wizard in PostgreSQL and restores it safely.
bot.use(async (ctx, next) => {
  try {
    if (!ctx.session) ctx.session = {};

    const data = String(ctx.callbackQuery?.data || "");
    // Explicit screenshot import has its own review; do not consume it with a resume prompt.
    if (/^(?:draft:(?:item|continue):\d+|drafts:open|proof:(?:add_more|submit):\d+)$/.test(data) || ctx.session.editingServiceId || ctx.session.editWiz || /^svc_edit_/.test(ctx.session.state || "") || ctx.session.awaitingProofForServiceId || ctx.session.bookingImport || data.startsWith("booking:") || data.startsWith("bookingproof:") || /^\/frombooking(?:@\w+)?(?:\s|$)/i.test(ctx.message?.text || "")) return next();
    if((ctx.session.companionFlow && !ctx.session.companionFlow.draftMode) || (data.startsWith("comp:") && !ctx.session.serviceDraft) || ctx.session.galaFlow || data.startsWith("gala:") || ctx.session.correctionFlow || data.startsWith("corr:") || /^\/corrections/.test(ctx.message?.text || "") || /^\/start.* correction_/.test(ctx.message?.text || "")) return next();
    if (data === "tg_draft:continue" || data === "tg_draft:delete") {
      return next();
    }

    const isPrivate = !ctx.chat?.type || ctx.chat.type === "private";
    const hasLiveCreateWizard =
      isCreateWizardState(ctx.session.state) && !!ctx.session.serviceDraft;

    if (isPrivate && !hasLiveCreateWizard && !ctx.session.__draftRestoreOffered) {
      const activeDraft = await getActiveProviderServiceDraft(ctx);
      if (activeDraft) {
        ctx.session.__draftRestoreOffered = true;
        await replyProviderDraftResumePrompt(ctx, activeDraft);
        return;
      }
    }

    await next();

    if (isCreateWizardState(ctx.session?.state) && ctx.session?.serviceDraft) {
      await saveProviderServiceDraft(ctx);
    }
  } catch (e) {
    console.error("[tg-bot] provider draft persistence middleware error:", e?.message || e);
    return next();
  }
});


// ===================== HARD MODERATION GUARD (IRONCLAD) =====================
// Блокирует ЛЮБЫЕ действия, пока аккаунт в pending (модерация не пройдена).
// Разрешает только: /start, выбор роли role:*, отправку номера (contact или текстом в режиме привязки).
bot.use(async (ctx, next) => {
  try {
    const chatType = String(ctx?.chat?.type || "").toLowerCase();

    // Каналы не проходят пользовательскую авторизацию/moderation guard.
    if (
      ctx.updateType === "channel_post" ||
      ctx.updateType === "edited_channel_post" ||
      chatType === "channel"
    ) {
      return next();
    }

    // Боты не проходят пользовательскую авторизацию/moderation guard.
    if (ctx?.from?.is_bot) {
      return next();
    }

    // Public, read-only search from the welcome message is available before linking.
    if (chatType === "private" && ctx.chat.id === ctx.from?.id &&
        ctx.callbackQuery?.data === "browse:tashkent_refused") {
      return next();
    }

    // ✅ FIX: если одобрили через сайт — обновим pending/linked из БД
    await rehydrateAuthSessionIfNeeded(ctx);

    const isStartCmd =
      ctx.updateType === "message" &&
      typeof ctx.message?.text === "string" &&
      ctx.message.text.trim().startsWith("/start");

    const isMenuCmd =
      ctx.updateType === "message" &&
      typeof ctx.message?.text === "string" &&
      isMainMenuText(ctx.message.text);

    const isRegistrationPick =
      ctx.updateType === "callback_query" &&
      typeof ctx.callbackQuery?.data === "string" &&
      isRegistrationCallbackData(ctx.callbackQuery.data);

    // The web login endpoint independently checks the confirmed provider.
    if (ctx.updateType === "callback_query" &&
        /^supplier_login:[a-f0-9]{32}$/.test(ctx.callbackQuery?.data || "")) {
      return next();
    }

    const isContact =
      ctx.updateType === "message" && !!ctx.message?.contact?.phone_number;

    const isPhoneText =
      ctx.updateType === "message" &&
      typeof ctx.message?.text === "string" &&
      /^\+?\d[\d\s\-()]{5,}$/i.test(ctx.message.text.trim()) &&
      // пропускаем телефон ТОЛЬКО если пользователь реально находится в процессе привязки
      !!ctx.session?.requestedRole;

    const isInline = ctx.updateType === "inline_query";

    // ✅ Если pending — режем всё, кроме /start / выбора роли / отправки телефона
    if (ctx.session?.pending) {
      if (isStartCmd || isMenuCmd || isRegistrationPick || isContact || isPhoneText) {
        return next();
      }

      // inline — тоже режем "железобетонно"
      if (isInline) {
        return ctx.answerInlineQuery([], {
          cache_time: 3,
          is_personal: true,
          switch_pm_text: "⏳ Заявка на модерации. Дождитесь одобрения",
          switch_pm_parameter: "start",
        });
      }

      // callback_query: обязательно отвечаем, чтобы не крутился лоадер
      if (ctx.updateType === "callback_query") {
        try {
          await ctx.answerCbQuery("⏳ Заявка на модерации. Дождитесь одобрения", {
            show_alert: true,
          });
        } catch {}
        return;
      }

      // message / всё остальное
      await ctx.reply(
        "⏳ Ваша заявка находится на модерации.\nПожалуйста, дождитесь одобрения администратора."
      );
      return;
    }

    // ✅ Если не pending, но не привязан — не даём выполнять действия в обход /start
    // (но не мешаем самому процессу привязки)
    const isLinked = !!ctx.session?.linked;

    if (!isLinked) {
      // разрешаем базовые шаги привязки
      if (isStartCmd || isMenuCmd || isRegistrationPick || isContact || isPhoneText) {
        return next();
      }

      if (isInline) {
        return ctx.answerInlineQuery([], {
          cache_time: 3,
          is_personal: true,
          switch_pm_text: "🔐 Сначала привяжите аккаунт (номер телефона)",
          switch_pm_parameter: "start",
        });
      }

      if (ctx.updateType === "callback_query") {
        try {
          await ctx.answerCbQuery("🔐 Сначала привяжите аккаунт через /start", {
            show_alert: true,
          });
        } catch {}
        return;
      }

      await ctx.reply("🔐 Сначала привяжите аккаунт по номеру телефона. Напишите /menu или /start — бот покажет нужные кнопки.");
      return;
    }

    return next();
  } catch (e) {
    console.error("[tg-bot] hardGuard middleware error:", e);
    return next();
  }
});


bot.use(require('./handlers/publicationReceiptFlow').createPublicationReceiptFlow({pool,isAdmin:isTelegramAdminUserId,
 recipients:()=>{const manager=String(MANAGER_CHAT_ID||'');return /^\d+$/.test(manager)?[manager]:String(process.env.TELEGRAM_ADMIN_CHAT_IDS||'').split(/[\s,;]+/).filter(x=>/^\d+$/.test(x));},
 amount:Math.max(1,Math.trunc(Number(process.env.PROVIDER_SUPPORT_FIXED_AMOUNT_SUM||25000)||25000))}));
// Corrections use the real Telegram actor and run before legacy text/photo wizards.
const companionFlow = require("./handlers/companionFlow").createCompanionFlow({ pool, onDraftComplete: async ctx => {
  ctx.session.state = "svc_create_price";
  await promptWizardState(ctx, "svc_create_price");
} });
bot.use(companionFlow);
bot.use(require("./handlers/galaDinnerFlow").createGalaDinnerFlow({pool}));
bot.use(require("../utils/telegramServiceActionGuard").createServiceActionGuard({pool}));
bot.use(require("./handlers/correctionFlow").createCorrectionFlow({pool,loadImage:tgFileIdToDataUrlForProof,notifyModerationNew:require("../utils/telegram").notifyModerationNew}));

/* ===================== TG FILE LINK CACHE ===================== */
// file_id -> { url, ts }
const tgFileLinkCache = new Map();
const TG_FILE_LINK_TTL = 20 * 60 * 1000; // 20 минут

async function getPublicThumbUrlFromTgFile(botInstance, fileId) {
  const cached = tgFileLinkCache.get(fileId);
  if (cached && Date.now() - cached.ts < TG_FILE_LINK_TTL) {
    return cached.url;
  }
  const link = await botInstance.telegram.getFileLink(fileId);
  const url = String(link);
  tgFileLinkCache.set(fileId, { url, ts: Date.now() });
  return url;
}

/* ===================== HELPERS ===================== */

function buildServicesTextList(items, role = "provider") {
  const lines = [];

  for (const svc of items) {
    const category = svc.category || svc.type || "refused_tour";
    const d = parseDetailsAny(svc.details);

    const catLabel = CATEGORY_LABELS[category] || "Услуга";
    const startRaw = d.departureFlightDate || d.startDate || null;
    const endRaw = d.returnFlightDate || d.endDate || null;

    let datePart = "";
    if (startRaw && endRaw && String(startRaw) !== String(endRaw)) {
      datePart = `${prettyDateTime(startRaw)}–${prettyDateTime(endRaw)}`;
    } else if (startRaw) {
      datePart = `${prettyDateTime(startRaw)}`;
    }

    const priceRaw = pickPrice(d, svc, role);
    const priceWithCur = formatPriceWithCurrency(priceRaw);

    const title = normalizeTitleSoft(
      (typeof svc.title === "string" && svc.title.trim()) ? svc.title.trim() : (catLabel || "Услуга")
    );

    // ссылка на кабинет
    const manageUrl = `${SITE_URL}/dashboard?from=tg&service=${svc.id}`;

    const parts = [];
    parts.push(`#${svc.id}`);
    parts.push(catLabel);
    if (title) parts.push(title);
    if (datePart) parts.push(datePart);
    if (priceWithCur) parts.push(priceWithCur);

    // одна строка
    lines.push(`• ${parts.join(" · ")}\n  ${manageUrl}`);
  }

  return lines;
}

function chunkText(lines, maxLen = 3800) {
  const chunks = [];
  let buf = "";

  for (const line of lines) {
    if ((buf + "\n" + line).length > maxLen) {
      if (buf.trim()) chunks.push(buf.trim());
      buf = line;
    } else {
      buf = buf ? (buf + "\n" + line) : line;
    }
  }

  if (buf.trim()) chunks.push(buf.trim());
  return chunks;
}

function truncate(str, max = 64) {
  const s = String(str || "");
  if (s.length <= max) return s;
  return s.slice(0, Math.max(0, max - 1)).trim() + "…";
}

// экранирование текста для Telegram Markdown (V1)
function escapeMarkdown(text) {
  if (text === null || text === undefined) return "";
  return String(text)
    .replace(/_/g, "\\_")
    .replace(/\*/g, "\\*")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/`/g, "\\`");
}
const WIZARD_TTL_MS = 10 * 60 * 1000; // 10 минут

function touchSessionState(ctx, stateName) {
  if (!ctx.session) ctx.session = {};
  ctx.session.state = stateName;
  ctx.session._state_ts = Date.now();
}

function isSessionStateExpired(ctx) {
  const ts = Number(ctx.session?._state_ts || 0);
  if (!ts) return false;
  return (Date.now() - ts) > WIZARD_TTL_MS;
}

function resetPendingClientInput(ctx) {
  if (!ctx.session) return;
  // сбрасываем только “ожидания ввода”
  if (
    ctx.session.state === "awaiting_request_message" ||
    ctx.session.state === "awaiting_request_add" ||
    ctx.session.state === "awaiting_request_add_message" ||
    ctx.session.state === "awaiting_operator_reply" ||
    ctx.session.state === "awaiting_manager_reply"
  ) {
    ctx.session.state = null;
  }

  ctx.session.pendingRequestServiceId = null;
  ctx.session.pendingRequestSource = null;

  ctx.session.activeRequestId = null;
  ctx.session.pendingAddRequestId = null;

  ctx.session.operatorReplyRequestId = null;
  ctx.session.managerReplyRequestId = null;

  ctx.session._state_ts = null;
}

function pickServiceTitle(service) {
  const d = service?.details || {};
  // refused_tour / author_tour
  if (d.title) return String(d.title);
  // refused_hotel
  if (d.hotelName) return String(d.hotelName);
  if (d.hotel) return String(d.hotel);
  // fallback
  if (service?.title) return String(service.title);
  if (service?.name) return String(service.name);
  return "";
}

function pickServicePrice(service) {
  const d = service?.details || {};
  // чаще всего у тебя цена в details.netPrice
  if (d.netPrice !== undefined && d.netPrice !== null && String(d.netPrice).trim() !== "") {
    return String(d.netPrice);
  }
  // fallback
  if (service?.price !== undefined && service?.price !== null && String(service.price).trim() !== "") {
    return String(service.price);
  }
  return "";
}

async function fetchServiceBrief(serviceId) {
  try {
    // ⚠️ ВАЖНО: endpoint должен соответствовать твоему API.
    // 1) попробуем /services/:id
    let r = await axios.get(`/services/${serviceId}`);
    let service = r?.data?.service || r?.data || null;

    // если API отдаёт details строкой — распарсим
    if (service && typeof service.details === "string") {
      try { service.details = JSON.parse(service.details); } catch {}
    }

    if (!service) return null;

    const title = pickServiceTitle(service);
    const price = pickServicePrice(service);

    return { title, price, raw: service };
  } catch (e1) {
    // 2) запасной вариант: /api/services/:id (если у тебя так)
    try {
      let r2 = await axios.get(`/api/services/${serviceId}`);
      let service2 = r2?.data?.service || r2?.data || null;

      if (service2 && typeof service2.details === "string") {
        try { service2.details = JSON.parse(service2.details); } catch {}
      }

      if (!service2) return null;

      const title = pickServiceTitle(service2);
      const price = pickServicePrice(service2);

      return { title, price, raw: service2 };
    } catch (e2) {
      return null;
    }
  }
}

// Бережная нормализация заголовка
function normalizeTitleSoft(str) {
  if (!str) return str;
  const s = String(str).trim();
  if (!s) return s;
  if (/[a-zа-яё]/.test(s)) return s;

  return s.replace(/[A-Za-zА-ЯЁа-яё]+/g, (w) => {
    if (w.length <= 3) return w;
    if (w === w.toUpperCase()) {
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    }
    return w;
  });
}

// Санитизация странных разделителей (’n / 'n / &n) → стрелка
function normalizeWeirdSeparator(s) {
  if (!s) return s;
  return String(s)
    .replace(/\s*['’]n\s*/gi, " → ")
    .replace(/\s*&n\s*/gi, " → ")
    .replace(/\s+→\s+/g, " → ")
    .trim();
}

function formatPriceWithCurrency(value) {
  if (value === null || value === undefined) return null;
  const v = String(value).trim();
  if (!v) return null;

  // если уже есть валюта — не дублируем
  if (/\b(usd|u\.?s\.?d\.?|eur|rub|uzs|\$|€|₽|сум)\b/i.test(v)) return v;
  return `${v} ${PRICE_CURRENCY}`;
}

const MAIN_MENU_TEXT_RE = /^(?:\/menu(?:@\w+)?|(?:🏠\s*)?(?:меню|главное меню)|кнопки|старт|start)$/i;

function isMainMenuText(text) {
  return MAIN_MENU_TEXT_RE.test(String(text || "").trim());
}

function buildPersistentReplyKeyboard(keyboard) {
  return {
    reply_markup: {
      keyboard,
      resize_keyboard: true,
      is_persistent: true,
      one_time_keyboard: false,
      input_field_placeholder: "Выберите действие в меню 👇",
    },
  };
}

function getMainMenuKeyboard(role) {
  if (role === "provider") {
    return buildPersistentReplyKeyboard([
      [{ text: "🏠 Главное меню" }],
      [{ text: "🔍 Найти услугу" }, { text: "🧳 Мои услуги" }],
      [{ text: "🔔 Подписки на отказы" }],
      [{ text: "🧺 Корзина" }, { text: "📄 Бронирования" }],
      [{ text: "📨 Заявки" }, { text: "👤 Мой профиль" }],
      [{ text: "⭐ Мои отзывы" }, { text: "🎓 Обучение" }],
      [{ text: "🆘 Поддержка" }, { text: "🔔 Настройки" }],
    ]);
  }

  return buildPersistentReplyKeyboard([
    [{ text: "🏠 Главное меню" }],
    [{ text: "🔍 Найти услугу" }, { text: "🔥 Горящие предложения" }],
    [{ text: "🔔 Подписки на отказы" }],
    [{ text: "❤️ Избранное" }, { text: "📄 Бронирования" }],
    [{ text: "📨 Заявки" }, { text: "👤 Мой профиль" }],
    [{ text: "⭐ Мои отзывы" }, { text: "🎓 Обучение" }],
    [{ text: "🆘 Поддержка" }, { text: "🔔 Настройки" }],
    [{ text: "🏢 Стать поставщиком" }],
  ]);
}

async function showMainMenu(ctx, roleArg = null, options = {}) {
  const role = roleArg || ctx.session?.role || "client";
  const text = options.text ||
    "🏠 Главное меню Travella\n\n" +
    "Кнопки закреплены снизу. Если они пропали — напишите «меню» или /menu.";

  await safeReply(ctx, text, getMainMenuKeyboard(role));
}

function hasActiveTelegramFlow(ctx) {
  const s = ctx.session || {};
  return !!(
    s.awaitingProofForServiceId ||
    s.pendingClickUnlock ||
    s.pendingProviderSupportClick ||
    s.requestedRole ||
    s.awaitingClientPhone ||
    s.awaitingProviderPhone ||
    s.editWiz ||
    s.serviceDraft ||
    s.wiz ||
    s.state
  );
}

async function askRole(ctx) {
  const text =
    "👋 <b>Добро пожаловать в Travella</b>\n\n" +
    "🔥 <b>Первая платформа отказных туров</b>\n" +
    "и туристических услуг дешевле рынка\n\n" +
    "💰 <b>Экономия обычно 20–40%</b>\n" +
    "⚡ Такие предложения быстро разбирают\n\n" +
    "Здесь вы можете:\n" +
    "✈️ как клиент (обычный турист) — находить выгодные варианты и напрямую связываться с поставщиками\n" +
    "🏢 как поставщик (турагент, гид, транспорт, отель) — размещать свои отказы, искать предложения и получать заявки\n\n" +
    "<b>Актуальные туры из Ташкента можно посмотреть без регистрации.</b> Для работы с аккаунтом выберите роль.";

  await ctx.reply(text, {
    parse_mode: "HTML",
    reply_markup: {
      inline_keyboard: [
        [{ text: "✈️ Отказные туры из Ташкента", callback_data: "browse:tashkent_refused" }],
        [{ text: "👤 Я клиент", callback_data: "role:client" }],
        [{ text: "🏢 Я поставщик", callback_data: "role:provider" }],
      ],
    },
    disable_web_page_preview: true,
  });
}

async function sendMarketplaceWelcome(ctx, role) {
  const text = [
    "🔥 <b>Отказные туры из Ташкента</b>",
    "",
    "Мечтаете о море или ищете, куда улететь в ближайшие дни? Посмотрите готовые туры, которые освободились после отмены у других путешественников.",
    "",
    "📅 Сравните <b>направления и даты вылета</b>.",
    "💰 Найдите предложение <b>под свой бюджет</b>.",
    "⚡ Откройте подборку <b>без регистрации</b>.",
    "",
    "💬 Понравился тур? Уточните у поставщика наличие, итоговую цену и условия переоформления.",
    "",
    "🔔 <b>Туристам</b> · Избранное, заявки и подписки на новые туры.",
    "💼 <b>Поставщикам</b> · Публикация туров и управление заявками.",
  ].join("\n");

  const accountActions = role
    ? [[{ text: "🏠 Главное меню", callback_data: "browse:main_menu" }]]
    : [[
        { text: "👤 Я клиент", callback_data: "role:client" },
        { text: "🏢 Я поставщик", callback_data: "role:provider" },
      ]];

  await ctx.reply(text, {
    parse_mode: "HTML",
    reply_markup: {
      inline_keyboard: [
        [{ text: "✈️ Смотреть туры и цены", callback_data: "browse:tashkent_refused" }],
        ...accountActions,
        [{ text: "🌐 Все туры на Travella", url: `${SITE_URL}/ru/otkaznye-tury-iz-tashkenta` }],
      ],
    },
  });
}

const PROVIDER_TYPE_LABELS = {
  agent: "Турагент",
  guide: "Гид",
  transport: "Транспорт",
  hotel: "Отель",
};

async function askProviderType(ctx) {
  await ctx.reply(
    "🏢 <b>Какой тип услуг вы предоставляете?</b>\n\n" +
      "Выберите основной тип профиля. После модерации его можно будет уточнить через поддержку.",
    {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [
            { text: "✈️ Турагент", callback_data: "provider_type:agent" },
            { text: "🧑‍🏫 Гид", callback_data: "provider_type:guide" },
          ],
          [
            { text: "🚐 Транспорт", callback_data: "provider_type:transport" },
            { text: "🏨 Отель", callback_data: "provider_type:hotel" },
            { text: "🍽 Заведение питания", callback_data: "provider_type:restaurant" },
          ],
          [{ text: "Активности", callback_data: "provider_type:activity" }, { text: "Фото и видео", callback_data: "provider_type:media" }],
          [{ text: "← Назад", callback_data: "provider_type:back" }],
        ],
      },
    }
  );
}

async function askRegistrationPhone(ctx, requestedRole) {
  const isClient = requestedRole === "client";
  const providerType = PROVIDER_TYPE_LABELS[requestedRole] || "Поставщик";

  await ctx.reply(
    isClient
      ? "👤 <b>Вы вошли как клиент</b>\n\n" +
        "🔥 <b>Найдём туры и услуги дешевле рынка</b>\n" +
        "(отказные предложения со скидками)\n\n" +
        "💰 <b>Экономия обычно 20–40%</b>\n" +
        "⚡ Лучшие варианты быстро разбирают\n\n" +
        "📲 Чтобы продолжить, подтвердите номер телефона\n\n" +
        "Это нужно для:\n" +
        "— входа в ваш кабинет\n" +
        "— заявок и бронирований\n" +
        "— открытия контактов поставщиков\n\n" +
        "Нажмите кнопку ниже 👇"
      : `🏢 <b>Тип профиля: ${providerType}</b>\n\n` +
        "📲 Отправьте номер телефона, указанный при регистрации на <b>travella.uz</b>.\n\n" +
        "После подтверждения вы сможете:\n" +
        "— размещать свои услуги\n" +
        "— управлять доступностью\n" +
        "— получать заявки\n\n" +
        "Можно текстом или через кнопку ниже 👇",
    {
      parse_mode: "HTML",
      reply_markup: {
        keyboard: [[{ text: "📲 Отправить мой номер", request_contact: true }]],
        resize_keyboard: true,
        one_time_keyboard: true,
      },
    }
  );
}

function getClientHomeKeyboard() {
  return {
    keyboard: [
      [{ text: "🔍 Найти услугу" }, { text: "🔥 Горящие предложения" }],
      [{ text: "🔔 Подписки на отказы" }],
      [{ text: "❤️ Избранное" }, { text: "📄 Бронирования" }],
      [{ text: "📨 Заявки" }, { text: "👤 Мой профиль" }],
      [{ text: "🏢 Стать поставщиком" }],
    ],
    resize_keyboard: true,
  };
}

function buildClientApprovedWelcomeText() {
  return (
    "✅ <b>Аккаунт успешно подтверждён</b>\n\n" +
    "Добро пожаловать в <b>Базу Отказных Туров от TRAVELLA.UZ</b>!\n\n" +
    "Здесь вы можете:\n" +
    "✈️ находить отказные туры и авиабилеты дешевле рынка\n" +
    "🏨 искать отели и туристические услуги\n" +
    "❤️ сохранять предложения в избранное\n" +
    "📨 отправлять быстрые запросы поставщикам\n" +
    "🔓 открывать контакты поставщиков напрямую\n\n" +
    "🔥 Новые предложения появляются ежедневно и быстро разбираются.\n\n" +
    "👇 <b>Начните поиск прямо сейчас</b>"
  );
}

async function showClientHome(ctx) {
  await ctx.reply(buildClientApprovedWelcomeText(), {
    parse_mode: "HTML",
    reply_markup: getClientHomeKeyboard(),
    disable_web_page_preview: true,
  });
}

// ✅ Для идентификации пользователя всегда используем ctx.from.id
function getActorId(ctx) {
  return ctx?.from?.id || ctx?.chat?.id || null;
}

async function trackProviderFunnelFromBot(ctx, eventName, options = {}) {
  try {
    const draft = ctx.session?.serviceDraft || {};
    const actorId = getActorId(ctx);

    let providerId = options.providerId || ctx.session?.__providerFunnelProviderId || null;
    if (!providerId && actorId) {
      providerId = await resolveProviderIdByTelegramChatId(actorId).catch(() => null);
      if (providerId) {
        if (!ctx.session) ctx.session = {};
        ctx.session.__providerFunnelProviderId = providerId;
      }
    }

    const serviceId =
      options.serviceId ||
      draft.id ||
      ctx.session?.awaitingProofForServiceId ||
      null;

    await logProviderFunnelEvent({
      source: "telegram_bot",
      actorRole: "provider",
      actorId,
      telegramChatId: actorId,
      providerId,
      serviceId,
      category: options.category || draft.category || ctx.session?.awaitingProofForCategory || null,
      eventName,
      step: options.step || ctx.session?.state || null,
      status: options.status || null,
      sessionId: actorId ? `tg:${actorId}` : null,
      meta: {
        chat_id: actorId || null,
        provider_id: providerId || null,
        service_id: serviceId || null,
        username: ctx.from?.username || null,
        first_name: ctx.from?.first_name || null,
        ...options.meta,
      },
    });
  } catch (e) {
    console.error("[tg-bot] trackProviderFunnelFromBot error:", e?.message || e);
  }
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ===== "Живая корзина" в одном сообщении =====
const TRASH_MSG_BY_CHAT = new Map(); // chatId -> { chatId, messageId }
const TRASH_ITEMS_BY_CHAT = new Map(); // chatId -> items[]
const ARCHIVE_MSG_BY_CHAT = new Map(); // chatId -> { chatId, messageId }
const ARCHIVE_ITEMS_BY_CHAT = new Map(); // chatId -> items[]
const DRAFT_MSG_BY_CHAT = new Map(); // chatId -> { chatId, messageId }
const DRAFT_ITEMS_BY_CHAT = new Map(); // chatId -> items[]
const PENDING_MSG_BY_CHAT = new Map(); // chatId -> { chatId, messageId }
const PENDING_ITEMS_BY_CHAT = new Map(); // chatId -> items[]


function getArchiveReason(s) {
  const d = pickDetails(s);
  if (String(s?.status || "") === "archived") return "архивировано";
  if (s?.expiration_at) {
    const dt = new Date(s.expiration_at);
    if (!Number.isNaN(dt.getTime()) && dt.getTime() <= Date.now()) return "срок актуальности истёк";
  }
  if (d && d.isActive === false) return "снято с публикации";
  return "неактуально";
}

function buildArchiveListText(items) {
  if (!items.length) {
    return (
      `🗄 <b>Архив отказов</b>\n\n` +
      `Пока пусто. Здесь будут просроченные, снятые вручную и архивные отказы.`
    );
  }

  const lines = items.slice(0, 20).map((s) => {
    const id = s.id;
    const d = pickDetails(s);
    const title = escapeHtml(s.title || d.title || "Услуга");
    const cat = escapeHtml(CATEGORY_LABELS?.[s.category] || s.category || "");
    const reason = escapeHtml(getArchiveReason(s));
    const country = escapeHtml(d.directionCountry || d.country || d.locationCountry || "");
    const city = escapeHtml(d.directionTo || d.toCity || d.city || d.locationCity || "");
    const direction = [country, city].filter(Boolean).join(" / ");
    return (
      `<code>#R${id}</code> <b>${title}</b>` +
      (cat ? `\n📌 ${cat}` : "") +
      (direction ? `\n🌍 ${direction}` : "") +
      `\n⛔ ${reason}`
    );
  });

  return (
    `🗄 <b>Архив отказов</b>\n\n` +
    `Здесь собраны просроченные, снятые вручную и архивные отказы.\n` +
    `Нажмите на номер услуги ниже, чтобы восстановить, продлить или удалить.\n\n` +
    lines.join("\n\n") +
    (items.length > 20 ? `\n\n…и ещё ${items.length - 20} шт.` : "")
  );
}

function buildArchiveListKeyboard(items) {
  const buttons = items.slice(0, 20).map((s) => {
    const d = pickDetails(s);
    const title = String(s.title || d.title || d.hotel || d.hotelName || "").trim();
    const shortTitle = title ? ` · ${title.slice(0, 18)}${title.length > 18 ? "…" : ""}` : "";
    return {
      text: `#R${s.id}${shortTitle}`,
      callback_data: `archive:item:${s.id}`,
    };
  });

  const rows = [];
  for (let i = 0; i < buttons.length; i += 1) rows.push(buttons.slice(i, i + 1));

  rows.push([{ text: "🔄 Обновить архив", callback_data: "archive:open" }]);
  rows.push([{ text: "⬅️ В меню услуг", callback_data: "prov_services:list" }]);
  return { inline_keyboard: rows };
}

function buildDraftListText(items) {
  if (!items.length) {
    return (
      `📝 <b>Черновики</b>

` +
      `Пока пусто. Здесь будут услуги, которые начали создавать через бот или веб, но ещё не опубликовали.`
    );
  }

  const lines = items.slice(0, 20).map((s) => {
    const id = s.id;
    const d = pickDetails(s);
    const title = escapeHtml(s.title || d.title || d.hotel || d.hotelName || "Без названия");
    const cat = escapeHtml(CATEGORY_LABELS?.[s.category] || s.category || "");
    const country = escapeHtml(d.directionCountry || d.country || d.locationCountry || "");
    const city = escapeHtml(d.directionTo || d.toCity || d.city || d.locationCity || "");
    const direction = [country, city].filter(Boolean).join(" / ");
    const created = s.created_at ? escapeHtml(prettyDateTime(s.created_at)) : "";

    return (
      `<code>#R${id}</code> <b>${title}</b>` +
      (cat ? `\n📌 ${cat}` : "") +
      (direction ? `\n🌍 ${direction}` : "") +
      (created ? `\n🕒 Создан: ${created}` : "") +
      `\n📝 Статус: черновик`
    );
  });

  return (
    `📝 <b>Черновики</b>\n\n` +
    `Здесь новые услуги без замечаний модератора. Возвращённые карточки находятся в разделе «Нужны исправления». Нажмите на черновик, чтобы продолжить создание.\n\n` +
    lines.join("\n\n") +
    (items.length > 20 ? `\n\n…и ещё ${items.length - 20} шт.` : "")
  );
}

function buildDraftListKeyboard(items) {
  const buttons = items.slice(0, 20).map((s) => {
    const d = pickDetails(s);
    const title = String(s.title || d.title || d.hotel || d.hotelName || "").trim();
    const shortTitle = title ? ` · ${title.slice(0, 18)}${title.length > 18 ? "…" : ""}` : "";
    return {
      text: `📝 #R${s.id}${shortTitle}`,
      callback_data: `draft:item:${s.id}`,
    };
  });

  const rows = [];
  for (let i = 0; i < buttons.length; i += 1) rows.push(buttons.slice(i, i + 1));

  rows.push([{ text: "🔄 Обновить черновики", callback_data: "drafts:open" }]);
  rows.push([{ text: "🌐 Открыть веб-кабинет", url: `${SITE_URL}/dashboard/services/marketplace?tab=draft&from=tg` }]);
  rows.push([{ text: "⬅️ В меню услуг", callback_data: "prov_services:list" }]);
  return { inline_keyboard: rows };
}

function countDraftFilledFields(svc) {
  return getDraftProgress(svc);
}

function buildDraftProgressBar(filled, total) {
  const safeTotal = Math.max(1, Number(total || 1));
  const percent = Math.round((Number(filled || 0) / safeTotal) * 100);
  const blocks = Math.max(0, Math.min(10, Math.round(percent / 10)));
  return `${"█".repeat(blocks)}${"░".repeat(10 - blocks)} ${percent}%`;
}

function buildDraftDetailText(svc) {
  const d = pickDetails(svc);
  const category = String(svc?.category || "refused_tour").toLowerCase();
  const categoryLabel = CATEGORY_LABELS?.[category] || category || "Услуга";
  const title = require("../utils/bookingFlightDisplay").displayBookingTitle(getCanonicalServiceDisplayTitle(svc, { maxLength: 80 })) || "Без названия";
  const route = [
    firstNonEmptyValue(d.directionFrom, d.fromCity),
    firstNonEmptyValue(d.directionTo, d.toCity, d.city, d.location),
  ].filter(Boolean).map(require("../utils/bookingFlightDisplay").displayCity).join(" → ");
  const objectLabel = category === "refused_flight"
    ? firstNonEmptyValue(d.flightDetails, d.flightNumber, d.airline)
    : firstNonEmptyValue(d.hotel, d.hotelName, d.eventName, d.venue, d.location);
  const dates = [
    firstNonEmptyValue(d.startDate, d.start_date, d.startFlightDate, d.departureFlightDate, d.eventDate),
    firstNonEmptyValue(d.endDate, d.end_date, d.returnDate, d.returnFlightDate, d.endFlightDate),
  ].filter(Boolean).join(" → ");
  const colleaguePrice = firstNonEmptyValue(d.netPrice, d.price, svc?.price);
  const touristPrice = firstNonEmptyValue(d.grossPrice, svc?.gross_price);
  const currency = firstNonEmptyValue(d.currency, svc?.price_currency, svc?.currency, "USD");
  const created = svc?.created_at ? formatTelegramExpiration(svc.created_at) : "";
  const readinessText = require("../utils/telegramDraftReadiness").draftReadiness(svc);

  let html =
    `✏️ <b>Продолжение черновика #R${escapeHtml(svc?.id || "")}</b>\n\n` +
    `📌 <b>${escapeHtml(title)}</b>\n` +
    `🏷 <b>Категория:</b> ${escapeHtml(categoryLabel)}\n` +
    `${escapeHtml(readinessText)}\n`;

  if (route) html += `\n🌍 <b>Маршрут:</b> ${escapeHtml(route)}`;
  if (objectLabel) {
    const objectCaption = category === "refused_flight"
      ? "✈️ <b>Авиаданные:</b>"
      : category === "refused_event_ticket" || category === "refused_ticket"
        ? "🎫 <b>Мероприятие/локация:</b>"
        : "🏨 <b>Отель/объект:</b>";
    html += `\n${objectCaption} ${category === "refused_flight" ? "\n" + require("../utils/telegramBookingLabels").bookingLabelHtml(require("../utils/bookingFlightDisplay").formatFlightDetails(objectLabel)) : escapeHtml(objectLabel)}`;
  }
  if (dates) html += `\n🗓 <b>Даты:</b> ${escapeHtml(dates.split(" → ").map(prettyDateTime).join(" → "))}`;
  html += `\n🤝 <b>Цена для коллег:</b> ${colleaguePrice !== "" ? escapeHtml(String(colleaguePrice)) + " " + escapeHtml(currency) : "не указана"} (внутренняя)`;
  html += `\n💰 <b>Цена для туристов:</b> ${touristPrice !== "" ? escapeHtml(String(touristPrice)) + " " + escapeHtml(currency) : "не указана"}`;
  if ((d.pricePeriod || d.surchargesStatus) && String(currency).toUpperCase() === "USD") {
    html += `\n${escapeHtml(require("../ai/bookingPricing").pricingText({ ...d, category, price: colleaguePrice, grossPrice: touristPrice }))}`;
  }
  if (d.expiration) html += `\n⏳ <b>Актуально до:</b> ${escapeHtml(formatTelegramExpiration(d.expiration))}`;
  if (created) html += `\n🕒 <b>Создан:</b> ${escapeHtml(created)}`;

  html +=
    `\n\n📝 <b>Черновик ещё не опубликован.</b>\n\n${escapeHtml(require("../utils/telegramDraftReadiness").draftNextAction(svc).text)}`;

  return html;
}

function buildDraftDetailKeyboard(serviceId, service) {
  const next = require("../utils/telegramDraftReadiness").draftNextAction(service);
  return {
    inline_keyboard: [
      [{ text: next.label, callback_data: `${next.action}:${serviceId}` }],
      ...(next.action === "draft:continue" ? [] : [[{ text: "✏️ Редактировать", callback_data: `draft:continue:${serviceId}` }]]),
      [{ text: "🌐 Открыть в веб", url: `${SITE_URL}/dashboard/services/marketplace?tab=draft&service_id=${serviceId}&from=tg` }],
      [{ text: "🗑 Удалить черновик", callback_data: `svc_delete:${serviceId}` }],
      [{ text: "⬅️ Назад к черновикам", callback_data: "drafts:open" }],
    ],
  };
}

function buildProviderServiceHeaderHtml(svc, category, details = {}) {
  const status = String(svc?.status || "draft");
  const isPending = status === "pending" || svc?.moderation_status === "pending";
  const isRejected = status === "rejected" || svc?.moderation_status === "rejected";
  const isActual = isServiceActual(details, svc);
  const moderationComment = svc?.moderation_comment || svc?.moderationComment || null;
  const expirationRaw = details.expiration || svc?.expiration || svc?.expiration_at || null;

  let stateLine = "🟢 Активна";
  if (isPending) stateLine = "⏳ На модерации";
  else if (isRejected) stateLine = "❌ Отклонена";
  else if (!isActual) stateLine = "⛔ Неактуальна";
  else if (status === "archived") stateLine = "🗄 В архиве";
  else if (status === "draft") stateLine = "📝 Черновик";

  let html =
    `🧭 <b>Управление услугой</b> <code>#R${escapeHtml(svc?.id || "")}</code>
` +
    `📌 <b>${escapeHtml(CATEGORY_LABELS?.[category] || category || "Услуга")}</b>
` +
    `${escapeHtml(stateLine)}`;

  if (expirationRaw) {
    html += `
⏳ <b>Актуально до:</b> ${escapeHtml(prettyDateTime(expirationRaw))}`;
  }

  if (isRejected && moderationComment) {
    html += `
📝 <b>Причина:</b> ${escapeHtml(moderationComment)}`;
  }

  html +=
    `

💡 <b>Действия:</b> можно редактировать, продлить срок, снять с публикации, отправить в архив или удалить.`;

  return html;
}


function firstNonEmptyValue(...values) {
  for (const value of values) {
    if (value === undefined || value === null) continue;
    const s = String(value).trim();
    if (s) return s;
  }
  return "";
}

function buildProviderCompactManageCardHtml(svc, category, details = {}, additionalContact = "") {
  const status = String(svc?.status || "draft").toLowerCase();
  const isPending = status === "pending" || svc?.moderation_status === "pending";
  const isRejected = status === "rejected" || svc?.moderation_status === "rejected";
  const isActual = isServiceActual(details, svc);

  let stateLine = "🟢 Активна";
  if (isPending) stateLine = "⏳ На модерации";
  else if (isRejected) stateLine = "❌ Отклонена";
  else if (!isActual) stateLine = "⛔ Неактуальна";
  else if (status === "archived") stateLine = "🗄 В архиве";
  else if (status === "draft") stateLine = "📝 Черновик";

  const title = firstNonEmptyValue(
    svc?.title,
    details.title,
    details.hotelName,
    details.hotel,
    CATEGORY_LABELS?.[category],
    category,
    "Услуга"
  );

  const country = firstNonEmptyValue(
    details.directionCountry,
    details.country,
    details.locationCountry,
    details.toCountry
  );

  const city = firstNonEmptyValue(
    details.directionTo,
    details.toCity,
    details.city,
    details.locationCity,
    details.directionCity
  );

  const start = firstNonEmptyValue(
    details.startDate,
    details.start_date,
    details.checkIn,
    details.checkInDate,
    details.checkinDate,
    details.departureFlightDate,
    details.eventDate,
    svc?.start_date
  );

  const end = firstNonEmptyValue(
    details.endDate,
    details.end_date,
    details.checkOut,
    details.checkOutDate,
    details.checkoutDate,
    details.returnFlightDate,
    svc?.end_date
  );

  const nights = firstNonEmptyValue(details.nights, details.nightCount);
  const price = pickPrice(details, svc, "provider");
  const currency = firstNonEmptyValue(
    details.currency,
    details.priceCurrency,
    details.price_currency,
    svc?.price_currency,
    PRICE_CURRENCY
  );

  const lines = [
    `🧭 <b>Управление услугой</b> <code>#R${escapeHtml(svc?.id || "")}</code>`,
    `📌 <b>${escapeHtml(CATEGORY_LABELS?.[category] || category || "Услуга")}</b>`,
    `${escapeHtml(stateLine)}`,
    "",
    `📝 <b>${escapeHtml(title)}</b>`,
  ];

  const direction = [country, city].filter(Boolean).join(" / ");
  if (direction) lines.push(`🌍 ${escapeHtml(direction)}`);

  if (start || end) {
    lines.push(`🗓 ${escapeHtml(prettyDateTime(start || "—"))} → ${escapeHtml(prettyDateTime(end || "—"))}`);
  }

  if (nights) lines.push(`🌙 ${escapeHtml(nights)} ноч.`);
  if (price !== null && price !== undefined && String(price).trim() !== "") {
    lines.push(`💰 ${escapeHtml(price)} ${escapeHtml(currency)}`);
  }

  if (additionalContact) lines.push(`📝 <b>Дополнительный контакт</b>: ${escapeHtml(additionalContact)}`);

  lines.push("", "💡 Выберите действие ниже.");

  return lines.join("\n");
}


function buildArchiveItemIntroHtml(svc, serviceId) {
  const d = pickDetails(svc || {});
  const category = svc?.category || svc?.type || "refused_tour";
  const reason = svc ? getArchiveReason(svc) : "архив";

  let html =
    `🗄 <b>Архивная услуга</b> <code>#R${escapeHtml(serviceId)}</code>
` +
    `📌 <b>${escapeHtml(CATEGORY_LABELS?.[category] || category || "Услуга")}</b>
` +
    `ℹ️ <b>Почему в архиве:</b> ${escapeHtml(reason)}`;

  const expirationRaw = d.expiration || svc?.expiration || svc?.expiration_at || null;
  if (expirationRaw) {
    html += `
⏳ <b>Было актуально до:</b> ${escapeHtml(prettyDateTime(expirationRaw))}`;
  }

  html +=
    `

♻️ Чтобы снова показать услугу клиентам, нажмите <b>Вернуть</b> или сначала отредактируйте данные.`;

  return html;
}

async function fetchArchiveItems(ctx) {
  const actorId = getActorId(ctx);
  const r = await axios.get(`/api/telegram/provider/${actorId}/services/archive`);
  return r?.data?.services || r?.data?.items || [];
}

async function fetchDraftItems(ctx) {
  const actorId = getActorId(ctx);
  const r = await axios.get(`/api/telegram/provider/${actorId}/services/drafts`);
  return r?.data?.services || r?.data?.items || [];
}

async function fetchPendingItems(ctx) {
  const actorId = getActorId(ctx);
  const r = await axios.get(`/api/telegram/provider/${actorId}/services/pending`);
  return r?.data?.services || r?.data?.items || [];
}

async function fetchProviderServiceCounters(ctx) {
  try {
    const actorId = getActorId(ctx);
    if (!actorId) return { draft: 0, pending: 0, archive: 0, trash: 0 };

    const [draftRes, pendingRes, archiveRes, trashRes, correctionRes] = await Promise.allSettled([
      axios.get(`/api/telegram/provider/${actorId}/services/drafts`),
      axios.get(`/api/telegram/provider/${actorId}/services/pending`),
      axios.get(`/api/telegram/provider/${actorId}/services/archive`),
      axios.get(`/api/telegram/provider/${actorId}/services/deleted`),
      (async()=>{const pid=await resolveProviderIdByTelegramChatId(actorId);if(!pid)throw new Error("provider not linked");return correctionCounts(pool,pid);})(),
    ]);

    const draftItems =
      draftRes.status === "fulfilled"
        ? draftRes.value?.data?.services || draftRes.value?.data?.items || []
        : [];
    const pendingItems =
      pendingRes.status === "fulfilled"
        ? pendingRes.value?.data?.services || pendingRes.value?.data?.items || []
        : [];
    const archiveItems =
      archiveRes.status === "fulfilled"
        ? archiveRes.value?.data?.services || archiveRes.value?.data?.items || []
        : [];
    const trashItems =
      trashRes.status === "fulfilled"
        ? trashRes.value?.data?.services || trashRes.value?.data?.items || []
        : [];

    return {
      corrections: correctionRes.status === "fulfilled" ? correctionRes.value : null,
      draft: Array.isArray(draftItems) ? draftItems.length : 0,
      pending: Array.isArray(pendingItems) ? pendingItems.length : 0,
      archive: Array.isArray(archiveItems) ? archiveItems.length : 0,
      trash: Array.isArray(trashItems) ? trashItems.length : 0,
    };
  } catch {
    return { draft: 0, pending: 0, archive: 0, trash: 0 };
  }
}

function draftButtonLabel(count = 0) {
  const n = Number(count || 0);
  return n > 0 ? `📝 Черновики (${n})` : "📝 Черновики";
}

function pendingButtonLabel(count = 0) {
  const n = Number(count || 0);
  return n > 0 ? `🕓 На модерации (${n})` : "🕓 На модерации";
}

function archiveButtonLabel(count = 0) {
  const n = Number(count || 0);
  return n > 0 ? `🗄 Архив (${n})` : "🗄 Архив";
}

function trashButtonLabel(count = 0) {
  const n = Number(count || 0);
  return n > 0 ? `🧺 Корзина (${n})` : "🧺 Корзина";
}

function buildPendingListText(items) {
  if (!items.length) {
    return (
      `🕓 <b>На модерации</b>\n\n` +
      `Пока пусто. Здесь будут услуги, которые отправлены на проверку администратору.`
    );
  }

  const lines = items.slice(0, 20).map((s) => {
    const id = s.id;
    const d = pickDetails(s);
    const title = escapeHtml(s.title || d.title || d.hotel || d.hotelName || "Без названия");
    const cat = escapeHtml(CATEGORY_LABELS?.[s.category] || s.category || "");
    const country = escapeHtml(d.directionCountry || d.country || d.locationCountry || "");
    const city = escapeHtml(d.directionTo || d.toCity || d.city || d.locationCity || "");
    const direction = [country, city].filter(Boolean).join(" / ");
    const submitted = s.submitted_at ? escapeHtml(prettyDateTime(s.submitted_at)) : "";

    return (
      `<code>#R${id}</code> <b>${title}</b>` +
      (cat ? `\n📌 ${cat}` : "") +
      (direction ? `\n🌍 ${direction}` : "") +
      (submitted ? `\n🕒 Отправлено: ${submitted}` : "") +
      `\n🕓 Статус: ${s.correction_phase === "returned" ? "на повторной проверке" : "на модерации"}`
    );
  });

  return (
    `🕓 <b>На модерации</b>\n\n` +
    `Эти услуги уже отправлены администратору. Пока идёт проверка, редактирование лучше не начинать: после правок услуга вернётся в черновик.\n\n` +
    lines.join("\n\n") +
    (items.length > 20 ? `\n\n…и ещё ${items.length - 20} шт.` : "")
  );
}

function buildPendingListKeyboard(items) {
  const buttons = items.slice(0, 20).map((s) => {
    const d = pickDetails(s);
    const title = String(s.title || d.title || d.hotel || d.hotelName || "").trim();
    const shortTitle = title ? ` · ${title.slice(0, 18)}${title.length > 18 ? "…" : ""}` : "";
    return {
      text: `🕓 #R${s.id}${shortTitle}`,
      callback_data: `pending:item:${s.id}`,
    };
  });

  const rows = [];
  for (let i = 0; i < buttons.length; i += 1) rows.push(buttons.slice(i, i + 1));

  rows.push([{ text: "🔄 Обновить", callback_data: "pending:open" }]);
  rows.push([{ text: "🌐 Открыть веб-кабинет", url: `${SITE_URL}/dashboard/services/marketplace?tab=pending&from=tg` }]);
  rows.push([{ text: "⬅️ В меню услуг", callback_data: "prov_services:list" }]);
  return { inline_keyboard: rows };
}

async function renderPending(ctx) {
  const chatId = ctx.chat?.id || ctx.update?.callback_query?.message?.chat?.id;
  const items = await fetchPendingItems(ctx);
  PENDING_ITEMS_BY_CHAT.set(String(chatId), items);

  await safeReply(ctx, buildPendingListText(items), {
    parse_mode: "HTML",
    reply_markup: buildPendingListKeyboard(items),
    disable_web_page_preview: true,
  });
}

async function renderDrafts(ctx) {
  const chatId = ctx.chat?.id || ctx.update?.callback_query?.message?.chat?.id;
  const items = await fetchDraftItems(ctx);
  DRAFT_ITEMS_BY_CHAT.set(String(chatId), items);

  const text = buildDraftListText(items);
  const reply_markup = buildDraftListKeyboard(items);
  const canEditFromCallback = Boolean(ctx.update?.callback_query?.message?.message_id);
  const saved = DRAFT_MSG_BY_CHAT.get(String(chatId));
  const messageIdToEdit = saved?.messageId;

  if (canEditFromCallback) {
    try {
      await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup });
      const mid = ctx.update.callback_query.message.message_id;
      DRAFT_MSG_BY_CHAT.set(String(chatId), { chatId, messageId: mid });
      return;
    } catch {}
  }

  if (messageIdToEdit) {
    try {
      await ctx.telegram.editMessageText(chatId, messageIdToEdit, undefined, sanitizeTelegramText(text), {
        parse_mode: "HTML",
        reply_markup,
      });
      return;
    } catch {
      DRAFT_MSG_BY_CHAT.delete(String(chatId));
    }
  }

  const sent = await ctx.reply(text, { parse_mode: "HTML", reply_markup });
  if (sent?.message_id) DRAFT_MSG_BY_CHAT.set(String(chatId), { chatId, messageId: sent.message_id });
}

async function renderArchive(ctx) {
  const chatId = ctx.chat?.id || ctx.update?.callback_query?.message?.chat?.id;
  const items = await fetchArchiveItems(ctx);
  ARCHIVE_ITEMS_BY_CHAT.set(String(chatId), items);

  const text = buildArchiveListText(items);
  const reply_markup = buildArchiveListKeyboard(items);
  const canEditFromCallback = Boolean(ctx.update?.callback_query?.message?.message_id);
  const saved = ARCHIVE_MSG_BY_CHAT.get(String(chatId));
  const messageIdToEdit = saved?.messageId;

  if (canEditFromCallback) {
    try {
      await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup });
      const mid = ctx.update.callback_query.message.message_id;
      ARCHIVE_MSG_BY_CHAT.set(String(chatId), { chatId, messageId: mid });
      return;
    } catch {}
  }

  if (messageIdToEdit) {
    try {
      await ctx.telegram.editMessageText(chatId, messageIdToEdit, undefined, sanitizeTelegramText(text), {
        parse_mode: "HTML",
        reply_markup,
      });
      return;
    } catch {
      ARCHIVE_MSG_BY_CHAT.delete(String(chatId));
    }
  }

  const sent = await ctx.reply(text, { parse_mode: "HTML", reply_markup });
  if (sent?.message_id) ARCHIVE_MSG_BY_CHAT.set(String(chatId), { chatId, messageId: sent.message_id });
}

function buildTrashListText(items) {
  if (!items.length) {
    return `🧺 <b>Корзина удалённых услуг</b>\n\nКорзина пуста.`;
  }

  const lines = items.slice(0, 20).map((s, idx) => {
    const id = s.id;
    const title = escapeHtml(s.title || "Услуга");
    const cat = escapeHtml(s.category || "");
    const deletedAt = s.deleted_at ? new Date(s.deleted_at).toLocaleString("ru-RU") : "";
    return (
      `${idx + 1}) <code>#${id}</code> — <b>${title}</b>` +
      (cat ? `\n   📌 <i>${cat}</i>` : "") +
      (deletedAt ? `\n   🕒 <i>${escapeHtml(deletedAt)}</i>` : "")
    );
  });

  return (
    `🧺 <b>Корзина удалённых услуг</b>\n\n` +
    `Нажмите на услугу ниже 👇\n\n` +
    lines.join("\n\n") +
    (items.length > 20 ? `\n\n…и ещё ${items.length - 20} шт.` : "")
  );
}

function pickDetails(s) {
  const d = s?.details;
  if (!d) return {};
  if (typeof d === "object") return d;
  if (typeof d === "string") {
    try { return JSON.parse(d); } catch { return {}; }
  }
  return {};
}

function formatMoney(v) {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v);
  if (!Number.isFinite(n)) return escapeHtml(String(v));
  return escapeHtml(n.toLocaleString("ru-RU"));
}

function buildTrashItemText(s) {
  const id = s.id;
  const cat = escapeHtml(s.category || "");
  const title = escapeHtml(s.title || "Услуга");

  const d = pickDetails(s);

  // hotel / accommodation / price (под разные формы)
  const hotel =
    d.hotelName || d.hotel || d.hotel_title || d.hotelTitle || "";
  const acc =
    d.accommodation || d.roomCategory || d.room || d.placement || "";
  const price =
    d.netPrice ?? d.price ?? s.price ?? "";

  // направление (если есть)
  const dir =
    [d.directionCountry, d.directionTo, d.city, d.directionFrom]
      .filter(Boolean)
      .join(" / ");

  const deletedAt = s.deleted_at
    ? new Date(s.deleted_at).toLocaleString("ru-RU")
    : "";

  let text =
    `🧺 <b>Выбрана услуга</b>\n\n` +
    `🧾 <b>ID:</b> <code>#${id}</code>\n` +
    (cat ? `📌 <b>Категория:</b> <b>${cat}</b>\n` : "") +
    `🧳 <b>${title}</b>\n`;

  if (dir) text += `📍 <b>Направление:</b> ${escapeHtml(dir)}\n`;
  if (hotel) text += `🏨 <b>Отель:</b> ${escapeHtml(hotel)}\n`;
  if (acc) text += `🛏 <b>Размещение:</b> ${escapeHtml(acc)}\n`;
  if (price !== "") text += `💰 <b>Цена:</b> ${formatMoney(price)}\n`;
  if (deletedAt) text += `🕒 <b>Удалено:</b> ${escapeHtml(deletedAt)}\n`;

  text += `\nЧто сделать?`;
  return text;
}

function buildTrashListKeyboard(items) {
  const buttons = items.slice(0, 20).map((s) => ({
    text: `#${s.id}`,
    callback_data: `trash:item:${s.id}`,
  }));

  const rows = [];
  for (let i = 0; i < buttons.length; i += 2) {
    rows.push(buttons.slice(i, i + 2));
  }

  // можно добавить "обновить"
  rows.push([{ text: "🔄 Обновить", callback_data: "trash:open" }]);
  rows.push([{ text: "⬅️ В меню", callback_data: "trash:menu" }]);

  return { inline_keyboard: rows };
}

async function fetchTrashItems(ctx) {
  const actorId = getActorId(ctx);
  const r = await axios.get(`/api/telegram/provider/${actorId}/services/deleted`);
  return r?.data?.services || r?.data?.items || [];
}

async function renderTrash(ctx, opts = {}) {
  const chatId = ctx.chat?.id || ctx.update?.callback_query?.message?.chat?.id;
  
  const items = await fetchTrashItems(ctx);
  TRASH_ITEMS_BY_CHAT.set(String(chatId), items);
  
  const text = buildTrashListText(items);
  const reply_markup = buildTrashListKeyboard(items);

  // если пришли из callback — можно редактировать текущее сообщение
  const canEditFromCallback = Boolean(ctx.update?.callback_query?.message?.message_id);

  // если у нас запомнено messageId корзины — пытаемся редактировать именно его
  const saved = TRASH_MSG_BY_CHAT.get(String(chatId));
  const messageIdToEdit = saved?.messageId;

  // 1) Если вызываем из callback и сообщение то самое — просто editMessageText
  if (canEditFromCallback) {
    try {
      await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup });
      // запомним message_id текущего сообщения как "корзина"
      const mid = ctx.update.callback_query.message.message_id;
      TRASH_MSG_BY_CHAT.set(String(chatId), { chatId, messageId: mid });
      return;
    } catch (e) {
      // если редактирование не удалось — fallback на отправку нового
    }
  }

  // 2) Если у нас есть сохранённый messageId корзины — пробуем редактировать его через API
  if (messageIdToEdit) {
    try {
      await ctx.telegram.editMessageText(chatId, messageIdToEdit, undefined, sanitizeTelegramText(text), {
        parse_mode: "HTML",
        reply_markup,
      });
      return;
    } catch (e) {
      // не удалось (сообщение удалено/устарело) — отправим новое и перезапомним
      TRASH_MSG_BY_CHAT.delete(String(chatId));
    }
  }

  // 3) Иначе отправляем новое сообщение и запоминаем
  const sent = await ctx.reply(text, { parse_mode: "HTML", reply_markup });
  if (sent?.message_id) {
    TRASH_MSG_BY_CHAT.set(String(chatId), { chatId, messageId: sent.message_id });
  }
}

async function safeReply(ctx, text, extra) {
  const uid = ctx.from?.id;
  const chatId = ctx.chat?.id || uid;

  async function sendViaReply() {
    // ВАЖНО: не используем ctx.reply, потому что он обёрнут middleware-обёрткой
    // и «глотает» ошибки (возвращает null), ломая fallback-логику.
    if (!chatId) throw new Error("NO_CHAT_ID_FOR_REPLY");
    return bot.telegram.sendMessage(chatId, text, extra);
  }

  async function sendViaDM() {
    if (!uid) throw new Error("NO_USER_ID");
    return bot.telegram.sendMessage(uid, text, extra);
  }

  try {
    return await sendViaReply();
  } catch (e1) {
    try {
      return await sendViaDM();
    } catch (e2) {
      const msg = String(e2?.message || e1?.message || "");
      const code = e2?.code || e1?.code;

      const isConnReset =
        code === "ECONNRESET" ||
        msg.includes("ECONNRESET") ||
        msg.includes("network") ||
        msg.includes("FetchError");

      if (!isConnReset) throw e2;

      await new Promise((r) => setTimeout(r, 600));

      if (uid) return bot.telegram.sendMessage(uid, text, extra);
      throw e2;
    }
  }
}

// Если фото не отправилось — падаем в текст.
function stripTelegramHtml(input) {
  return String(input || "")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<\/p\s*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function compactTelegramCaption(input, maxLen = 950) {
  const raw = String(input || "").trim();
  if (raw.length <= maxLen) return raw;

  const cut = raw.slice(0, maxLen);
  const lastNl = cut.lastIndexOf("\n");
  const safeCut = lastNl > 250 ? cut.slice(0, lastNl) : cut;

  return `${safeCut.trim()}\n\n👁 Нажмите «Подробнее» или откройте в кабинете.`;
}

// Если фото не отправилось — падаем в текст.
// ВАЖНО: Telegram caption ограничен 1024 символами.
// Нельзя резать HTML на 1024 вслепую: можно разорвать <b>/<a>/<code> и получить raw HTML в чате.
async function safeReplyWithPhoto(ctx, photo, caption, extra = {}) {
  const cap = compactTelegramCaption(caption, 950);
  if (ctx.chat?.type === "private" && caption?.includes("<b>Дополнительный контакт</b>") && cap !== caption) {
    return safeReply(ctx, caption, { parse_mode: "HTML", ...extra });
  }

  const send = async (opts) => {
    // ВАЖНО: не используем ctx.replyWithPhoto (middleware глотает ошибки).
    const chatId = ctx.chat?.id || ctx.from?.id;
    if (!chatId) throw new Error("NO_USER_ID");
    return bot.telegram.sendPhoto(chatId, photo, opts);
  };

  try {
    const opts = { caption: cap, parse_mode: "HTML", ...extra };
    return await send(opts);
  } catch (e1) {
    const desc =
      e1?.response?.description ||
      e1?.response?.data?.description ||
      e1?.message ||
      "";

    const isEntities = String(desc).toLowerCase().includes("can't parse entities");

    if (isEntities) {
      try {
        const opts2 = {
          ...extra,
          caption: stripTelegramHtml(cap).slice(0, 950),
        };
        delete opts2.parse_mode;
        return await send(opts2);
      } catch (e2) {
        console.error("[tg-bot] safeReplyWithPhoto failed (fallback also failed):",
          e2?.response?.data || e2?.message || e2
        );
      }
    } else {
      console.error("[tg-bot] safeReplyWithPhoto failed:",
        e1?.response?.data || e1?.message || e1
      );
    }

    const textExtra = { ...extra };
    delete textExtra.parse_mode;
    return await safeReply(ctx, stripTelegramHtml(cap) || "(фото)", textExtra);
  }
}

function statusLabelForManager(status) {
  return status === "accepted"
    ? "✅ Принято"
    : status === "booked"
    ? "⏳ Забронировано"
    : status === "rejected"
    ? "❌ Отклонено"
    : "🆕 Новый";
}

function parseManagerDirectReply(text) {
  if (!text) return null;
  const s = String(text).trim();

  // Форматы:
  // #123 текст
  // #123: текст
  // #123 - текст
  const m = s.match(/^#(\d+)\s*[:\-]?\s+([\s\S]+)$/);
  if (!m) return null;

  return {
    requestId: Number(m[1]),
    message: String(m[2] || "").trim(),
  };
}

function formatTashkentTime(ts) {
  try {
    if (!ts) return "";
    const d = new Date(ts);
    // Asia/Tashkent (UTC+5), 24h
    const parts = new Intl.DateTimeFormat("ru-RU", {
      timeZone: "Asia/Tashkent",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
    return parts; // например: 15.01.2026, 13:05
  } catch {
    return "";
  }
}

function replaceStatusLine(text, newStatusLabel) {
  if (typeof text !== "string") return text;

  // если строка статуса уже есть — заменяем
  if (text.includes("\nСтатус: ")) {
    return text.replace(
      /\nСтатус:\s.*(\n|$)/,
      `\nСтатус: ${newStatusLabel}\n`
    );
  }

  // если нет — аккуратно добавляем после заголовка
  return text.replace(
    /\n\n/,
    `\n\nСтатус: ${newStatusLabel}\n`
  );
}


/* ===================== EDIT WIZARD NAV (svc_edit_*) ===================== */

function editWizNavKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [{ text: "⏭ Пропустить", callback_data: "svc_edit:skip" }],
        [
          { text: "⬅️ Назад", callback_data: "svc_edit_back" },
          { text: "❌ Отмена", callback_data: "svc_edit_cancel" },
        ],
      ],
    },
  };
}


function editWizYesNoKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [
          { text: "✅ Да", callback_data: "svc_edit_bool:yes" },
          { text: "❌ Нет", callback_data: "svc_edit_bool:no" },
        ],
        [{ text: "⏭ Пропустить", callback_data: "svc_edit:skip" }],
        [
          { text: "⬅️ Назад", callback_data: "svc_edit_back" },
          { text: "❌ Отмена", callback_data: "svc_edit_cancel" },
        ],
      ],
    },
  };
}

function editWizKeyboardForPrompt(message = "") {
  const s = String(message || "").toLowerCase();
  return /да\s*\/\s*нет|ответьте\s+да\s*\/\s*нет|\?\s*\(текущее:/.test(s)
    ? editWizYesNoKeyboard()
    : editWizNavKeyboard();
}


function editConfirmKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [{ text: "💾 Сохранить", callback_data: "svc_edit_save" }],
        [{ text: "✏️ Продолжить редактирование", callback_data: "svc_edit_continue" }],
        [{ text: "❌ Отмена", callback_data: "svc_edit_cancel" }],
      ],
    },
  };
}


function editImagesKeyboard(images = []) {
  const rows = [];

  if (images.length) {
    const delRow = images.map((_, i) => ({
      text: `❌ ${i + 1}`,
      callback_data: `svc_edit_img_remove:${i}`,
    }));
    rows.push(delRow);
    rows.push([{ text: "🧹 Очистить все", callback_data: "svc_edit_img_clear" }]);
  }

  rows.push([
    { text: "⬅️ Назад", callback_data: "svc_edit_back" },
    { text: "✅ Готово", callback_data: "svc_edit_img_done" },
  ]);

  return {
    reply_markup: {
      inline_keyboard: rows,
    },
  };
}

function buildEditImagesKeyboard(draft) {
  const images = Array.isArray(draft?.images) ? draft.images : [];
  const rows = [];

  // Кнопки удаления по индексу (ограничим до 8, чтобы не раздувать клавиатуру)
  const max = Math.min(images.length, 8);
  if (max > 0) {
    const btns = [];
    for (let i = 0; i < max; i++) {
      btns.push(Markup.button.callback(`❌ ${i + 1}`, `svc_edit_img_remove:${i}`));
      // по 4 в ряд
      if (btns.length === 4) {
        rows.push(btns.splice(0, btns.length));
      }
    }
    if (btns.length) rows.push(btns);
  }

  rows.push([
    Markup.button.callback("🧹 Очистить все", "svc_edit_img_clear"),
    Markup.button.callback("✅ Готово", "svc_edit_img_done"),
  ]);

  return Markup.inlineKeyboard(rows);
}

async function handleSvcEditWizardPhoto(ctx) {
  // В проекте сейчас "источник правды" для редактирования — ctx.session.serviceDraft
  // (promptEditState() берёт данные оттуда). Поэтому здесь поддерживаем оба варианта.
  const step = String(ctx.session?.editWiz?.step || ctx.session?.state || "");
  const draft = ctx.session?.serviceDraft || ctx.session?.editDraft;

  if (step !== "svc_edit_images" || !draft) return false;

  const photos = ctx.message?.photo;
  if (!Array.isArray(photos) || photos.length === 0) {
    await safeReply(ctx, "⚠️ Пришлите фото (как изображение), чтобы добавить его к услуге.");
    return true;
  }

  // Берём самый большой размер
  const best = photos[photos.length - 1];
  const fileId = best?.file_id;
  if (!fileId) {
    await safeReply(ctx, "⚠️ Не удалось получить file_id. Попробуйте отправить фото ещё раз.");
    return true;
  }

  const tgRef = `tg:${fileId}`;
  if (!Array.isArray(draft.images)) draft.images = [];
  draft.images.push(tgRef);

  const count = draft.images.length;
  await safeReply(
    ctx,
    `✅ Фото добавлено. Сейчас в услуге: ${count} шт.\n\nОтправьте ещё фото или нажмите «✅ Готово».`,
    buildEditImagesKeyboard(draft)
  );

  return true;
}

async function promptEditState(ctx, state) {
  const draft = ctx.session?.serviceDraft || {};

  switch (state) {

    case "svc_edit_title":
      await safeReply(
        ctx,
        `📝 Название (текущее: ${draft.title || "(пусто)"}).\nВведите новую или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    /* ===================== EVENT / TICKET ===================== */

    case "svc_edit_ticket_country":
      await safeReply(
        ctx,
        `🌍 Страна (текущее: ${draft.country || "(пусто)"}).\nВведите новую или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    case "svc_edit_ticket_city":
      await safeReply(
        ctx,
        `🏙 Город события (текущее: ${draft.toCity || "(пусто)"}).\nВведите новый или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    case "svc_edit_ticket_date":
      await safeReply(
        ctx,
        `📅 Дата события (текущее: ${draft.startDate || "(пусто)"}).\nФормат YYYY-MM-DD или YYYY.MM.DD, или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    /* ===================== FLIGHT ===================== */

    case "svc_edit_flight_country":
      await safeReply(
        ctx,
        `🌍 Страна (текущее: ${draft.country || "(пусто)"}).\nВведите новую или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    case "svc_edit_flight_from":
      await safeReply(
        ctx,
        `🛫 Город вылета (текущее: ${draft.fromCity || "(пусто)"}).\nВыберите город или нажмите «✍️ Свой вариант»:`,
        departureCityChoiceKeyboard("edit", "flight")
      );
      return;

    case "svc_edit_flight_to":
      await safeReply(
        ctx,
        `🛬 Город прибытия (текущее: ${draft.toCity || "(пусто)"}).\nВведите новый или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    case "svc_edit_flight_type":
      await safeReply(
        ctx,
        `✈️ Тип перелёта (текущее: ${draft.flightType === "round_trip" ? "туда-обратно" : "в одну сторону"}).\nВыберите тип или нажмите «⏭ Пропустить»:`,
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "➡️ В одну сторону", callback_data: "svc_edit_flight_type:one_way" }],
              [{ text: "🔁 Туда-обратно", callback_data: "svc_edit_flight_type:round_trip" }],
              [{ text: "⏭ Пропустить", callback_data: "svc_edit:skip" }],
              [
                { text: "⬅️ Назад", callback_data: "svc_edit_back" },
                { text: "❌ Отмена", callback_data: "svc_edit_cancel" },
              ],
            ],
          },
        }
      );
      return;

    case "svc_edit_flight_departure":
      await safeReply(
        ctx,
        `🛫 Дата рейса вылета (текущее: ${draft.departureFlightDate || "(нет)"}).\nВведите YYYY-MM-DD или YYYY.MM.DD, или "нет" чтобы убрать, или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    case "svc_edit_flight_return":
      await safeReply(
        ctx,
        `🛬 Дата рейса обратно (текущее: ${draft.returnFlightDate || "(нет)"}).\nВведите YYYY-MM-DD или YYYY.MM.DD, или "нет" чтобы убрать, или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    case "svc_edit_flight_airline":
      // Legacy state: airline is no longer a separate product step.
      await safeReply(
        ctx,
        `✈️ Детали рейса (текущее: ${draft.flightDetails || "(нет)"}).
Укажите номер/дату/время/авиакомпанию в одном поле, или "нет" чтобы убрать, или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    case "svc_edit_flight_details":
      await safeReply(
        ctx,
        `✈️ Детали рейса (текущее: ${draft.flightDetails || "(нет)"}).\nВведите текст, или "нет" чтобы убрать, или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    /* ===================== TOUR ===================== */

    case "svc_edit_tour_country":
      await safeReply(
        ctx,
        `🌍 Страна направления (текущее: ${draft.country || "(пусто)"}).\nВыберите страну или нажмите «✍️ Свой вариант»:`,
        countryChoiceKeyboard("edit")
      );
      return;

    case "svc_edit_tour_from":
      await safeReply(
        ctx,
        `🛫 Город вылета (текущее: ${draft.fromCity || "(пусто)"}).\nВыберите город или нажмите «✍️ Свой вариант»:`,
        departureCityChoiceKeyboard("edit", "tour")
      );
      return;

    case "svc_edit_tour_to":
      await safeReply(
        ctx,
        `🛬 Город прибытия (текущее: ${draft.toCity || "(пусто)"}).\nВведите новый или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    case "svc_edit_tour_start":
      await safeReply(
        ctx,
        `📅 Дата начала (текущее: ${draft.startDate || "(пусто)"}).\nФормат YYYY-MM-DD или YYYY.MM.DD, или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    case "svc_edit_tour_end":
      await safeReply(
        ctx,
        `📅 Дата окончания (текущее: ${draft.endDate || "(пусто)"}).\nФормат YYYY-MM-DD или YYYY.MM.DD, или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    case "svc_edit_tour_hotel":
      await safeReply(
        ctx,
        `🏨 Отель (текущее: ${draft.hotel || "(пусто)"}).\nВведите новый или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    case "svc_edit_tour_accommodation":
      await safeReply(
        ctx,
        `🛏 Размещение (текущее: ${accommodationFullLabel(draft.accommodation) || "(пусто)"}).\nВыберите вариант или нажмите «✍️ Свой вариант»:`,
        accommodationChoiceKeyboard("edit", "tour")
      );
      return;

    case "svc_edit_tour_roomcat":
      await safeReply(
        ctx,
        `⭐️ Категория номера (текущее: ${draft.roomCategory || "(пусто)"}).\nВыберите вариант или нажмите «✍️ Свой вариант»:`,
        roomCategoryChoiceKeyboard("edit", "tour")
      );
      return;

    case "svc_edit_tour_food":
      await safeReply(
        ctx,
        `🍽 Питание (текущее: ${mealFullLabel(draft.food) || "(пусто)"}).\nВыберите вариант или нажмите «✍️ Свой вариант»:`,
        mealChoiceKeyboard("edit", "tour")
      );
      return;

    case "svc_edit_tour_transfer":
      await safeReply(
        ctx,
        `🚐 Трансфер включён? (текущее: ${draft.transferIncluded || draft.transfer ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;
      
    case "svc_edit_tour_insurance":
      await safeReply(
        ctx,
        `🛡 Страховка включена? (текущее: ${draft.insuranceIncluded ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    case "svc_edit_tour_visa":
      await safeReply(
        ctx,
        `🛂 Виза включена? (текущее: ${draft.visaIncluded ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;
    
    case "svc_edit_tour_early_checkin":
      await safeReply(
        ctx,
        `🏨 Раннее заселение? (текущее: ${draft.earlyCheckIn ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;
    
    case "svc_edit_tour_fast_track":
      await safeReply(
        ctx,
        `🛬 Arrival Fast Track? (текущее: ${draft.arrivalFastTrack ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
  return;

    /* ===================== HOTEL ===================== */

    case "svc_edit_hotel_country":
      await safeReply(
        ctx,
        `🌍 Страна (текущее: ${draft.country || "(пусто)"}).\nВыберите страну или нажмите «✍️ Свой вариант»:`,
        countryChoiceKeyboard("edit")
      );
      return;

    case "svc_edit_hotel_city":
      await safeReply(
        ctx,
        `🏙 Город (текущее: ${draft.toCity || "(пусто)"}).\nВведите новый или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    case "svc_edit_hotel_name":
      await safeReply(
        ctx,
        `🏨 Отель (текущее: ${draft.hotel || "(пусто)"}).\nВведите новый или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    case "svc_edit_hotel_checkin":
      await safeReply(
        ctx,
        `📅 Дата заезда (текущее: ${draft.startDate || "(пусто)"}).\nYYYY-MM-DD или YYYY.MM.DD или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    case "svc_edit_hotel_checkout":
      await safeReply(
        ctx,
        `📅 Дата выезда (текущее: ${draft.endDate || "(пусто)"}).\nYYYY-MM-DD или YYYY.MM.DD или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    case "svc_edit_hotel_roomcat":
      await safeReply(
        ctx,
        `⭐️ Категория номера (текущее: ${draft.roomCategory || "(пусто)"}).\nВыберите вариант или нажмите «✍️ Свой вариант»:`,
        roomCategoryChoiceKeyboard("edit", "hotel")
      );
      return;
    
    case "svc_edit_hotel_accommodation":
      await safeReply(
        ctx,
        `🛏 Размещение (текущее: ${accommodationFullLabel(draft.accommodation) || "(пусто)"}).\nВыберите вариант или нажмите «✍️ Свой вариант»:`,
        accommodationChoiceKeyboard("edit", "hotel")
      );
      return;
    
    case "svc_edit_hotel_food":
      await safeReply(
        ctx,
        `🍽 Питание (текущее: ${mealFullLabel(draft.food) || "(пусто)"}).\nВыберите вариант или нажмите «✍️ Свой вариант»:`,
        mealChoiceKeyboard("edit", "hotel")
      );
      return;
    
    case "svc_edit_hotel_halal":
      await safeReply(
        ctx,
        `🥗 Halal питание? (текущее: ${draft.halal ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;
    
    case "svc_edit_hotel_transfer":
      await safeReply(
        ctx,
        `🚗 Трансфер (текущее: ${draft.transfer || "(пусто)"}).\nВыберите вариант или нажмите «✍️ Свой вариант»:`,
        hotelTransferChoiceKeyboard("edit")
      );
      return;
    
    case "svc_edit_hotel_changeable":
      await safeReply(
        ctx,
        `🔁 Можно вносить изменения? (текущее: ${draft.changeable ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;
    
    case "svc_edit_hotel_pax":
      await safeReply(
        ctx,
        `👥 Количество человек (текущее: ${draft.adt || 0}/${draft.chd || 0}/${draft.inf || 0}).\nВведите в формате ADT/CHD/INF или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;
    
    case "svc_edit_hotel_insurance":
      await safeReply(
        ctx,
        `🛡 Страховка включена? (текущее: ${draft.insuranceIncluded ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;
    
    case "svc_edit_hotel_early_checkin":
      await safeReply(
        ctx,
        `🏨 Раннее заселение? (текущее: ${draft.earlyCheckIn ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;
    
    case "svc_edit_hotel_fast_track":
      await safeReply(
        ctx,
        `🛬 Arrival Fast Track? (текущее: ${draft.arrivalFastTrack ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;
          
    case "svc_edit_images": {
      const images = ctx.session?.serviceDraft?.images || [];

      await safeReply(
        ctx,
        `🖼 Фото услуги\n\n` +
        `Сейчас: ${images.length} шт.\n\n` +
        `• Отправляйте фото — они добавятся\n` +
        `• Удаляйте кнопками ниже\n` +
        `• Нажмите «Готово», когда закончите`,
        editImagesKeyboard(images)
      );
      return;
    }

    /* ===================== PRICE ===================== */

    case "svc_edit_price":
      await safeReply(
        ctx,
        `💰 Цена для коллег${draft.companion?.priceBasis === "per_person" ? " за одного попутчика" : ""} (текущее: ${draft.price || "(пусто)"}).\nВведите число или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    case "svc_edit_grossPrice":
      await safeReply(
        ctx,
        `💳 Цена для туристов${draft.companion?.priceBasis === "per_person" ? " за одного попутчика" : ""} (текущее: ${draft.grossPrice || "(пусто)"}).\nВведите число или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    /* ===================== EXPIRATION ===================== */

    case "svc_edit_expiration":
      await safeReply(
        ctx,
        `⏳ Актуально до (YYYY-MM-DD, YYYY-MM-DD HH:mm) или "нет"\nТекущее: ${formatTelegramExpiration(draft.expiration)}\nВведите или нажмите «⏭ Пропустить»:`,
        editWizNavKeyboard()
      );
      return;

    case "svc_edit_isActive":
      await safeReply(
        ctx,
        activityPrompt(draft),
        activityKeyboard(draft)
      );
      return;

    case "svc_edit_confirm":
      await safeReply(
        ctx,
        "✅ Ок. Теперь можно продолжить редактирование или сохранить изменения.",
        editConfirmKeyboard()
      );
      return;

    default:
      await safeReply(
        ctx,
        "🤔 Не понял шаг редактирования. Нажмите ⬅️ Назад или ❌ Отмена.",
        editWizNavKeyboard()
      );
  }
}

// ===================== Логгер callback_query =====================
bot.use(async (ctx, next) => {
  try {
    if (ctx.callbackQuery?.data) {
      console.log("[tg] callback_query data =", ctx.callbackQuery.data);
    }
  } catch {}
  return next();
});

const findBookingDuplicates = require("../ai/bookingDuplicates").createBookingDuplicateFinder(pool);
const bookingDuplicateGuard = require("../ai/bookingDuplicates").createBookingDuplicateGuard({find:findBookingDuplicates,onContinue:finishCreateServiceFromWizard});
bot.use(bookingDuplicateGuard);
const bookingProofSources = require("./handlers/bookingProofSources").createBookingProofSources({
  pool,
  resolveOwner:(ctx,id)=>assertTelegramActorOwnsService(ctx,id,"proof_booking_source"),
  loadImage:tgFileIdToDataUrlForProof,
  inspectImage:require("../ai/proofPrivacy").createProofPrivacyChecker(),
  onAttached:async(ctx,id,count,category)=>{
    ctx.session.awaitingProofForServiceId=id;ctx.session.awaitingProofForCategory=category;
    await trackProviderFunnelFromBot(ctx,"proof_uploaded",{serviceId:id,status:"proof_uploaded",meta:{proof_count:count,source:"booking_screenshots"}});
    return ctx.reply(`✅ Подтверждений: ${count}. Черновик готов к отправке на модерацию. Нажмите «Отправить на модерацию», когда закончите проверку.`,buildProofKeyboard(id,count,category));
  },
});
bot.use(bookingProofSources);

// Import booking images only in private provider chats, before legacy photo handlers.
bot.use(require("./handlers/bookingScreenshotFlow").createBookingScreenshotFlow({
  compact:true,
  buyerCount:async(ctx,category,details)=>{
    const result=await pool.query('SELECT id FROM providers WHERE telegram_refused_chat_id::text=$1',[String(ctx.from.id)]);
    if(result.rows.length!==1)return;
    return (await require('../services/offerWishes').requests({role:'provider',id:result.rows[0].id},{preview:{category,details}})).count;
  },
  inspectQuality:require("../ai/bookingImageQuality").createImageQualityChecker(),
  loadUpdate:require("../ai/bookingDraftUpdate").createBookingUpdateReview(pool),
  store:require("./handlers/bookingImportStore").createBookingImportStore(pool),
  onUpdate:async(ctx,id,draft,files,expectedVersion)=>{
    await require("../ai/bookingDraftUpdate").createBookingDraftUpdater(pool)(ctx,id,draft,expectedVersion);
    if(files.length)await bookingProofSources.prepare(ctx,id,files);
    ctx.session.awaitingProofForServiceId=id;ctx.session.awaitingProofForCategory=draft.category;
    ctx.session.lastBookingSavedId=id;
  },
  findDuplicates:findBookingDuplicates,
  authorize: async ctx => (await ensureProviderRole(ctx)) === "provider",
  onAccept: async (ctx, draft, editStep) => {
    if(draft.bookingCompact){
      const previous={state:ctx.session.state,serviceDraft:ctx.session.serviceDraft,wizardStack:ctx.session.wizardStack};
      ctx.session.serviceDraft=draft;ctx.session.state="svc_create_photo";ctx.session.wizardStack=[];
      try{await finishCreateServiceFromWizard(ctx);if(!ctx.session.awaitingProofForServiceId)throw Error("SAVE_FAILED");}
      finally{Object.assign(ctx.session,previous);}
      return;
    }
    ctx.session.editWiz = null;
    ctx.session.editDraft = null;
    ctx.session.editingServiceId = null;
    ctx.session.serviceDraft = draft;
    ctx.session.wizardStack = [];
    ctx.session.state = editStep || "svc_create_title";
    await persistProviderCreateWizard(ctx);
    await ctx.reply("✅ Данные перенесены в черновик. Проверим недостающее. Состав туристов сохранён с ваших слов. Скриншоты не добавлены в публичные фото. После сохранения можно проверить и прикрепить их как подтверждение.");
    await promptWizardState(ctx, ctx.session.state);
    await persistProviderCreateWizard(ctx);
  },
}));

// ===================== ACTUAL REMINDER CALLBACK (svc_actual:...) =====================
bot.action(/^tour_order:(\d+):(accepted|declined)$/, async (ctx) => {
  try {
    const match = String(ctx.callbackQuery?.data || "").match(/^tour_order:(\d+):(accepted|declined)$/);
    const result = await respondToSupplierServiceOrder({
      actorTelegramId: ctx.from?.id,
      bookingId: Number(match?.[1]),
      decision: match?.[2],
    });
    if (!result.ok) {
      const message = result.code === "forbidden" ? "Этот заказ назначен другому поставщику" : "Заказ не найден или уже недоступен";
      await ctx.answerCbQuery(message, { show_alert: true });
      return;
    }
    await ctx.answerCbQuery(result.service_order_status === "accepted" ? "Заказ принят" : "Заказ отклонён");
    try { await ctx.editMessageReplyMarkup({ inline_keyboard: [] }); } catch {}
    await safeReply(ctx, result.service_order_status === "accepted" ? "✅ Вы приняли заказ. DMC получил уведомление." : "❌ Вы отклонили заказ. DMC получил уведомление.", {
      reply_markup: { inline_keyboard: [[{ text: "💬 Ответить DMC", callback_data: `tour_order_reply:${match?.[1]}` }]] },
    });
  } catch (error) {
    console.error("[tg-bot] tour order response error:", error?.message || error);
    try { await ctx.answerCbQuery("Не удалось сохранить ответ", { show_alert: true }); } catch {}
  }
});

bot.action(/^tour_order_reply:(\d+)$/, async (ctx) => {
  try {
    const match = String(ctx.callbackQuery?.data || "").match(/^tour_order_reply:(\d+)$/);
    const result = await beginSupplierServiceOrderReply({ actorTelegramId: ctx.from?.id, bookingId: Number(match?.[1]) });
    if (!result.ok) {
      await ctx.answerCbQuery("Этот заказ недоступен", { show_alert: true });
      return;
    }
    await ctx.answerCbQuery("Отправьте сообщение или файл");
    await safeReply(ctx, `💬 Напишите ответ или приложите документ/фото для DMC по услуге «${result.service_title || `#${result.booking_id}`}». Ответ нужно отправить в течение 30 минут.`);
  } catch (error) {
    console.error("[tg-bot] begin tour order reply error:", error?.message || error);
    try { await ctx.answerCbQuery("Не удалось начать ответ", { show_alert: true }); } catch {}
  }
});

bot.on(["document", "photo"], async (ctx, next) => {
  try {
    const bestPhoto = Array.isArray(ctx.message?.photo) && ctx.message.photo.length ? ctx.message.photo[ctx.message.photo.length - 1] : null;
    const attachment = ctx.message?.document ? {
      kind: "document", ...ctx.message.document, caption: ctx.message.caption,
    } : bestPhoto ? {
      kind: "photo", ...bestPhoto, file_name: `photo-${ctx.message?.message_id || Date.now()}.jpg`, mime_type: "image/jpeg", caption: ctx.message.caption,
    } : null;
    const result = await consumeSupplierServiceOrderAttachment({ actorTelegramId: ctx.from?.id, attachment });
    if (result.ok) {
      await safeReply(ctx, "✅ Файл отправлен DMC и сохранён в истории заказа.");
      return;
    }
    if (result.code === "invalid_attachment") {
      await safeReply(ctx, "⚠️ Не удалось принять файл. Максимальный размер — 20 МБ.");
      return;
    }
  } catch (error) {
    console.error("[tg-bot] supplier attachment error:", error?.message || error);
  }
  return next();
});

// ===================== ACTUAL REMINDER CALLBACK (svc_actual:...) =====================
// Эти кнопки приходят из напоминаний об актуальности. Обрабатывать должен тот же бот, который отправил кнопки.
bot.action(/^svc_actual:(\d+):(yes|no|extend7|ping)(?::.*)?$/, async (ctx) => {
  try {
    const cbId = ctx.callbackQuery?.id || null;
    const data = ctx.callbackQuery?.data || "";
    const fromChatId = ctx.chat?.id || ctx.from?.id || null;
    const tokenOverride = process.env.TELEGRAM_CLIENT_BOT_TOKEN || "";

    const res = await handleServiceActualCallback({
      callbackQueryId: cbId,
      data,
      fromChatId,
      tokenOverride,
    });

    // если не наш обработчик — просто пропустим
    if (!res || !res.handled) {
      try { await ctx.answerCbQuery(); } catch {}
      return;
    }
  } catch (e) {
    console.error("[tg-bot] svc_actual handler error:", e?.response?.data || e?.message || e);
    // обязательно снимем “часики” в Telegram
    try { await ctx.answerCbQuery("Ошибка. Попробуйте ещё раз", { show_alert: true }); } catch {}
  }
});
// ===================== /ACTUAL REMINDER CALLBACK =====================

bot.action(/^svc_edit:activity:(\d+):(yes|no|keep)$/, async (ctx) => {
  await ctx.answerCbQuery();
  const draft=ctx.session?.serviceDraft;
  const step=ctx.session?.editWiz?.step || ctx.session?.state;
  if(ctx.chat?.type!=="private" || !draft || Number(draft.id||0)!==Number(ctx.match[1]) || step!=="svc_edit_isActive") {
    return safeReply(ctx,"Этот шаг уже закрыт или устарел. Откройте редактирование услуги заново.",{reply_markup:{inline_keyboard:[[{text:"Мои услуги",callback_data:"prov_services:list"}]]}});
  }
  // Use the same validation and expiry handling as typed yes/no responses.
  const input=Object.create(ctx);
  Object.defineProperty(input,"message",{value:{text:{yes:"да",no:"нет",keep:"пропустить"}[ctx.match[2]]}});
  await handleSvcEditWizardText(input);
});

bot.action("svc_edit:skip", async (ctx) => {
  try {
    await ctx.answerCbQuery();

    if (!ctx.session) ctx.session = {};

    const currentState = String(
      ctx.session?.editWiz?.step || ctx.session?.state || ""
    );

    if (!currentState || !ctx.session?.serviceDraft) {
      await safeReply(
        ctx,
        "⚠️ Нечего пропускать. Откройте редактирование услуги заново."
      );
      return;
    }

    const state = currentState;
    const category = String(ctx.session.serviceDraft?.category || "").trim();

    const order = getServiceEditWizardOrder(category, state);

    if (state === "svc_edit_confirm") {
      await safeReply(
        ctx,
        "⚠️ Вы уже на шаге подтверждения.",
        editConfirmKeyboard()
      );
      return;
    }

    if (state === "svc_edit_images") {
      if (!Array.isArray(ctx.session.wizardStack)) ctx.session.wizardStack = [];
      ctx.session.wizardStack.push(state);

      ctx.session.state = "svc_edit_confirm";
      ctx.session.editWiz = ctx.session.editWiz || {};
      ctx.session.editWiz.step = "svc_edit_confirm";

      await promptEditState(ctx, "svc_edit_confirm");
      return;
    }

    const nextState = state === "svc_edit_isActive" ? "svc_edit_images" : getNextEditWizardStep(category, state, ctx.session.serviceDraft);

    if (!nextState) {
      await safeReply(ctx, "⚠️ Уже нечего пропускать на этом шаге.");
      return;
    }

    if (!Array.isArray(ctx.session.wizardStack)) ctx.session.wizardStack = [];
    ctx.session.wizardStack.push(state);

    ctx.session.state = nextState;
    ctx.session.editWiz = ctx.session.editWiz || {};
    ctx.session.editWiz.step = nextState;

    await promptEditState(ctx, nextState);
  } catch (e) {
    console.error("svc_edit:skip error", e);
    await safeReply(ctx, "⚠️ Ошибка при пропуске. Попробуйте ещё раз.");
  }
});

bot.action("svc_edit_back", async (ctx) => {
  try {
    await ctx.answerCbQuery();

    if (!ctx.session) ctx.session = {};

    const stack = Array.isArray(ctx.session.wizardStack)
      ? ctx.session.wizardStack
      : [];

    const prev = stack.pop();

    if (!prev) {
      await safeReply(ctx, "⏮ Назад больше некуда.", editWizNavKeyboard());
      return;
    }

    ctx.session.wizardStack = stack;
    ctx.session.state = prev;
    ctx.session.editWiz = ctx.session.editWiz || {};
    ctx.session.editWiz.step = prev;

    if (prev === "svc_edit_confirm") {
      await promptEditState(ctx, "svc_edit_confirm");
      return;
    }

    if (prev === "svc_edit_images") {
      await promptEditState(ctx, "svc_edit_images");
      return;
    }

    await promptEditState(ctx, prev);
  } catch (e) {
    console.error("[tg-bot] svc_edit_back error:", e?.response?.data || e);
    await safeReply(ctx, "⚠️ Ошибка при возврате назад.");
  }
});


bot.action("svc_edit_cancel", async (ctx) => {
  try {
    await ctx.answerCbQuery();
    if (!ctx.session) return;

    ctx.session.state = null;
    ctx.session.wizardStack = [];
    ctx.session.serviceDraft = null;
    ctx.session.editingServiceId = null;
    ctx.session.editWiz = null;

    try {
      await ctx.editMessageReplyMarkup({ inline_keyboard: [] });
    } catch {}

    await safeReply(ctx, "❌ Редактирование отменено.");
  } catch (e) {
    console.error("[tg-bot] svc_edit_cancel error:", e?.response?.data || e);
  }
});


bot.action(/^pending:item:(\d+)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    const serviceId = Number(ctx.match?.[1]);
    const chatId = ctx.chat?.id || ctx.update?.callback_query?.message?.chat?.id;
    const items = PENDING_ITEMS_BY_CHAT.get(String(chatId)) || [];
    const svc = items.find((x) => Number(x.id) === serviceId);

    if (!svc) {
      await safeReply(ctx, "⚠️ Не нашёл услугу в списке. Нажмите «Обновить».", {
        reply_markup: { inline_keyboard: [[{ text: "🔄 Обновить", callback_data: "pending:open" }]] },
      });
      return;
    }

    const d = pickDetails(svc);
    const title = escapeHtml(svc.title || d.title || d.hotel || d.hotelName || "Без названия");
    const categoryLabel = escapeHtml(CATEGORY_LABELS?.[svc.category] || svc.category || "Услуга");
    const submitted = svc.submitted_at ? escapeHtml(prettyDateTime(svc.submitted_at)) : "—";
    const text =
      `🕓 <b>${svc.correction_phase === "returned" ? "На повторной проверке" : "Услуга на модерации"} #R${escapeHtml(svc.id)}</b>\n\n` +
      `📌 <b>${title}</b>\n` +
      `🏷 <b>Категория:</b> ${categoryLabel}\n` +
      `🕒 <b>Отправлено:</b> ${submitted}\n\n` +
      `Администратор проверяет данные и подтверждения. Дождитесь решения; если понадобятся правки, они появятся в разделе «Нужны исправления».`;

    await safeReply(ctx, text, {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          ...(svc.correction_phase === "returned" ? [[{ text: "📋 Замечания и история", callback_data: `corr:open:${svc.id}` }]] : []),
          [{ text: "🌐 Открыть в кабинете", url: `${SITE_URL}/dashboard?from=tg&service=${svc.id}` }],
          [{ text: "⬅️ Назад", callback_data: "pending:open" }],
        ],
      },
    });
  } catch (e) {
    console.error("[tg-bot] pending:item error:", e?.response?.data || e?.message || e);
    await safeReply(ctx, "⚠️ Не удалось открыть услугу на модерации.");
  }
});

bot.action(/^draft:item:(\d+)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();

    const role = await ensureProviderRole(ctx);
    if (role !== "provider") {
      await safeReply(ctx, "⚠️ Черновики доступны только поставщикам.", getMainMenuKeyboard("client"));
      return;
    }

    const actorId = getActorId(ctx);
    const serviceId = Number(ctx.match[1]);
    if (!actorId || !serviceId) {
      await safeReply(ctx, "⚠️ Не удалось открыть черновик. Откройте бота в ЛС и попробуйте ещё раз.");
      return;
    }

    const { data } = await axios.get(`/api/telegram/provider/${actorId}/services/${serviceId}`);
    const svc = data?.service || data?.item || data?.data || null;

    if (!svc || Number(svc.id) !== serviceId) {
      await safeReply(ctx, "⚠️ Черновик не найден. Нажмите «Обновить черновики».");
      return;
    }

    if (svc.correction_phase) {
      await safeReply(ctx, svc.correction_phase === "returned" ? "🕓 Услуга на повторной проверке. Дождитесь решения модератора." : "↩️ Услуга на исправлении. Откройте замечания, чтобы продолжить.", { reply_markup: { inline_keyboard: [[{ text: "Открыть замечания", callback_data: `corr:open:${serviceId}` }], [{ text: "⬅️ В меню услуг", callback_data: "prov_services:list" }]] } });
      return;
    }

    if (String(svc.status || "draft").toLowerCase() !== "draft") {
      await safeReply(ctx, "ℹ️ Эта услуга уже не является черновиком. Открываю редактирование.");
      ctx.match[1] = String(serviceId);
      return;
    }

    const text = buildDraftDetailText(svc);
    const reply_markup = buildDraftDetailKeyboard(serviceId, svc);

    try {
      await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup, disable_web_page_preview: true });
    } catch {
      await safeReply(ctx, text, { parse_mode: "HTML", reply_markup, disable_web_page_preview: true });
    }
  } catch (e) {
    console.error("[tg-bot] draft:item error:", e?.response?.data || e?.message || e);
    await safeReply(ctx, "⚠️ Не удалось открыть черновик. Попробуйте обновить список.");
  }
});

bot.action(/^draft:continue:(\d+)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery("Открываю черновик...");
    ctx.match = [ctx.match[0], ctx.match[1]];
    const serviceId = Number(ctx.match[1]);
    if (!serviceId) {
      await safeReply(ctx, "⚠️ Некорректный ID черновика.");
      return;
    }

    const role = await ensureProviderRole(ctx);
    if (role !== "provider") {
      await safeReply(ctx, "⚠️ Редактирование доступно только поставщикам.", getMainMenuKeyboard("client"));
      return;
    }

    const isMorePage = String(ctx.callbackQuery?.data || "").endsWith(":more");
    if (!isMorePage) {
      ctx.session.cardsOffset = 0;
    }

    const actorId = getActorId(ctx);
    if (!actorId) {
      await safeReply(ctx, "⚠️ Не удалось определить пользователя. Откройте бота в ЛС и попробуйте ещё раз.");
      return;
    }

    const { data } = await axios.get(`/api/telegram/provider/${actorId}/services/${serviceId}`);
    const svc = data?.service || data?.item || data?.data || (data?.success && data?.service) || null;

    if (!svc || Number(svc.id) !== serviceId) {
      await safeReply(ctx, "⚠️ Черновик не найден.");
      return;
    }

    if (svc.correction_phase) {
      await safeReply(ctx, svc.correction_phase === "returned" ? "🕓 Услуга на повторной проверке. Дождитесь решения модератора." : "↩️ Услуга на исправлении. Откройте замечания, чтобы продолжить.", { reply_markup: { inline_keyboard: [[{ text: "Открыть замечания", callback_data: `corr:open:${serviceId}` }], [{ text: "⬅️ В меню услуг", callback_data: "prov_services:list" }]] } });
      return;
    }

    const category = String(svc.category || svc.type || "refused_tour").trim();
    const det = parseDetailsAny(svc.details);
    const draft = {
      id: svc.id,
      category,
      title: svc.title || det.title || "",
      price: det.netPrice ?? det.price ?? svc.price ?? "",
      grossPrice: det.grossPrice ?? svc.grossPrice ?? "",
      companion: det.companion,
      expiration: det.expiration || svc.expiration || "",
      isActive: typeof det.isActive === "boolean" ? det.isActive : (typeof svc.isActive === "boolean" ? svc.isActive : true),
      country: det.directionCountry || "",
      fromCity: det.directionFrom || "",
      toCity: det.directionTo || "",
      startDate: det.startDate || "",
      endDate: det.endDate || "",
      flightType: det.flightType || det.flight_type || (det.oneWay === false || det.one_way === false ? "round_trip" : "one_way"),
      oneWay: det.oneWay ?? det.one_way ?? !(det.returnFlightDate || det.returnDate || det.endFlightDate),
      departureFlightDate: det.departureFlightDate || det.startFlightDate || det.flightDate || det.startDate || "",
      returnFlightDate: det.returnFlightDate || det.returnDate || det.endFlightDate || det.endDate || "",
      airline: det.airline || det.airCompany || det.carrier || "",
      flightNumber: det.flightNumber || "",
      flightDetails: det.flightDetails || det.flightNumber || "",
      eventName: det.eventName || det.eventTitle || det.ticketTitle || "",
      ticketDetails: det.ticketDetails || det.eventCategory || det.sector || det.row || det.seat || det.ticketType || "",
      quantity: det.quantity || det.seats || det.ticketCount || "",
      hotel: det.hotel || det.hotelName || "",
      accommodation: det.accommodation || "",
      roomCategory: det.roomCategory || det.accommodationCategory || "",
      food: det.food || "",
      halal: typeof det.halal === "boolean" ? det.halal : false,
      transfer: det.transfer || "",
      transferIncluded: !!det.transferIncluded || !!det.transfer || /^(да|yes|true|1|included|включено)$/i.test(String(det.transfer || "").trim()),
      changeable: typeof det.changeable === "boolean" ? det.changeable : false,
      insuranceIncluded: !!det.insuranceIncluded,
      visaIncluded: !!det.visaIncluded,
      earlyCheckIn: !!det.earlyCheckIn,
      arrivalFastTrack: !!det.arrivalFastTrack,
      adt: Number.isFinite(det.adt) ? det.adt : (Number.isFinite(det.accommodationADT) ? det.accommodationADT : 0),
      chd: Number.isFinite(det.chd) ? det.chd : (Number.isFinite(det.accommodationCHD) ? det.accommodationCHD : 0),
      inf: Number.isFinite(det.inf) ? det.inf : (Number.isFinite(det.accommodationINF) ? det.accommodationINF : 0),
      images: parseImagesAny(svc.images),
    };

    if (!ctx.session) ctx.session = {};
    ctx.session.serviceDraft = draft;
    ctx.session.editingServiceId = svc.id;
    ctx.session.wizardStack = [];
    ctx.session.state = "svc_edit_title";

    await promptEditState(ctx, "svc_edit_title");
  } catch (e) {
    console.error("[tg-bot] draft:continue error:", e?.response?.data || e?.message || e);
    await safeReply(ctx, "⚠️ Не удалось продолжить черновик. Попробуйте открыть его ещё раз.");
  }
});

bot.action(/^svc_edit_start:(\d+)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();

    // 1) доступ только поставщику
    const role = await ensureProviderRole(ctx);
    if (role !== "provider") {
      await safeReply(ctx, "⚠️ Редактирование доступно только поставщикам.", getMainMenuKeyboard("client"));
      return;
    }

    // 2) кто редактирует
    const actorId = getActorId(ctx);
    if (!actorId) {
      await safeReply(ctx, "⚠️ Не удалось определить пользователя. Откройте бота в ЛС и попробуйте ещё раз.");
      return;
    }

    const serviceId = Number(ctx.match[1]);
    if (!serviceId) {
      await safeReply(ctx, "⚠️ Некорректный ID услуги.");
      return;
    }

    // 3) грузим КОНКРЕТНУЮ услугу (надёжнее, чем искать в списке)
    const { data } = await axios.get(`/api/telegram/provider/${actorId}/services/${serviceId}`);
  
    const svc =
      data?.service ||
      data?.item ||
      data?.data ||
      (data?.success && data?.service) ||
      null;
  
    if (!svc || Number(svc.id) !== Number(serviceId)) {
      await safeReply(ctx, "⚠️ Услуга не найдена (возможно удалена/скрыта).");
      return;
    }

    const category = String(svc.category || svc.type || "refused_tour").trim();
    const det = parseDetailsAny(svc.details);

    // 4) собираем draft в формате, который ждёт твой edit-wizard
    const draft = {
      id: svc.id,
      category,

      // общие
      title: svc.title || det.title || "",
      price: det.netPrice ?? det.price ?? svc.price ?? "",
      grossPrice: det.grossPrice ?? svc.grossPrice ?? "",
      companion: det.companion,

      expiration: det.expiration || svc.expiration || "",
      isActive: typeof det.isActive === "boolean" ? det.isActive : (typeof svc.isActive === "boolean" ? svc.isActive : true),

      // туры
      country: det.directionCountry || "",
      fromCity: det.directionFrom || "",
      toCity: det.directionTo || "",
      startDate: det.startDate || "",
      endDate: det.endDate || "",
      flightType: det.flightType || det.flight_type || (det.oneWay === false || det.one_way === false ? "round_trip" : "one_way"),
      oneWay: det.oneWay ?? det.one_way ?? !(det.returnFlightDate || det.returnDate || det.endFlightDate),
      departureFlightDate: det.departureFlightDate || det.startFlightDate || det.flightDate || det.startDate || "",
      returnFlightDate: det.returnFlightDate || det.returnDate || det.endFlightDate || det.endDate || "",
      airline: det.airline || det.airCompany || det.carrier || "",
      flightNumber: det.flightNumber || "",
      flightDetails: det.flightDetails || det.flightNumber || "",
      eventName: det.eventName || det.eventTitle || det.ticketTitle || "",
      ticketDetails: det.ticketDetails || det.eventCategory || det.sector || det.row || det.seat || det.ticketType || "",
      quantity: det.quantity || det.seats || det.ticketCount || "",
      hotel: det.hotel || det.hotelName || "",
      accommodation: det.accommodation || "",

      // отели (wizard использует roomCategory / halal / transfer / changeable / adt/chd/inf)
      roomCategory: det.roomCategory || det.accommodationCategory || "",
      food: det.food || "",
      halal: typeof det.halal === "boolean" ? det.halal : false,
      transfer: det.transfer || "",
      transferIncluded: !!det.transferIncluded || !!det.transfer || /^(да|yes|true|1|included|включено)$/i.test(String(det.transfer || "").trim()),
      changeable: typeof det.changeable === "boolean" ? det.changeable : false,

      insuranceIncluded: !!det.insuranceIncluded,
      visaIncluded: !!det.visaIncluded,
      earlyCheckIn: !!det.earlyCheckIn,
      arrivalFastTrack: !!det.arrivalFastTrack,

      // pax: поддержим оба варианта ключей (на случай старых данных)
      adt: Number.isFinite(det.adt) ? det.adt : (Number.isFinite(det.accommodationADT) ? det.accommodationADT : 0),
      chd: Number.isFinite(det.chd) ? det.chd : (Number.isFinite(det.accommodationCHD) ? det.accommodationCHD : 0),
      inf: Number.isFinite(det.inf) ? det.inf : (Number.isFinite(det.accommodationINF) ? det.accommodationINF : 0),

      // author_tour structured fields
      tourFormat: det.tourFormat || det.format || "",
      stays: Array.isArray(det.stays) ? det.stays : [],
      staysText: det.staysText || "",
      programDays: Array.isArray(det.programDays) ? det.programDays : [],
      programDaysText: det.programDaysText || det.program || "",
      program: det.program || det.programDaysText || "",
      included: Array.isArray(det.included) ? det.included : (det.includedText ? String(det.includedText).split(/\n|;|•/).map((x) => x.trim()).filter(Boolean) : []),
      notIncluded: Array.isArray(det.notIncluded) ? det.notIncluded : (det.notIncludedText ? String(det.notIncludedText).split(/\n|;|•/).map((x) => x.trim()).filter(Boolean) : []),
      minPax: det.minPax || "",
      maxPax: det.maxPax || "",
      languages: Array.isArray(det.languages)
        ? det.languages
        : Array.isArray(det.guideLanguages)
          ? det.guideLanguages
          : (det.guideLanguage || det.language ? String(det.guideLanguage || det.language).split(/,|\n|;|•/).map((x) => x.trim()).filter(Boolean) : []),
      guideLanguage: det.guideLanguage || det.language || "",
      language: det.language || det.guideLanguage || "",
      meetingPoint: det.meetingPoint || "",
      cancellationPolicy: det.cancellationPolicy || det.cancelPolicy || "",
      cancelPolicy: det.cancelPolicy || det.cancellationPolicy || "",

      images: parseImagesAny(svc.images),
    };

    // 5) стартуем wizard
    if (!ctx.session) ctx.session = {};
    ctx.session.serviceDraft = draft;
    ctx.session.editingServiceId = svc.id;
    ctx.session.wizardStack = [];

    if (category === "author_tour") {
      // Для author_tour редактирование должно идти тем же мастером, что и создание.
      // Это сохраняет одинаковые шаги в Telegram create/edit и не уводит в старый universal-flow.
      ctx.session.editWiz = null;
      ctx.session.state = "svc_author_title";

      await safeReply(ctx, `✏️ Редактирование авторского тура #${svc.id}\n\nШаги редактирования такие же, как при создании 👇`);
      await promptWizardState(ctx, "svc_author_title");
      return;
    }

    ctx.session.state = "svc_edit_title";

    await safeReply(ctx, `✏️ Редактирование услуги #${svc.id}\n\nНачнём 👇`);
    await promptEditState(ctx, "svc_edit_title");
  } catch (e) {
    console.error("[tg-bot] svc_edit_start error:", e?.response?.data || e?.message || e);
    await safeReply(ctx, "⚠️ Не удалось запустить редактирование. Попробуйте позже.");
  }
});

bot.action(/^trash:menu$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    // возвращаем главное меню (reply keyboard)
    const role = "provider"; // в твоём боте провайдер в этом меню
    await ctx.reply("🏠 Главное меню", getMainMenuKeyboard(role));
  } catch (e) {
    console.error("[bot] trash:menu error:", e?.message || e);
    return ctx.reply("❌ Ошибка.");
  }
});

async function finishEditWizard(ctx) {
  const actorId = getActorId(ctx);
  const draft = ctx.session?.serviceDraft;

  if (!draft?.id) {
    await safeReply(ctx, "⚠️ Не найден черновик редактирования.");
    resetServiceWizard(ctx);
    return;
  }

  try {
    const title = String(draft.title || "").trim();
    const category = String(draft.category || "").trim();

    const isHotel = category === "refused_hotel";
    const isTicket =
      category === "refused_ticket" || category === "refused_event_ticket";
    const isFlight = category === "refused_flight";
    const isTour = category === "refused_tour";

    const country = String(draft.country || "").trim();
    const fromCity = String(draft.fromCity || "").trim();
    const toCity = String(draft.toCity || "").trim();
    const startDate = String(draft.startDate || "").trim();
    const endDate = String(draft.endDate || "").trim();

    if (!title) {
      await safeReply(ctx, "⚠️ Укажите *Название* (обязательное поле).", {
        parse_mode: "Markdown",
        ...editWizNavKeyboard(),
      });
      ctx.session.state = "svc_edit_title";
      ctx.session.editWiz = ctx.session.editWiz || {};
      ctx.session.editWiz.step = "svc_edit_title";
      await promptEditState(ctx, "svc_edit_title");
      return;
    }

    if (!country && !isFlight) {
      const next = isHotel
        ? "svc_edit_hotel_country"
        : isTicket
        ? "svc_edit_ticket_country"
        : "svc_edit_tour_country";

      await safeReply(ctx, "⚠️ Укажите *Страну* (обязательное поле).", {
        parse_mode: "Markdown",
        ...editWizNavKeyboard(),
      });
      ctx.session.state = next;
      ctx.session.editWiz = ctx.session.editWiz || {};
      ctx.session.editWiz.step = next;
      await promptEditState(ctx, next);
      return;
    }

    if (isTicket) {
      if (!toCity) {
        await safeReply(ctx, "⚠️ Укажите *Город события* (обязательное поле).", {
          parse_mode: "Markdown",
          ...editWizNavKeyboard(),
        });
        ctx.session.state = "svc_edit_ticket_city";
        ctx.session.editWiz = ctx.session.editWiz || {};
        ctx.session.editWiz.step = "svc_edit_ticket_city";
        await promptEditState(ctx, "svc_edit_ticket_city");
        return;
      }

      if (!startDate) {
        await safeReply(ctx, "⚠️ Укажите *Дату события* (обязательное поле).", {
          parse_mode: "Markdown",
          ...editWizNavKeyboard(),
        });
        ctx.session.state = "svc_edit_ticket_date";
        ctx.session.editWiz = ctx.session.editWiz || {};
        ctx.session.editWiz.step = "svc_edit_ticket_date";
        await promptEditState(ctx, "svc_edit_ticket_date");
        return;
      }
    } else if (isFlight) {
      if (!fromCity || !toCity) {
        const next = !fromCity ? "svc_edit_flight_from" : "svc_edit_flight_to";
        await safeReply(
          ctx,
          "⚠️ Укажите *города вылета и прибытия* (обязательные поля).",
          { parse_mode: "Markdown", ...editWizNavKeyboard() }
        );
        ctx.session.state = next;
        ctx.session.editWiz = ctx.session.editWiz || {};
        ctx.session.editWiz.step = next;
        await promptEditState(ctx, next);
        return;
      }
    } else if (isTour) {
      if (!fromCity || !toCity) {
        const next = !fromCity ? "svc_edit_tour_from" : "svc_edit_tour_to";
        await safeReply(
          ctx,
          "⚠️ Укажите *города вылета и прибытия* (обязательные поля).",
          { parse_mode: "Markdown", ...editWizNavKeyboard() }
        );
        ctx.session.state = next;
        ctx.session.editWiz = ctx.session.editWiz || {};
        ctx.session.editWiz.step = next;
        await promptEditState(ctx, next);
        return;
      }
    } else if (isHotel) {
      if (!toCity) {
        await safeReply(ctx, "⚠️ Укажите *Город* (обязательное поле).", {
          parse_mode: "Markdown",
          ...editWizNavKeyboard(),
        });
        ctx.session.state = "svc_edit_hotel_city";
        ctx.session.editWiz = ctx.session.editWiz || {};
        ctx.session.editWiz.step = "svc_edit_hotel_city";
        await promptEditState(ctx, "svc_edit_hotel_city");
        return;
      }
    }

    if (draft.price != null && draft.grossPrice != null) {
      const ok = await validateGrossNotLessThanNet(
        ctx,
        draft.price,
        draft.grossPrice,
        "svc_edit_grossPrice"
      );
      if (!ok) return;
    }

    const expirationValue =
      draft.expiration === "" ? null : draft.expiration ?? null;

    const details = {
      category,

      netPrice: draft.price ?? null,
      price: draft.price ?? null,
      grossPrice: draft.grossPrice ?? null,

      directionCountry: country || "",
      directionFrom: isTicket || isHotel ? "" : fromCity || "",
      directionTo: toCity || "",

      country: country || "",
      fromCity: isTicket || isHotel ? "" : fromCity || "",
      toCity: toCity || "",

      startDate: startDate || "",
      endDate: isTicket || isFlight ? "" : endDate || "",

      hotel: isTicket || isFlight ? "" : String(draft.hotel || "").trim(),
      accommodation:
        isTicket || isFlight ? "" : String(draft.accommodation || "").trim(),

      accommodationCategory:
        isTicket || isFlight ? "" : String(draft.roomCategory || "").trim(),
      roomCategory:
        isTicket || isFlight ? "" : String(draft.roomCategory || "").trim(),

      food: isTicket || isFlight ? "" : String(draft.food || "").trim(),
      halal: isHotel ? !!draft.halal : false,
      transfer: isTicket ? "" : (draft.transferIncluded ? (String(draft.transfer || "").trim() || "included") : (String(draft.transfer || "").trim() || "none")),
      transferIncluded: !isTicket && !isFlight ? !!draft.transferIncluded : false,
      changeable: isHotel ? !!draft.changeable : false,

      insuranceIncluded: !isTicket && !isFlight ? !!draft.insuranceIncluded : false,
      visaIncluded: !isTicket && !isFlight ? !!draft.visaIncluded : false,
      visa: !isTicket && !isFlight ? (draft.visaIncluded ? (draft.visa || "included") : (draft.visa || "none")) : "none",
      earlyCheckIn: !isTicket && !isFlight ? !!draft.earlyCheckIn : false,
      arrivalFastTrack: !isTicket && !isFlight ? !!draft.arrivalFastTrack : false,

      adt: isHotel || (["refused_tour", "refused_flight"].includes(category) && Number(draft.adt) > 0) ? Number(draft.adt ?? 0) : 0,
      chd: isHotel || (["refused_tour", "refused_flight"].includes(category) && Number(draft.adt) > 0) ? Number(draft.chd ?? 0) : 0,
      inf: isHotel || (["refused_tour", "refused_flight"].includes(category) && Number(draft.adt) > 0) ? Number(draft.inf ?? 0) : 0,

      flightType: isFlight ? (draft.flightType === "round_trip" ? "round_trip" : "one_way") : null,
      oneWay: isFlight ? draft.flightType !== "round_trip" : null,

      departureFlightDate:
        isTicket || isHotel
          ? null
          : String(draft.departureFlightDate || "").trim() || null,

      returnFlightDate:
        isTicket || isHotel || (isFlight && draft.flightType !== "round_trip")
          ? null
          : String(draft.returnFlightDate || "").trim() || null,

      flightDetails:
        isTicket || isHotel
          ? null
          : String(draft.flightDetails || "").trim() || null,

      expiration: expirationValue,
      urgency: getServiceUrgency(expirationValue).code,
      urgencyLabel: getServiceUrgency(expirationValue).label,
      urgencyBadge: getServiceUrgency(expirationValue).badge,
      urgencyPriority: getServiceUrgency(expirationValue).priority,
      isActive: !!draft.isActive,
    };

    if (category === "refused_flight") {
      Object.assign(details, normalizeRefusedFlightDetails(details));
    }

    const payload = {
      title,
      category: category || undefined,
      price: draft.price ?? null,
      grossPrice: draft.grossPrice ?? null,
      status: "pending",
      expiration: expirationValue,
      isActive: !!draft.isActive,
      details,
      ...(Array.isArray(draft.images) ? { images: draft.images } : {}),
    };

    if (!payload.category) delete payload.category;

    console.log("[tg-bot] finishEditWizard payload:", {
      actorId,
      serviceId: draft.id,
      category,
      payload,
    });

    const { data } = await axios.patch(
      `/api/telegram/provider/${actorId}/services/${draft.id}`,
      payload
    );

    if (!data?.success) {
      console.log("[tg-bot] update service failed:", data);
      await safeReply(ctx, "⚠️ Не удалось сохранить изменения.");
      return;
    }

    await safeReply(ctx, `✅ Изменения сохранены (#${draft.id}).`);

      // 👉 ПЕРЕХОД В PROOF
      ctx.session.awaitingProofForServiceId = draft.id;
      ctx.session.awaitingProofForCategory = category;
      
      // На этапе proof старый edit/create wizard больше не должен перехватывать текст «ГОТОВО».
      ctx.session.state = null;
      ctx.session.editWiz = null;
      ctx.session.wizardStack = [];
      
      await replyProofUploadPrompt(ctx, {
        serviceId: draft.id,
        category,
        isEditMode: true,
      });
      
      return;
  } catch (e) {
    console.error("[tg-bot] finishEditWizard error:", {
      message: e?.message || null,
      responseData: e?.response?.data || null,
      status: e?.response?.status || null,
    });
    await safeReply(ctx, "⚠️ Ошибка сохранения изменений.");
  } finally {
  if (!ctx.session?.awaitingProofForServiceId) {
    resetServiceWizard(ctx);

    await safeReply(ctx, "Что делаем дальше? 👇", {
      reply_markup: {
        keyboard: [
          [{ text: "📋 Мои услуги" }],
          [{ text: "➕ Добавить услугу" }],
          [{ text: "🏠 Главное меню" }],
        ],
        resize_keyboard: true,
      },
    });
  }
}
}

function logUpdate(ctx, label = "update") {
  try {
    const fromId = ctx.from?.id;
    const username = ctx.from?.username;
    const type = ctx.updateType;
    const subTypes = ctx.updateSubTypes;
    console.log("[tg-bot]", label, { type, subTypes, fromId, username });
  } catch (_) {}
}

// Категории, для которых бот обязан запросить proof перед отправкой на модерацию.
// Важно: используется и при создании, и при редактировании.
const proofRequiredCategories = PROOF_REQUIRED_CATEGORIES;

// Маппинг подписей для категорий
const CATEGORY_LABELS = {
  refused_tour: "Отказной тур",
  author_tour: "Авторский тур",
  refused_hotel: "Отказной отель",
  refused_flight: "Отказной авиабилет",
  refused_ticket: "Отказной билет",
};

// Emoji по категориям
const CATEGORY_EMOJI = {
  refused_tour: "📍",
  author_tour: "🧭",
  refused_hotel: "🏨",
  refused_flight: "✈️",
  refused_ticket: "🎫",
};

function extractStars(details) {
  const d = details || {};
  const raw = String(d.accommodationCategory || d.roomCategory || "").trim();
  if (!raw) return null;

  const m = raw.match(/([1-7])\s*\*|⭐\s*([1-7])/);
  const stars = m ? Number(m[1] || m[2]) : null;
  if (!stars) return null;

  return `⭐️ ${stars}*`;
}

function prettyDateTime(value) {
  if (!value) return "";
  const s = String(value).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2}))?$/);
  if (!m) return s;
  const [, y, mm, dd, hh, mi] = m;
  if (hh && mi) return `${dd}.${mm}.${y} ${hh}:${mi}`;
  return `${dd}.${mm}.${y}`;
}

function parseDateSafe(value) {
  if (!value) return null;
  const s = String(value).trim();
  if (!s) return null;

  let d = new Date(s);
  if (!Number.isNaN(d.getTime())) return d;

  const s2 = s.replace(/\./g, "-");
  d = new Date(s2);
  if (!Number.isNaN(d.getTime())) return d;

  return null;
}

function parseDetailsAny(details) {
  if (!details) return {};
  if (typeof details === "object") return details;
  if (typeof details === "string") {
    try {
      return JSON.parse(details);
    } catch {
      return {};
    }
  }
  return {};
}

function getServiceDisplayTitle(svc) {
  const d = parseDetailsAny(svc?.details);

  // refused_tour / author_tour
  if (d?.title) return normalizeTitleSoft(String(d.title));

  // refused_hotel (разные варианты ключей)
  if (d?.hotelName) return normalizeTitleSoft(String(d.hotelName));
  if (d?.hotel) return normalizeTitleSoft(String(d.hotel));

  // fallback
  if (svc?.title) return normalizeTitleSoft(String(svc.title));
  if (svc?.name) return normalizeTitleSoft(String(svc.name));

  return "";
}

async function fetchTelegramService(serviceId, role) {
  try {
    const { data } = await axios.get(`/api/telegram/service/${serviceId}`, {
      params: { role },
    });
    if (!data?.success || !data?.service) return null;
    return data.service;
  } catch {
    return null;
  }
}

function buildOperatorContactDeepLink(serviceId) {
  const sid = Number(serviceId);
  if (!Number.isFinite(sid) || sid <= 0) return SITE_URL;
  return BOT_USERNAME
    ? `https://t.me/${BOT_USERNAME}?start=${encodeURIComponent(`operator_${sid}`)}`
    : `${SITE_URL}/?service=${sid}`;
}

function buildOperatorContactIntro(svc, serviceId) {
  const d = parseDetailsAny(svc?.details);
  const title = getServiceDisplayTitle(svc) || svc?.title || "Услуга";
  const category = svc?.category || svc?.type || "service";
  const direction = [
    d.directionFrom || d.fromCity || d.departureCity || "",
    d.directionTo || d.toCity || d.city || d.locationCity || d.country || "",
  ].filter(Boolean).join(" → ");
  const dates = [
    d.startDate || d.dateFrom || d.checkIn || d.departureDate || "",
    d.endDate || d.dateTo || d.checkOut || d.returnDate || "",
  ].filter(Boolean).join(" → ");

  const lines = [
    "💬 <b>Связаться с поставщиком</b>",
    "",
    "Komil примет заявку и поможет связаться с поставщиком.",
    "",
    `📌 <b>${escapeHtml(title)}</b> <code>#R${escapeHtml(serviceId)}</code>`,
    `🏷 <b>${escapeHtml(category)}</b>`,
  ];
  if (direction) lines.push(`🌍 ${escapeHtml(direction)}`);
  if (dates) lines.push(`📅 ${escapeHtml(dates)}`);
  lines.push("", "👇 Нажмите «👤 Komil», чтобы связаться:");
  return lines.join("\n");
}

async function sendOperatorContactMenu(ctx, serviceId) {
  const sid = Number(serviceId);
  if (!Number.isFinite(sid) || sid <= 0) {
    await safeReply(ctx, "⚠️ Некорректная ссылка для связи с поставщиком.");
    return;
  }

  const svc = await fetchTelegramService(sid, "client");
  if (!svc) {
    await safeReply(ctx, "❗️Услуга не найдена или уже снята с публикации.");
    return;
  }

  const operatorRows = getContactOperators().map((op) => [
    { text: `👤 ${op.name}`, callback_data: `op:${sid}:${op.index}` },
  ]);

  await safeReply(ctx, buildOperatorContactIntro(svc, sid), {
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: {
      inline_keyboard: [
        ...operatorRows,
        [{ text: "🌐 Подробнее на сайте", url: buildServiceUrl(sid) }],
      ],
    },
  });
}

function formatTelegramUserForOperator(ctx) {
  const from = ctx?.from || {};
  const name = [from.first_name, from.last_name].filter(Boolean).join(" ").trim() || "Клиент";
  const username = normalizeTelegramUsernameForLink(from.username || "");
  const lines = [
    `👤 <b>Клиент:</b> ${escapeHtml(name)}`,
    `🆔 <b>Telegram ID:</b> <code>${escapeHtml(from.id || "")}</code>`,
  ];
  if (username) lines.push(`📲 <b>Username:</b> <a href="https://t.me/${encodeURIComponent(username)}">@${escapeHtml(username)}</a>`);
  return lines.join("\n");
}

async function notifySelectedContactOperator(ctx, serviceId, operatorIndex) {
  const sid = Number(serviceId);
  // Old menu callbacks must also route to the currently assigned operator.
  const op = getContactOperators()[0];
  if (!op.chatId) {
    await ctx.answerCbQuery("Оператор не настроен", { show_alert: true });
    await safeReply(ctx, "⚠️ Сейчас оператор не настроен. Попробуйте позже или откройте карточку на сайте.");
    return;
  }

  const svc = await fetchTelegramService(sid, "client");
  const title = getServiceDisplayTitle(svc) || svc?.title || `Услуга #R${sid}`;
  const serviceUrl = buildServiceUrl(sid);
  const directOperatorUrl = String(op.url || "").trim();
  const clientMessageText =
    `Здравствуйте! Интересует услуга #R${sid}: ${title}. ` +
    "Подскажите, пожалуйста, актуально и как связаться с поставщиком?";
  const userLine = formatTelegramUserForOperator(ctx);
  const text = [
    "🆕 <b>Клиент хочет связаться с поставщиком</b>",
    "",
    `👤 <b>Оператор:</b> ${escapeHtml(op.name)}`,
    `📌 <b>${escapeHtml(title)}</b> <code>#R${escapeHtml(sid)}</code>`,
    "",
    userLine,
    "",
    "Свяжитесь с клиентом и помогите открыть контакт с поставщиком.",
  ].join("\n");

  const username = normalizeTelegramUsernameForLink(ctx?.from?.username || "");
  const buttons = [
    [{ text: "🌐 Открыть карточку", url: serviceUrl }],
    [{ text: "👤 Открыть клиента", url: `tg://user?id=${ctx.from.id}` }],
  ];
  if (username) buttons.push([{ text: `📲 @${username}`, url: `https://t.me/${encodeURIComponent(username)}` }]);

  await bot.telegram.sendMessage(op.chatId, text, {
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: { inline_keyboard: buttons },
  });

  await ctx.answerCbQuery("Заявка отправлена");
  const clientRows = [];
  if (directOperatorUrl) {
    clientRows.push([{ text: `💬 Написать ${op.name}`, url: directOperatorUrl }]);
  }
  clientRows.push([{ text: "🌐 Подробнее на сайте", url: serviceUrl }]);

  await safeReply(
    ctx,
    [
      `✅ Заявка отправлена: <b>${escapeHtml(op.name)}</b>`,
      "",
      "Оператор уже получил карточку и знает, о какой услуге речь.",
      directOperatorUrl
        ? "Нажмите кнопку ниже, чтобы сразу открыть диалог с оператором:"
        : "Если нужно, отправьте сюда номер телефона или уточнение.",
      "",
      "Текст для сообщения оператору:",
      `<code>${escapeHtml(clientMessageText)}</code>`,
    ].join("\n"),
    {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: clientRows,
      },
    }
  );
}

function parseImagesAny(images) {
  if (!images) return [];
  if (Array.isArray(images)) return images;

  if (typeof images === "string") {
    const s = images.trim();
    if (!s) return [];
    try {
      const parsed = JSON.parse(s);
      return Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      return [s];
    }
  }

  // на всякий случай (если вдруг объект)
  if (typeof images === "object") {
    const u =
      images.url ||
      images.src ||
      images.path ||
      images.location ||
      images.href ||
      images.imageUrl ||
      images.image_url ||
      null;
    return u ? [String(u)] : [];
  }

  return [];
}

function getStartDateForSort(svc) {
  const d = parseDetailsAny(svc.details);
  const cat = String(svc.category || svc.type || "").toLowerCase();

  const pick = (...keys) => {
    for (const k of keys) {
      const v = d?.[k];
      if (typeof v === "string" && v.trim()) return v.trim();
      if (v instanceof Date) return v;
    }
    return null;
  };

  let raw =
    (cat === "refused_hotel" &&
      pick(
        "checkinDate",
        "checkInDate",
        "check_in",
        "check_in_date",
        "arrivalDate",
        "arrival_date",
        "startDate",
        "start_date"
      )) ||
    (cat === "refused_ticket" &&
      pick("eventDate", "event_date", "date", "startDate", "start_date")) ||
    (cat === "refused_flight" &&
      pick(
        "departureFlightDate",
        "departureDate",
        "departure_date",
        "startFlightDate",
        "start_flight_date",
        "startDate",
        "start_date"
      )) ||
    pick(
      "departureFlightDate",
      "departureDate",
      "departure_date",
      "startFlightDate",
      "start_flight_date",
      "startDate",
      "start_date",
      "dateFrom",
      "date_from",
      "fromDate",
      "from_date",
      "beginDate",
      "begin_date"
    );

  let dt = parseDateSafe(raw);
  if (dt) return dt;

  raw = pick(
    "endDate",
    "end_date",
    "checkoutDate",
    "checkOutDate",
    "checkout_date",
    "returnFlightDate",
    "return_date"
  );
  dt = parseDateSafe(raw);
  if (dt) return dt;

  dt = parseDateSafe(svc.startDate || svc.start_date || svc.date);
  return dt;
}

function pickPrice(details, svc, role) {
  const d = details || {};
  if (role === "provider") {
    return d.netPrice ?? d.price ?? d.grossPrice ?? svc.price ?? null;
  }
  return (
    d.grossPrice ??
    d.gross_price ??
    d.priceGross ??
    d.price_gross ??
    d.bruttoPrice ??
    d.brutto_price ??
    d.clientPrice ??
    d.client_price ??
    d.publicPrice ??
    d.public_price ??
    d.price ??
    svc.grossPrice ??
    svc.gross_price ??
    svc.price ??
    null
  );
}

function buildServiceUrl(serviceId) {
  const tpl = SERVICE_URL_TEMPLATE || "{SITE_URL}?service={id}";
  return tpl
    .replace(/\{SITE_URL\}/g, SITE_URL)
    .replace(/\{id\}/g, String(serviceId));
}

function buildBotStartUrl() {
  return BOT_USERNAME ? `https://t.me/${BOT_USERNAME}?start=start` : SITE_URL;
}

function getExpiryBadge(detailsRaw, svc) {
  const d = parseDetailsAny(detailsRaw);
  const expirationRaw = d.expiration || svc?.expiration || null;
  if (!expirationRaw) return null;

  const exp = parseDateFlexible(expirationRaw);
  if (!exp) return null;

  const today = new Date();
  const today0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const tomorrow0 = new Date(today0.getTime() + 24 * 60 * 60 * 1000);
  const exp0 = new Date(exp.getFullYear(), exp.getMonth(), exp.getDate());

  if (exp0.getTime() === today0.getTime()) return "⏳ истекает сегодня";
  if (exp0.getTime() === tomorrow0.getTime()) return "⏳ истекает завтра";
  return null;
}

/* ===================== DATES ===================== */

function normalizeDateInput(raw) {
  if (!raw) return null;
  const txt = String(raw).trim();
  if (/^(нет|пропустить|skip|-)\s*$/i.test(txt)) return null;

  let y, mm, dd;

  const iso = txt.match(/^(\d{4})[.\-/](\d{2})[.\-/](\d{2})$/);
  if (iso) {
    y = Number(iso[1]);
    mm = Number(iso[2]);
    dd = Number(iso[3]);
  } else {
    const dmy = txt.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (!dmy) return null;
    dd = Number(dmy[1]);
    mm = Number(dmy[2]);
    y = Number(dmy[3]);
  }

  if (mm < 1 || mm > 12) return null;
  if (dd < 1 || dd > 31) return null;

  const dt = new Date(y, mm - 1, dd);
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getFullYear() !== y ||
    dt.getMonth() !== mm - 1 ||
    dt.getDate() !== dd
  ) {
    return null;
  }

  return `${y}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

function normalizeDateTimeInput(raw) {
  return normalizeDateTimeInputHelper(raw);
}

// Строгая валидация даты/времени после normalizeDateTimeInputHelper.
// Нужна, чтобы отсеять случаи вроде "2026.29.01" (месяц=29) — helper может пропустить по regex.
function isValidNormalizedDateTime(norm) {
  if (!norm) return false;
  const s = String(norm).trim();

  // допускаем:
  // - YYYY-MM-DD
  // - YYYY-MM-DD HH:mm
  const m = s.match(
    /^([0-9]{4})-([0-9]{2})-([0-9]{2})(?:\s+([0-9]{2}):([0-9]{2}))?$/
  );
  if (!m) return false;

  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const hh = m[4] != null ? Number(m[4]) : 0;
  const mm = m[5] != null ? Number(m[5]) : 0;

  if (mo < 1 || mo > 12) return false;
  if (d < 1 || d > 31) return false;
  if (hh < 0 || hh > 23) return false;
  if (mm < 0 || mm > 59) return false;

  // проверяем реальную календарную дату (учёт 30/31 и февраля)
  const dt = new Date(y, mo - 1, d, hh, mm, 0, 0);
  if (Number.isNaN(dt.getTime())) return false;
  if (dt.getFullYear() !== y) return false;
  if (dt.getMonth() !== mo - 1) return false;
  if (dt.getDate() !== d) return false;
  if (dt.getHours() !== hh) return false;
  if (dt.getMinutes() !== mm) return false;

  return true;
}

function normalizeDateTimeInputStrict(raw) {
  const s = String(raw || "").trim();

  // принимает: YYYY-MM-DD HH:mm  и  YYYY.MM.DD HH:mm
  const m = s.match(/^(\d{4})[-.](\d{2})[-.](\d{2})\s+(\d{2}):(\d{2})$/);
  if (!m) return null;

  // приводим к единому виду: YYYY-MM-DD HH:mm
  const norm = `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}`;

  // строгая проверка реальной даты/времени (чтобы не пропустить 2026-29-01)
  if (!isValidNormalizedDateTime(norm)) return null;

  return norm;
}


function isPastDateTime(value) {
  const dt = parseDateFlexible(value);
  if (!dt) return false;
  return dt.getTime() < Date.now();
}

function ymdToLocalEndOfDay(value) {
  const m = String(value || "").trim().match(/^(\d{4})[-.](\d{2})[-.](\d{2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!Number.isInteger(y) || !Number.isInteger(mo) || !Number.isInteger(d)) return null;
  const dt = new Date(y, mo - 1, d, 23, 59, 59, 999);
  if (Number.isNaN(dt.getTime())) return null;
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return dt;
}

function getDraftTripStartForExpiration(draft) {
  const category = String(draft?.category || "").toLowerCase();
  if (category === "refused_flight") {
    return draft?.departureFlightDate || draft?.startFlightDate || draft?.startDate || null;
  }
  return draft?.startDate || draft?.departureFlightDate || draft?.startFlightDate || null;
}

function isExpirationAfterTripStart(draft, expirationValue) {
  const exp = parseDateFlexible(expirationValue);
  const tripStartRaw = getDraftTripStartForExpiration(draft);
  const tripStartEnd = ymdToLocalEndOfDay(tripStartRaw);
  if (!exp || !tripStartEnd) return false;
  return exp.getTime() > tripStartEnd.getTime();
}

function dateAtLocalMidnight(ymd) {
  const m = String(ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const dt = new Date(y, mo, d, 0, 0, 0, 0);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function isPastYMD(ymd) {
  const dt = dateAtLocalMidnight(ymd);
  if (!dt) return false;
  const today = new Date();
  const today0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return dt.getTime() < today0.getTime();
}

function isBeforeYMD(a, b) {
  const da = dateAtLocalMidnight(a);
  const db = dateAtLocalMidnight(b);
  if (!da || !db) return false;
  return da.getTime() < db.getTime();
}

/* ===================== IMAGES ===================== */
/**
 * В services.images могут быть:
 * - base64 data:image...
 * - http(s) URL
 * - относительный /path
 * - "tg:<file_id>"
 */
function getFirstImageUrl(svc) {
  // 0) разные варианты поля "готовая ссылка"
  const directCandidates = [
    svc?.imageUrl,
    svc?.image_url,
    svc?.thumbnailUrl,
    svc?.thumbnail_url,
    svc?.image,
    svc?.photo,
  ];

  for (const c of directCandidates) {
    if (typeof c === "string" && c.trim()) return c.trim();
  }

  let arr = svc?.images ?? null;

  if (typeof arr === "string") {
    try {
      arr = JSON.parse(arr);
    } catch {
      arr = [arr];
    }
  }
  if (!Array.isArray(arr)) arr = [];

  // fallback: фото из Telegram, если нет images
  if (!arr.length) {
    const d = parseDetailsAny(svc.details);
    const fid = (d.telegramPhotoFileId || "").trim();
    if (fid) return `tgfile:${fid}`;
    return null;
  }

  let v = arr[0];
  if (v && typeof v === "object") {
    v =
      v.url ||
      v.src ||
      v.path ||
      v.location ||
      v.href ||
      v.imageUrl ||
      v.image_url ||
      null;
  }
  if (typeof v !== "string") return null;

  v = v.trim();
  if (!v) return null;

  if (v.startsWith("tg:")) {
    const fileId = v.slice(3).trim();
    return fileId ? `tgfile:${fileId}` : null;
  }

  if (v.startsWith("data:image")) {
    // ✅ Telegram должен тянуть с прямого домена backend (Railway)
    return `${TG_IMAGE_BASE}/api/telegram/service-image/${svc.id}`;
  }
  
  if (v.startsWith("http://") || v.startsWith("https://")) return v;
  
  // относительные пути:
  if (v.startsWith("/")) return TG_IMAGE_BASE + v;
  
  // <-- ключевой фикс: если путь без "/" — тоже собираем URL
  return `${TG_IMAGE_BASE}/${v.replace(/^\/+/, "")}`;

}

/**
 * ✅ Точечный фикс по задаче:
 * - больше НЕ показываем "Отказной тур: ..." в inline description
 * - описание = только маршрут/страна/даты/цена (без префикса категории)
 */
function buildInlineDescription(svc, category, roleForInline) {
  const d = parseDetailsAny(svc.details);
  const parts = [];

  const from = d.directionFrom ? normalizeWeirdSeparator(d.directionFrom) : null;
  const to = d.directionTo ? normalizeWeirdSeparator(d.directionTo) : null;
  const country = d.directionCountry ? normalizeWeirdSeparator(d.directionCountry) : null;

  if (from && to) parts.push(`${from} → ${to}`);
  else if (to) parts.push(to);
  else if (from) parts.push(from);

  if (country) parts.push(country);

  const startRaw = d.departureFlightDate || d.startDate || d.startFlightDate || null;
  const endRaw = d.returnFlightDate || d.endDate || d.endFlightDate || null;

  if (startRaw && endRaw && String(startRaw) !== String(endRaw)) {
    parts.push(`${prettyDateTime(startRaw)}–${prettyDateTime(endRaw)}`);
  } else if (startRaw) {
    parts.push(prettyDateTime(startRaw));
  }

  const priceRaw = pickPrice(d, svc, roleForInline);
  const priceWithCur = formatPriceWithCurrency(priceRaw);
  if (priceWithCur) parts.push(priceWithCur);

  const s = parts.filter(Boolean).join(" · ").trim();
  return truncate(s || " ", 96);
}

/* ===================== ROLE RESOLUTION ===================== */

async function ensureProviderRole(ctx, { fresh = false } = {}) {
  if (!fresh && ctx.session?.role === "provider" && ctx.session?.linked) return "provider";

  const actorId = getActorId(ctx);
  if (!actorId) return ctx.session?.role || null;

  try {
    const providerId = await resolveProviderIdByTelegramChatId(actorId, {
      action: "restore_provider_session",
    });
    if (providerId) {
      if (!ctx.session) ctx.session = {};
      ctx.session.role = "provider";
      ctx.session.linked = true;
      ctx.session.pending = false;
      ctx.session.__providerFunnelProviderId = providerId;
      return "provider";
    }
  } catch (e) {
    console.log("[tg-bot] provider resolver error:", e?.message || e);
  }

  // Keep the legacy endpoint as a fallback while older installations migrate.
  try {
    const resProv = await axios.get(`/api/telegram/profile/provider/${actorId}`);
    if (resProv.data && resProv.data.success) {
      if (!ctx.session) ctx.session = {};
      ctx.session.role = "provider";
      ctx.session.linked = true;
      return "provider";
    }
  } catch (e) {
    if (e?.response?.status !== 404) {
      console.log(
        "[tg-bot] ensureProviderRole error:",
        e?.response?.data || e.message || e
      );
    }
  }
  return fresh ? null : ctx.session?.role || null;
}

async function ensureClientRole(ctx) {
  if (ctx.session?.role === "client") return "client";

  const actorId = getActorId(ctx);
  if (!actorId) return ctx.session?.role || null;

  try {
    const resClient = await axios.get(`/api/telegram/profile/client/${actorId}`);
    if (resClient.data && resClient.data.success) {
      if (!ctx.session) ctx.session = {};
      ctx.session.role = "client";
      ctx.session.linked = true;
      return "client";
    }
  } catch (e) {
    if (e?.response?.status !== 404) {
      console.log(
        "[tg-bot] ensureClientRole error:",
        e?.response?.data || e.message || e
      );
    }
  }
  return ctx.session?.role || null;
}

async function resolveRoleByUserId(userId, ctx) {
  if (isTelegramAdminUserId(userId)) {
    if (ctx && ctx.session) {
      ctx.session.role = "admin";
      ctx.session.linked = true;
    }
    return "admin";
  }

  try {
    const resProv = await axios.get(`/api/telegram/profile/provider/${userId}`);
    if (resProv.data && resProv.data.success) {
      if (ctx && ctx.session) {
        ctx.session.role = "provider";
        ctx.session.linked = true;
      }
      return "provider";
    }
  } catch (e) {
    if (e?.response?.status !== 404) {
      console.log(
        "[tg-bot] resolveRoleByUserId provider error:",
        e?.response?.data || e.message || e
      );
    }
  }

  try {
    const resClient = await axios.get(`/api/telegram/profile/client/${userId}`);
    if (resClient.data && resClient.data.success) {
      if (ctx && ctx.session) {
        ctx.session.role = "client";
        ctx.session.linked = true;
      }
      return "client";
    }
  } catch (e) {
    if (e?.response?.status !== 404) {
      console.log(
        "[tg-bot] resolveRoleByUserId client error:",
        e?.response?.data || e.message || e
      );
    }
  }

  return null;
}

/* ===================== WIZARD HELPERS (create refused_tour / refused_hotel) ===================== */

function resetServiceWizard(ctx) {
  if (!ctx.session) return;
  ctx.session.state = null;
  ctx.session.serviceDraft = null;
  ctx.session.wizardStack = null;
}

function isCreateWizardState(state) {
  const s = String(state || "");
  return (
    s === "svc_create_choose_category" ||
    s === "svc_ticket_event_date" ||
    s.startsWith("svc_create_") ||
    s.startsWith("svc_hotel_") ||
    s.startsWith("svc_author_") ||
    s.startsWith("author_stay_") ||
    s.startsWith("author_day_") ||
    s.startsWith("author_included_") ||
    s.startsWith("author_excluded_") ||
    s.startsWith("author_language_")
  );
}

let _providerDraftsReady = false;

async function ensureProviderServiceDraftsTable() {
  if (!pool || _providerDraftsReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS telegram_provider_service_drafts (
      id BIGSERIAL PRIMARY KEY,
      chat_id BIGINT NOT NULL,
      provider_id BIGINT,
      category TEXT,
      step TEXT NOT NULL DEFAULT 'category',
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      images JSONB NOT NULL DEFAULT '[]'::jsonb,
      wizard_stack JSONB NOT NULL DEFAULT '[]'::jsonb,
      status TEXT NOT NULL DEFAULT 'draft',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      submitted_at TIMESTAMPTZ,
      canceled_at TIMESTAMPTZ
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_tg_provider_service_drafts_chat_status
      ON telegram_provider_service_drafts(chat_id, status, updated_at DESC)
  `);

  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS ux_tg_provider_service_drafts_one_active
      ON telegram_provider_service_drafts(chat_id)
      WHERE status = 'draft'
  `);

  _providerDraftsReady = true;
}

async function resolveProviderIdByTelegramChatId(chatId, options = {}) {
  if (!pool) return null;
  const resolved = await resolveProviderByTelegramActorId(pool, chatId, {
    action: "telegram_bot",
    ...options,
  });
  return resolved?.id || null;
}

async function getActiveProviderServiceDraft(ctx) {
  if (!pool) return null;
  const chatId = getActorId(ctx) || ctx.from?.id || ctx.chat?.id || null;
  if (!chatId) return null;

  try {
    await ensureProviderServiceDraftsTable();

    const r = await pool.query(
      `
      SELECT *
        FROM telegram_provider_service_drafts
       WHERE chat_id = $1
         AND status = 'draft'
       ORDER BY updated_at DESC
       LIMIT 1
      `,
      [Number(chatId)]
    );

    return r.rows?.[0] || null;
  } catch (e) {
    console.error("[tg-bot] getActiveProviderServiceDraft error:", e?.message || e);
    return null;
  }
}

function hydrateProviderDraftSession(ctx, row) {
  if (!row || !ctx) return false;
  if (!ctx.session) ctx.session = {};

  const payload =
    row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
      ? row.payload
      : {};

  const images =
    Array.isArray(row.images)
      ? row.images
      : Array.isArray(payload.images)
        ? payload.images
        : [];

  const legacyDraftStateMap = {
    svc_author_transport: "svc_author_cancel",
    svc_author_guide: "svc_author_cancel",
  };
  
    const rawStep = String(row.step || "svc_create_choose_category");
    const normalizedStep = legacyDraftStateMap[rawStep] || rawStep;
  
    const wizardStack = (Array.isArray(row.wizard_stack) ? row.wizard_stack : [])
      .map((s) => legacyDraftStateMap[String(s || "")] || s)
      .filter((s) => !["svc_author_transport", "svc_author_guide"].includes(String(s || "")));

  ctx.session.serviceDraft = {
    ...payload,
    category: row.category || payload.category || null,
    images,
  };
  ctx.session.wizardStack = wizardStack;
  ctx.session.state = normalizedStep;
  ctx.session.editWiz = null;
  ctx.session.editDraft = null;
  ctx.session.editingServiceId = null;
  ctx.session.__draftRestoreOffered = false;

  return true;
}

function providerDraftCategoryLabel(category) {
  const c = String(category || "").toLowerCase();
  if (c === "author_tour") return "Авторский тур";
  if (c === "refused_hotel") return "Отказной отель";
  if (c === "refused_flight") return "Отказной авиабилет";
  if (c === "refused_ticket" || c === "refused_event_ticket") return "Отказной билет";
  if (c === "refused_tour") return "Отказной тур";
  return "Категория ещё не выбрана";
}

function providerDraftFilledCount(payload = {}) {
  if (!payload || typeof payload !== "object") return 0;
  const ignored = new Set(["images", "telegramPhotoFileId"]);
  return Object.entries(payload).filter(([key, value]) => {
    if (ignored.has(key)) return false;
    if (value === null || value === undefined || value === "") return false;
    if (Array.isArray(value)) return value.length > 0;
    return true;
  }).length;
}

async function replyProviderDraftResumePrompt(ctx, row) {
  const payload =
    row?.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
      ? row.payload
      : {};
  const category = row?.category || payload.category || "";
  const filled = providerDraftFilledCount(payload);
  const updatedAt = row?.updated_at
    ? new Date(row.updated_at).toLocaleString("ru-RU", {
        timeZone: "Asia/Tashkent",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  const stepLabels = {
    svc_create_choose_category: "Выбор категории",
  
    svc_author_title: "Название авторского тура",
    svc_author_country: "Страна направления",
    svc_author_from: "Город отправления",
    svc_author_to: "Маршрут / город прибытия",
    svc_author_start: "Дата начала тура",
    svc_author_end: "Дата окончания тура",
    svc_author_format: "Формат тура",
    svc_author_stays: "Проживание тура",
    author_stay_city: "Проживание: город",
    author_stay_hotel: "Проживание: отель",
    author_stay_nights: "Проживание: количество ночей",
    svc_author_program_days: "Программа тура",
    author_day_date: "Программа: дата дня",
    author_day_route: "Программа: маршрут дня",
    author_day_title: "Программа: заголовок дня",
    author_day_items: "Программа: пункты дня",
    svc_author_included: "Что включено",
    svc_author_not_included: "Что не включено",
    author_included_custom: "Что включено: свой пункт",
    author_excluded_custom: "Что не включено: свой пункт",
    svc_author_pax: "Количество человек",
    svc_author_language: "Язык гида",
    author_language_custom: "Язык гида: свой вариант",
    svc_author_meeting: "Место встречи",
    svc_author_cancel: "Условия отмены",
  
    svc_create_title: "Название услуги",
    svc_create_tour_country: "Страна направления",
    svc_create_tour_from: "Город отправления",
    svc_create_tour_to: "Город прибытия",
    svc_create_tour_start: "Дата начала тура",
    svc_create_tour_end: "Дата окончания тура",
    svc_create_flight_type: "Тип перелёта",
    svc_create_flight_departure: "Дата рейса вылета",
    svc_create_flight_return: "Дата рейса обратно",
    svc_create_flight_airline: "Авиакомпания",
    svc_ticket_event_date: "Дата мероприятия / билета",
    svc_create_flight_details: "Детали рейса",
    svc_create_tour_hotel: "Отель",
    svc_create_tour_accommodation: "Размещение",
    svc_create_tour_roomcat: "Категория номера",
    svc_create_tour_food: "Питание",
    svc_create_tour_transfer: "Трансфер",
    svc_create_tour_insurance: "Страховка",
    svc_create_tour_visa: "Виза",
    svc_create_tour_early_checkin: "Ранний заезд",
    svc_create_tour_fast_track: "Fast Track",
  
    svc_hotel_country: "Страна отеля",
    svc_hotel_city: "Город отеля",
    svc_hotel_name: "Название отеля",
    svc_hotel_checkin: "Дата заезда",
    svc_hotel_checkout: "Дата выезда",
    svc_hotel_roomcat: "Категория номера",
    svc_hotel_accommodation: "Размещение",
    svc_hotel_food: "Питание",
    svc_hotel_halal: "Halal",
    svc_hotel_transfer: "Трансфер",
    svc_hotel_changeable: "Можно менять",
    svc_hotel_pax: "Количество гостей",
    svc_hotel_insurance: "Страховка",
    svc_hotel_early_checkin: "Ранний заезд",
    svc_hotel_fast_track: "Fast Track",
  
    svc_create_price: "Цена для коллег",
    svc_create_grossPrice: "Цена для туристов",
    svc_create_expiration: "Срок актуальности",
    svc_create_additional_contact: "Дополнительный контакт",
    svc_create_photo: "Фото услуги",
  };

  const currentStepRaw = String(row?.step || "").trim();
  const currentStep = stepLabels[currentStepRaw] || currentStepRaw || "Не определён";

  await safeReply(
    ctx,
    `⚠️ <b>Создание услуги было прервано из-за обновления бота.</b>\n\n` +
      `Мы сохранили ваш черновик.\n` +
      `📌 Категория: <b>${escapeHtml(providerDraftCategoryLabel(category))}</b>\n` +
      `📝 Заполнено полей: <b>${filled}</b>\n` +
      `📍 Текущий шаг: <b>${escapeHtml(currentStep)}</b>\n` +
      (updatedAt ? `🕒 Последнее сохранение: <b>${escapeHtml(updatedAt)}</b>\n\n` : "\n") +
      `Хотите продолжить создание?`,
    {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: "▶️ Продолжить создание", callback_data: "tg_draft:continue" }],
          [{ text: "🗑 Удалить черновик", callback_data: "tg_draft:delete" }],
          [{ text: "🏠 В меню", callback_data: "prov_services:back" }],
        ],
      },
    }
  );
}

async function saveProviderServiceDraft(ctx) {
  if (!pool) return false;
  const chatId = getActorId(ctx) || ctx.from?.id || ctx.chat?.id || null;
  if (!chatId) return false;

  const state = String(ctx.session?.state || "");
  const payload = ctx.session?.serviceDraft || {};
  if (!isCreateWizardState(state) || !payload) return false;

  try {
    await ensureProviderServiceDraftsTable();

    const providerId = await resolveProviderIdByTelegramChatId(chatId, {
      action: "save_provider_service_draft",
      ctxFromId: ctx.from?.id,
      ctxChatId: ctx.chat?.id,
    });
    const category = payload.category || null;
    const images = Array.isArray(payload.images) ? payload.images : [];
    const wizardStack = Array.isArray(ctx.session?.wizardStack) ? ctx.session.wizardStack : [];

    const savedDraft = await pool.query(
      `
      INSERT INTO telegram_provider_service_drafts (
        chat_id,
        provider_id,
        category,
        step,
        payload,
        images,
        wizard_stack,
        status,
        updated_at
      )
      VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,'draft',NOW())
      ON CONFLICT (chat_id) WHERE status = 'draft'
      DO UPDATE SET
        provider_id = EXCLUDED.provider_id,
        category = EXCLUDED.category,
        step = EXCLUDED.step,
        payload = EXCLUDED.payload,
        images = EXCLUDED.images,
        wizard_stack = EXCLUDED.wizard_stack,
        updated_at = NOW()
      RETURNING id
      `,
      [
        Number(chatId),
        providerId,
        category,
        state,
        JSON.stringify(payload || {}),
        JSON.stringify(images),
        JSON.stringify(wizardStack),
      ]
    );
    console.info("[tg-bot] provider draft identity", {
      actorTelegramId: String(chatId),
      ctxFromId: ctx.from?.id || null,
      ctxChatId: ctx.chat?.id || null,
      resolvedProviderId: providerId,
      endpoint: null,
      action: "save_provider_service_draft",
      serviceId: null,
      draftId: savedDraft.rows?.[0]?.id || null,
    });

    return true;
  } catch (e) {
    console.error("[tg-bot] saveProviderServiceDraft error:", e?.message || e);
    return false;
  }
}

async function finishProviderServiceDraft(ctx, status = "submitted") {
  if (!pool) return false;
  const chatId = getActorId(ctx) || ctx.from?.id || ctx.chat?.id || null;
  if (!chatId) return false;

  try {
    await ensureProviderServiceDraftsTable();

    await pool.query(
      `
      UPDATE telegram_provider_service_drafts
         SET status = $2,
             updated_at = NOW(),
             submitted_at = CASE WHEN $2 = 'submitted' THEN COALESCE(submitted_at, NOW()) ELSE submitted_at END,
             canceled_at = CASE WHEN $2 = 'canceled' THEN COALESCE(canceled_at, NOW()) ELSE canceled_at END
       WHERE chat_id = $1
         AND status = 'draft'
      `,
      [Number(chatId), String(status || "submitted")]
    );

    return true;
  } catch (e) {
    console.error("[tg-bot] finishProviderServiceDraft error:", e?.message || e);
    return false;
  }
}

async function clearProviderServiceDraft(ctx) {
  return finishProviderServiceDraft(ctx, "canceled");
}


async function persistProviderCreateWizard(ctx) {
  try {
    if (
      isCreateWizardState(ctx?.session?.state) &&
      ctx?.session?.serviceDraft
    ) {
      await saveProviderServiceDraft(ctx);
    }
  } catch (e) {
    console.error("[tg-bot] persistProviderCreateWizard error:", e?.message || e);
  }
}


function forceCloseEditWizard(ctx) {
  if (!ctx?.session) return;

  // выключаем edit-wizard, чтобы он больше не перехватывал ввод
  if (typeof ctx.session.state === "string" && ctx.session.state.startsWith("svc_edit_")) {
    ctx.session.state = "";
  }
  if (
    ctx.session.editWiz &&
    typeof ctx.session.editWiz.step === "string" &&
    ctx.session.editWiz.step.startsWith("svc_edit_")
  ) {
    ctx.session.editWiz.step = "";
  }

  if (Array.isArray(ctx.session.wizardStack)) ctx.session.wizardStack = [];
  if (ctx.session.serviceDraft) delete ctx.session.serviceDraft;
}

function parseYesNo(text) {
  const t = text.trim().toLowerCase();
  if (["да", "ha", "xa", "yes", "y"].includes(t)) return true;
  if (["нет", "yo'q", "yoq", "yo‘q", "yok", "no", "n"].includes(t)) return false;
  return null;
}

function normalizePrice(text) {
  const cleaned = String(text || "")
    .replace(/[^0-9.,]/g, "")
    .replace(",", ".");
  const n = parseFloat(cleaned);
  if (Number.isNaN(n)) return null;
  return n;
}

function parsePaxTriple(text) {
  const t = String(text || "").trim();
  if (!t) return null;
  const parts = t.split(/[\/,\s]+/).filter(Boolean);
  if (parts.length !== 3) return null;

  const [a, c, i] = parts.map((x) => Number(String(x).replace(/[^\d]/g, "")));
  if ([a, c, i].some((n) => Number.isNaN(n) || n < 0)) return null;

  return { adt: a, chd: c, inf: i };
}

function shortDM(ymd) {
  const m = String(ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return `${m[3]}.${m[2]}`;
}
function shortDateRange(startYmd, endYmd) {
  const s = shortDM(startYmd);
  const e = shortDM(endYmd);
  if (!s && !e) return "";
  if (s && e && s !== e) {
    const sm = s.slice(3);
    const em = e.slice(3);
    const sd = s.slice(0, 2);
    const ed = e.slice(0, 2);
    if (sm === em) return `${sd}–${ed}.${sm}`;
    return `${s}–${e}`;
  }
  return s || e || "";
}

function autoTitleRefusedTour(draft) {
  const from = (draft.fromCity || "").trim();
  const to = (draft.toCity || "").trim();
  const range = shortDateRange(draft.startDate, draft.endDate);
  const dir = from && to ? `${from} → ${to}` : to || from || "";
  const parts = [];
  if (dir) parts.push(dir);
  if (range) parts.push(range);
  if (!parts.length) return "Отказной тур";
  return parts.join(" · ");
}
function autoTitleRefusedFlight(draft) {
  const from = String(draft.fromCity || draft.directionFrom || "").trim();
  const to = String(draft.toCity || draft.directionTo || "").trim();
  const dep = String(draft.departureFlightDate || "").trim();
  const ret = String(draft.returnFlightDate || "").trim();

  const route = [from, to].filter(Boolean).join(" → ");
  const dates = dep && ret ? `${dep}–${ret}` : (dep || ret || "");
  const parts = [route, dates].filter(Boolean);

  return parts.length ? `✈️ ${parts.join(" · ")}` : "✈️ Отказной авиабилет";
}

function buildDetailsForRefusedFlight(draft, netPriceNum) {
  // ВАЖНО: netPriceNum = уже нормализованная priceNum
  return normalizeRefusedFlightDetails({
    ...(draft.bookingPartyConfirmed ? { adt: draft.adt, chd: draft.chd, inf: draft.inf } : {}),
    directionCountry: draft.country || null,
    directionFrom: draft.fromCity || null,
    directionTo: draft.toCity || null,

    flightType: draft.flightType === "round_trip" ? "round_trip" : "one_way",
    oneWay: draft.flightType !== "round_trip",
    departureFlightDate: draft.departureFlightDate || null,
    returnFlightDate: draft.flightType === "round_trip" ? (draft.returnFlightDate || null) : null,

    // Wizard Engine v2: keep flight-specific fields in the same details JSON
    // that quality, moderation, cards and draft continuation read from.
    airline: draft.airline || draft.airCompany || draft.carrier || null,
    airCompany: draft.airline || draft.airCompany || draft.carrier || null,
    carrier: draft.airline || draft.airCompany || draft.carrier || null,
    flightNumber: draft.flightNumber || draft.flightDetails || null,
    flightDetails: draft.flightDetails || draft.flightNumber || null,

    netPrice: netPriceNum,
    grossPrice: draft.grossPriceNum ?? null,
    expiration: draft.expiration || null,

    isActive: true,
  });
}

function autoTitleRefusedTicket(draft) {
  const title = String(draft.title || "").trim();
  if (title) return title;
  const country = String(draft.country || "").trim();
  const city = String(draft.toCity || draft.fromCity || "").trim();
  const eventDate = String(draft.eventDate || draft.startDate || "").trim();
  return ["🎫 Отказной билет", country, city, eventDate].filter(Boolean).join(" · ");
}

function buildDetailsForRefusedTicket(draft, netPriceNum) {
  return {
    title: draft.title || "",
    directionCountry: draft.country || "",
    directionFrom: draft.fromCity || "",
    directionTo: draft.toCity || "",
    eventDate: draft.eventDate || draft.startDate || "",
    startDate: draft.eventDate || draft.startDate || "",
    netPrice: netPriceNum,
    grossPrice: draft.grossPriceNum ?? null,
    expiration: draft.expiration || null,
    isActive: true,
    telegramPhotoFileId: draft.telegramPhotoFileId || null,
  };
}

function autoTitleRefusedHotel(draft) {
  const hotel = (draft.hotel || "Отель").trim();
  const city = (draft.toCity || "").trim();
  const range = shortDateRange(draft.startDate, draft.endDate);
  const parts = [hotel];
  if (city) parts.push(city);
  if (range) parts.push(range);
  return parts.join(" · ");
}

// gross = net + % (по умолчанию 10%)
const DEFAULT_GROSS_MARKUP_PERCENT = Number(
  process.env.GROSS_MARKUP_PERCENT || "10"
);
function calcGrossFromNet(netNum) {
  const p = Number.isFinite(DEFAULT_GROSS_MARKUP_PERCENT)
    ? DEFAULT_GROSS_MARKUP_PERCENT
    : 10;
  return Math.round(netNum * (1 + p / 100));
}


function autoTitleAuthorTour(draft) {
  const title = String(draft.title || "").trim();
  if (title) return title;
  const country = String(draft.country || "").trim();
  const from = String(draft.fromCity || "").trim();
  const to = String(draft.toCity || "").trim();
  const range = shortDateRange(draft.startDate, draft.endDate);
  const route = [from, to].filter(Boolean).join(" → ");
  return ["Авторский тур", country, route, range].filter(Boolean).join(" · ");
}


function pluralRuNightsBot(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "";
  const abs = Math.abs(Math.trunc(n));
  const last = abs % 10;
  const last2 = abs % 100;
  if (last === 1 && last2 !== 11) return `${abs} ночь`;
  if (last >= 2 && last <= 4 && (last2 < 12 || last2 > 14)) return `${abs} ночи`;
  return `${abs} ночей`;
}

function cleanAuthorTourText(value) {
  return String(value || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\s*[⸻━]{2,}\s*/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function parseAuthorTourStaysFromText(value) {
  const raw = cleanAuthorTourText(value);
  if (!raw) return [];

  const out = [];
  const seen = new Set();

  const add = (hotel, nights, city) => {
    const h = String(hotel || "").replace(/[,.;\s]+$/g, "").trim();
    if (!h) return;
    const key = h.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      hotel: h,
      nights: Number.isFinite(Number(nights)) && Number(nights) > 0 ? Number(nights) : null,
      city: String(city || "").replace(/[,.;\s]+$/g, "").trim() || null,
    });
  };

  // Structured text like: Kar Hotel - 2 nights - Uzungol Mövenpick Hotel - 2 nights - Trabzon
  const durationRegex = /(.+?)\s*-\s*(\d+)\s*(?:nights?|ноч(?:ь|и|ей))\s*-\s*([^\n]+?)(?=\s+[A-ZА-ЯЁÜÖÇĞİŞ][^\n]*?\s*-\s*\d+\s*(?:nights?|ноч(?:ь|и|ей))\s*-|$)/giu;
  let m;
  while ((m = durationRegex.exec(raw))) add(m[1], m[2], m[3]);
  if (out.length) return out.slice(0, 8);

  // Program text like: Размещение в отеле Kar Hotel, Uzungöl
  const programHotelRegex = /Размещение\s+в\s+отеле\s+([^\n]+?)(?=\s+(?:🗓\s*)?ДЕНЬ\s*\d+|\s+Выезд|\s+Трансфер|\s+Возвращение|\s+Экскурсия|$)/giu;
  while ((m = programHotelRegex.exec(raw))) {
    const chunk = String(m[1] || "").trim();
    const [hotel, city] = chunk.split(/,\s*/);
    add(hotel, null, city || null);
  }

  return out.slice(0, 8);
}

function parseAuthorTourProgramDaysFromText(value) {
  const raw0 = cleanAuthorTourText(value)
    .replace(/\s*(?=(?:🗓\s*)?(?:ДЕНЬ|DAY)\s*\d+)/giu, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!raw0) return [];

  const dayRegex = /(?:🗓\s*)?(?:ДЕНЬ|DAY)\s*(\d+)\s*(?:\|\s*([^\n]+))?/giu;
  const matches = [];
  let m;
  while ((m = dayRegex.exec(raw0))) {
    matches.push({ index: m.index, end: dayRegex.lastIndex, day: Number(m[1]), dateLabel: String(m[2] || "").trim() });
  }

  if (!matches.length) return [];

  const days = [];
  for (let i = 0; i < matches.length; i += 1) {
    const cur = matches[i];
    const next = matches[i + 1];
    let body = raw0.slice(cur.end, next ? next.index : raw0.length).trim();
    body = body
      .replace(/^[-–—\s]+/g, "")
      .replace(/\s*(?:Цена\s+указана|Стоимость\s+указана)[\s\S]*$/i, "")
      .replace(/\s*(?:Для\s+бронирования|Для\s+брони|Бронирование|Обращайтесь)[\s\S]*$/i, "")
      .replace(/\s*(?:@\w{4,}|\+?\d[\d\s().-]{7,})[\s\S]*$/i, "")
      .trim();
    if (!body) continue;

    const routeMatch = body.match(/📍\s*([^✈🕒🏨🚐🌊🎢⛰🍃🛍🕳🌉🏞🛳☕🛫\n]+)/u);
    const route = routeMatch ? routeMatch[1].trim() : "";
    const stayMatch = body.match(/Размещение\s+в\s+отеле\s+([^\n]+?)(?=\s+(?:✈|🕒|🛫|🛬|🚐|🌊|🎢|⛰|🍃|🛍|🕳|🌉|🏞|🛳|☕|$))/iu);
    let stay = null;
    if (stayMatch) {
      const [hotel, city] = String(stayMatch[1] || "").split(/,\s*/);
      stay = { hotel: (hotel || "").trim(), city: (city || "").trim() || null, nights: null };
    }

    const text = body
      .replace(/\s+(?=(?:✈️?|🕒|🏨|🚐|🌊|🎢|⛰|🍃|🛍|🕳|🌉|🏞|🛳|☕|🛫|🛬|🚌|🚗|📍))/gu, "\n")
      .replace(/\n{2,}/g, "\n")
      .trim();

    days.push({ day: cur.day, dateLabel: cur.dateLabel, route, text, stay });
  }

  return days.slice(0, 30);
}

function buildDetailsForAuthorTour(draft, netPriceNum) {
  const durationMeta = calcAuthorDuration(draft.startDate, draft.endDate);

  const stays = Array.isArray(draft.stays)
    ? draft.stays
    : parseAuthorStaysInput(draft.staysText);

  const programDays = Array.isArray(draft.programDays)
    ? draft.programDays
    : parseAuthorProgramDaysInput(draft.programDaysText);

  return {
    title: draft.title || null,
    directionCountry: draft.country || null,
    directionFrom: draft.fromCity || null,
    directionTo: draft.toCity || null,

    startDate: draft.startDate || null,
    endDate: draft.endDate || null,
    days: durationMeta.days,
    nights: durationMeta.nights,
    duration: durationMeta.duration,

    tourFormat: draft.tourFormat || null,
    stays,
    programDays,

    // legacy fallback — не удаляем
    program: draft.program || draft.programDaysText || null,

    included: draft.included || null,
    notIncluded: draft.notIncluded || null,
    minPax: draft.minPax || null,
    maxPax: draft.maxPax || null,
    
    guideLanguages: Array.isArray(draft.languages) ? draft.languages : [],
    languages: Array.isArray(draft.languages) ? draft.languages : [],
    guideLanguage: Array.isArray(draft.languages)
      ? draft.languages.join(", ")
      : draft.guideLanguage || draft.language || null,
    language: Array.isArray(draft.languages)
      ? draft.languages.join(", ")
      : draft.guideLanguage || draft.language || null,
    
    meetingPoint: draft.meetingPoint || null,
    transport: draft.transport || null,
    guide: draft.guide || null,
    cancelPolicy: draft.cancelPolicy || null,

    netPrice: netPriceNum,
    grossPrice: draft.grossPriceNum ?? null,
    expiration: draft.expiration || null,
    isActive: true,
  };
}

function normalizeAuthorDateInput(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;

  let yyyy;
  let mm;
  let dd;

  let m = raw.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (m) {
    dd = Number(m[1]);
    mm = Number(m[2]);
    yyyy = Number(m[3]);
  } else {
    m = raw.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
    if (!m) return null;
    yyyy = Number(m[1]);
    mm = Number(m[2]);
    dd = Number(m[3]);
  }

  if (!Number.isInteger(yyyy) || !Number.isInteger(mm) || !Number.isInteger(dd)) return null;
  if (yyyy < 2000 || yyyy > 2100 || mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;

  const dt = new Date(Date.UTC(yyyy, mm - 1, dd));
  if (
    dt.getUTCFullYear() !== yyyy ||
    dt.getUTCMonth() !== mm - 1 ||
    dt.getUTCDate() !== dd
  ) {
    return null;
  }

  return `${String(yyyy).padStart(4, "0")}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

function formatAuthorDateDMY(value) {
  const iso = normalizeAuthorDateInput(value) || String(value || "").trim();
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(value || "").trim();
  return `${m[3]}.${m[2]}.${m[1]}`;
}

function calcAuthorDuration(startDate, endDate) {
  const s = normalizeAuthorDateInput(startDate);
  const e = normalizeAuthorDateInput(endDate);
  if (!s || !e) return { days: null, nights: null, duration: "" };

  const sd = new Date(`${s}T00:00:00Z`);
  const ed = new Date(`${e}T00:00:00Z`);
  const diff = Math.round((ed.getTime() - sd.getTime()) / 86400000);

  if (!Number.isFinite(diff) || diff <= 0) {
    return { days: null, nights: null, duration: "" };
  }

  const nights = diff;
  const days = diff + 1;
  return {
    days,
    nights,
    duration: `${days} дней / ${nights} ночей`,
  };
}

function parseAuthorStaysInput(value) {
  return String(value || "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split("|").map((x) => x.trim());
      return {
        city: parts[0] || "",
        hotel: parts[1] || "",
        nights: Number(parts[2] || 0) || null,
      };
    })
    .filter((x) => x.city && x.hotel);
}

function parseAuthorDayItemsInput(value) {
  const raw = String(value || "").trim();
  if (!raw) return [];

  return raw
    .replace(/\r/g, "\n")
    .split(/\n|;/g)
    .map((x) =>
      String(x || "")
        .trim()
        .replace(/^[\s•●▪▫◦·*-]+/g, "")
        .replace(/^—\s*/g, "")
        .trim()
    )
    .filter(Boolean);
}

function parseAuthorProgramDaysInput(value) {
  return String(value || "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const parts = line.split("|").map((x) => x.trim());
      const items = String(parts[4] || "")
        .split(";")
        .map((x) => x.trim())
        .filter(Boolean);

      const day = Number(parts[0] || index + 1) || index + 1;
      const dateLabel = parts[1] || "";
      const route = parts[2] || "";
      const title = parts[3] || route || "";
      const text = items.join("\n");

      return {
        day,
        number: day,
        date: dateLabel,
        dateLabel,
        route,
        title,
        items,
        text,
      };
    });
}

function buildDetailsForRefusedTour(draft, netPriceNum) {
  return {
    ...(draft.bookingPartyConfirmed ? { adt: draft.adt, chd: draft.chd, inf: draft.inf } : {}),
    ...(draft.companion !== undefined ? { companion: draft.companion } : {}),
    title: draft.title || "",
    directionCountry: draft.country || "",
    directionFrom: draft.fromCity || "",
    directionTo: draft.toCity || "",
    startDate: draft.startDate || "",
    endDate: draft.endDate || "",
    departureFlightDate: draft.departureFlightDate || "",
    returnFlightDate: draft.returnFlightDate || "",
    flightDetails: draft.flightDetails || "",
    hotel: draft.hotel || "",
    accommodation: draft.accommodation || "",

    // ✅ категория номера + питание (чтобы карточки совпадали)
    accommodationCategory: draft.roomCategory || "",
    roomCategory: draft.roomCategory || "", // legacy-совместимость
    food: draft.food || "",

    transferIncluded: !!draft.transferIncluded,
    transfer: draft.transferIncluded ? (draft.transfer || "included") : (draft.transfer || "none"),
    visaIncluded: !!draft.visaIncluded,
    visa: draft.visaIncluded ? (draft.visa || "included") : (draft.visa || "none"),

    insuranceIncluded: !!draft.insuranceIncluded,
    earlyCheckIn: !!draft.earlyCheckIn,
    arrivalFastTrack: !!draft.arrivalFastTrack,
    
    netPrice: netPriceNum,
    grossPrice: typeof draft.grossPriceNum === "number" ? draft.grossPriceNum : null,
    expiration: draft.expiration || null,
    isActive: true,
    telegramPhotoFileId: draft.telegramPhotoFileId || null,
  };
}

function buildDetailsForRefusedHotel(draft, netPriceNum) {
  return {
    ...(draft.companion !== undefined ? { companion: draft.companion } : {}),
    title: draft.title || "",
    directionCountry: draft.country || "",
    directionTo: draft.toCity || "",
    hotel: draft.hotel || "",
    startDate: draft.startDate || "",
    endDate: draft.endDate || "",
    accommodationCategory: draft.roomCategory || "",
    accommodation: draft.accommodation || "",
    food: draft.food || "",
    halal: typeof draft.halal === "boolean" ? draft.halal : false,
    transfer: draft.transfer || "",
    changeable: typeof draft.changeable === "boolean" ? draft.changeable : false,
    adt: typeof draft.adt === "number" ? draft.adt : 0,
    chd: typeof draft.chd === "number" ? draft.chd : 0,
    inf: typeof draft.inf === "number" ? draft.inf : 0,

    insuranceIncluded: !!draft.insuranceIncluded,
    earlyCheckIn: !!draft.earlyCheckIn,
    arrivalFastTrack: !!draft.arrivalFastTrack,
    
    // legacy
    accommodationADT: typeof draft.adt === "number" ? draft.adt : 0,
    accommodationCHD: typeof draft.chd === "number" ? draft.chd : 0,
    accommodationINF: typeof draft.inf === "number" ? draft.inf : 0,
    netPrice: netPriceNum,
    grossPrice: typeof draft.grossPriceNum === "number" ? draft.grossPriceNum : null,
    expiration: draft.expiration || null,
    isActive: true,
    telegramPhotoFileId: draft.telegramPhotoFileId || null,
  };
}

function wizNavKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [{ text: "⏭ Пропустить", callback_data: "svc_wiz:skip" }],
        [
          { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
          { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
        ],
      ],
    },
  };
}




function optionButtonText(value) {
  if (value && typeof value === "object") {
    const code = String(value.code || "").trim();
    const label = String(value.label || "").trim();
    return code && label ? `${code} — ${label}` : (label || code || "Вариант");
  }
  return String(value || "").trim();
}

function optionValueByIndex(field, index) {
  const list = Array.isArray(SERVICE_FIELD_OPTIONS[field]) ? SERVICE_FIELD_OPTIONS[field] : [];
  const n = Number(index);
  if (!Number.isInteger(n) || n < 0 || n >= list.length) return "";
  const value = list[n];
  if (value && typeof value === "object") return String(value.code || value.label || "").trim();
  return String(value || "").trim();
}

function optionStringKeyboard(field, callbackPrefix, mode = "create") {
  const list = Array.isArray(SERVICE_FIELD_OPTIONS[field]) ? SERVICE_FIELD_OPTIONS[field] : [];
  const nav = mode === "edit"
    ? [
        { text: "⏭ Пропустить", callback_data: "svc_edit:skip" },
        { text: "⬅️ Назад", callback_data: "svc_edit_back" },
        { text: "❌ Отмена", callback_data: "svc_edit_cancel" },
      ]
    : [
        { text: "⏭ Пропустить", callback_data: "svc_wiz:skip" },
        { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
        { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
      ];

  const rows = [];
  for (let i = 0; i < list.length; i += 2) {
    rows.push(list.slice(i, i + 2).map((value, offset) => ({
      text: optionButtonText(value),
      // Telegram callback_data has a hard 64-byte limit. Store only a short index,
      // not a Cyrillic/URL-encoded value.
      callback_data: `${callbackPrefix}:${i + offset}`,
    })));
  }
  rows.push([{ text: "✍️ Свой вариант", callback_data: `${callbackPrefix}:custom` }]);
  rows.push(nav);
  return { reply_markup: { inline_keyboard: rows } };
}

function countryChoiceKeyboard(mode = "create") {
  return optionStringKeyboard("destinationCountry", mode === "edit" ? "svc_edit_country_pick" : "svc_country_pick", mode);
}

function departureCityChoiceKeyboard(mode = "create", flow = "tour") {
  const prefix = mode === "edit" ? `svc_edit_departure_city:${flow}` : `svc_departure_city:${flow}`;
  return optionStringKeyboard("departureCity", prefix, mode);
}

const ACCOMMODATION_OPTIONS = SERVICE_FIELD_OPTIONS.accommodation;

function accommodationFullLabel(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const found = findOptionByCode("accommodation", raw);
  return found ? `${found.code} (${found.label})` : raw;
}

function normalizeAccommodationInput(value) {
  return normalizeOptionValue("accommodation", value);
}

function accommodationChoiceKeyboard(mode = "create", flow = "tour") {
  const prefix = mode === "edit" ? "svc_edit_accommodation" : "svc_accommodation";
  const nav = mode === "edit"
    ? [
        { text: "⏭ Пропустить", callback_data: "svc_edit:skip" },
        { text: "⬅️ Назад", callback_data: "svc_edit_back" },
        { text: "❌ Отмена", callback_data: "svc_edit_cancel" },
      ]
    : [
        { text: "⏭ Пропустить", callback_data: "svc_wiz:skip" },
        { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
        { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
      ];

  return {
    reply_markup: {
      inline_keyboard: [
        ACCOMMODATION_OPTIONS.slice(0, 2).map((x) => ({
          text: `${x.code} (${x.label})`,
          callback_data: `${prefix}:${flow}:${x.code}`,
        })),
        ACCOMMODATION_OPTIONS.slice(2).map((x) => ({
          text: `${x.code} (${x.label})`,
          callback_data: `${prefix}:${flow}:${x.code}`,
        })),
        [{ text: "✍️ Свой вариант", callback_data: `${prefix}:${flow}:custom` }],
        nav,
      ],
    },
  };
}


const MEAL_OPTIONS = SERVICE_FIELD_OPTIONS.meal;

function mealFullLabel(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const found = findOptionByCode("meal", raw);
  return found ? `${found.code} (${found.label})` : raw;
}

function normalizeMealInput(value) {
  return normalizeOptionValue("meal", value);
}

function mealChoiceKeyboard(mode = "create", flow = "tour") {
  const prefix = mode === "edit" ? "svc_edit_meal" : "svc_meal";
  const nav = mode === "edit"
    ? [
        { text: "⏭ Пропустить", callback_data: "svc_edit:skip" },
        { text: "⬅️ Назад", callback_data: "svc_edit_back" },
        { text: "❌ Отмена", callback_data: "svc_edit_cancel" },
      ]
    : [
        { text: "⏭ Пропустить", callback_data: "svc_wiz:skip" },
        { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
        { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
      ];

  return {
    reply_markup: {
      inline_keyboard: [
        MEAL_OPTIONS.slice(0, 3).map((x) => ({
          text: `${x.code} — ${x.label}`,
          callback_data: `${prefix}:${flow}:${x.code}`,
        })),
        MEAL_OPTIONS.slice(3).map((x) => ({
          text: `${x.code} — ${x.label}`,
          callback_data: `${prefix}:${flow}:${x.code}`,
        })),
        [{ text: "✍️ Свой вариант", callback_data: `${prefix}:${flow}:custom` }],
        nav,
      ],
    },
  };
}

const ROOM_CATEGORY_OPTIONS = SERVICE_FIELD_OPTIONS.roomCategory;

function roomCategoryChoiceKeyboard(mode = "create", flow = "tour") {
  const prefix = mode === "edit" ? "svc_edit_roomcat" : "svc_roomcat";
  const nav = mode === "edit"
    ? [
        { text: "⏭ Пропустить", callback_data: "svc_edit:skip" },
        { text: "⬅️ Назад", callback_data: "svc_edit_back" },
        { text: "❌ Отмена", callback_data: "svc_edit_cancel" },
      ]
    : [
        { text: "⏭ Пропустить", callback_data: "svc_wiz:skip" },
        { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
        { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
      ];
  return {
    reply_markup: {
      inline_keyboard: [
        ROOM_CATEGORY_OPTIONS.slice(0, 2).map((x) => ({ text: x, callback_data: `${prefix}:${flow}:${encodeURIComponent(x)}` })),
        ROOM_CATEGORY_OPTIONS.slice(2, 4).map((x) => ({ text: x, callback_data: `${prefix}:${flow}:${encodeURIComponent(x)}` })),
        ROOM_CATEGORY_OPTIONS.slice(4).map((x) => ({ text: x, callback_data: `${prefix}:${flow}:${encodeURIComponent(x)}` })),
        [{ text: "✍️ Свой вариант", callback_data: `${prefix}:${flow}:custom` }],
        nav,
      ],
    },
  };
}

const HOTEL_TRANSFER_OPTIONS = SERVICE_FIELD_OPTIONS.hotelTransfer;

function hotelTransferChoiceKeyboard(mode = "create") {
  const prefix = mode === "edit" ? "svc_edit_hotel_transfer_pick" : "svc_hotel_transfer_pick";
  const nav = mode === "edit"
    ? [
        { text: "⏭ Пропустить", callback_data: "svc_edit:skip" },
        { text: "⬅️ Назад", callback_data: "svc_edit_back" },
        { text: "❌ Отмена", callback_data: "svc_edit_cancel" },
      ]
    : [
        { text: "⏭ Пропустить", callback_data: "svc_wiz:skip" },
        { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
        { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
      ];
  return {
    reply_markup: {
      inline_keyboard: [
        HOTEL_TRANSFER_OPTIONS.map((x) => ({ text: x.label, callback_data: `${prefix}:${x.code}` })),
        [{ text: "✍️ Свой вариант", callback_data: `${prefix}:custom` }],
        nav,
      ],
    },
  };
}

const AIRLINE_OPTIONS = SERVICE_FIELD_OPTIONS.airline;

function airlineChoiceKeyboard(mode = "create") {
  const prefix = mode === "edit" ? "svc_edit_airline_pick" : "svc_airline_pick";
  const nav = mode === "edit"
    ? [
        { text: "⏭ Пропустить", callback_data: "svc_edit:skip" },
        { text: "⬅️ Назад", callback_data: "svc_edit_back" },
        { text: "❌ Отмена", callback_data: "svc_edit_cancel" },
      ]
    : [
        { text: "⏭ Пропустить", callback_data: "svc_wiz:skip" },
        { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
        { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
      ];
  return {
    reply_markup: {
      inline_keyboard: [
        AIRLINE_OPTIONS.slice(0, 2).map((x) => ({ text: `${x.code} — ${x.label}`, callback_data: `${prefix}:${x.code}` })),
        AIRLINE_OPTIONS.slice(2, 4).map((x) => ({ text: `${x.code} — ${x.label}`, callback_data: `${prefix}:${x.code}` })),
        AIRLINE_OPTIONS.slice(4).map((x) => ({ text: `${x.code} — ${x.label}`, callback_data: `${prefix}:${x.code}` })),
        [{ text: "✍️ Свой вариант", callback_data: `${prefix}:custom` }],
        nav,
      ],
    },
  };
}

function airlineValueFromCode(code) {
  const found = findOptionByCode("airline", code);
  return found ? `${found.code} — ${found.label}` : String(code || "").trim();
}

function getServiceWizardOrder(category = "", state = "", draft = {}) {
  return getServiceWizardSteps(category, state, draft);
}

function getServiceEditWizardOrder(category = "", state = "") {
  return getEditWizardSteps(category, state);
}


function wizardProgressText(ctx, state) {
  const draft = ctx.session?.serviceDraft || {};
  const order = getServiceWizardOrder(draft.category, state);
  const idx = order.indexOf(state);
  if (idx < 0) return "";
  const categoryLabel = providerDraftCategoryLabel(draft.category || "");
  const pct = Math.round(((idx + 1) / order.length) * 100);
  const barSize = 8;
  const filled = Math.max(1, Math.round((pct / 100) * barSize));
  const bar = "●".repeat(filled) + "○".repeat(Math.max(0, barSize - filled));
  return `🧭 <b>${escapeHtml(categoryLabel)}</b>\nШаг <b>${idx + 1}</b> из <b>${order.length}</b> · ${pct}%\n${bar}`;
}

function legacyUrgencyLabel(value) {
  const v = String(value || "").toLowerCase();
  if (v === "urgent") return "🔴 Срочно: сегодня";
  if (v === "soon") return "🟠 В течение 1–3 дней";
  if (v === "normal") return "🟢 Не срочно";
  return "Не указано";
}

function buildProofKeyboard(serviceId, count = 0, category = "") {
  const rows = [
    [{ text: count > 0 ? "➕ Добавить ещё подтверждение" : "📎 Какое подтверждение отправить?", callback_data: `proof:add_more:${Number(serviceId || 0)}` }],
  ];

  if (["refused_tour", "refused_hotel"].includes(category)) rows.push([{ text: "👥 Попутчик", callback_data: `comp:open:${Number(serviceId || 0)}` }]);
  if (["refused_tour", "refused_hotel"].includes(category)) rows.push([{ text: "🎉 Гала-ужин", callback_data: `gala:open:${Number(serviceId || 0)}` }]);

  if (count > 0) {
    rows.push([{ text: "🧾 Предпросмотр карточки", callback_data: `proof:card:${Number(serviceId || 0)}` }]);
    rows.push([
      { text: "💰 Цена", callback_data: `proof:edit:${Number(serviceId || 0)}:price` },
      { text: "📅 Даты", callback_data: `proof:edit:${Number(serviceId || 0)}:dates` },
    ]);
    rows.push([
      { text: "✏️ Редактировать", callback_data: `proof:edit:${Number(serviceId || 0)}:details` },
      { text: "📎 Подтверждение", callback_data: `proof:add_more:${Number(serviceId || 0)}` },
    ]);
    rows.push([{ text: "👀 Посмотреть подтверждения", callback_data: `proof:view:${Number(serviceId || 0)}` }]);
    rows.push([{ text: "🗑 Удалить последнее", callback_data: "proof:delete_last" }]);
    rows.push([{ text: "✅ Отправить на модерацию", callback_data: `proof:submit:${Number(serviceId || 0)}` }]);
  }

  rows.push([{ text: "❌ Отменить отправку", callback_data: "proof:cancel" }]);
  return { reply_markup: { inline_keyboard: rows } };
}

function buildDraftProofSummary(ctx, serviceId, count = 0) {
  const draft = ctx.session?.serviceDraft || {};
  const category = ctx.session?.awaitingProofForCategory || draft.category || "";
  const lines = [];
  lines.push(`📌 <b>${escapeHtml(providerDraftCategoryLabel(category))}</b>${serviceId ? ` <code>#${serviceId}</code>` : ""}`);
  if (draft.title) lines.push(`📝 ${escapeHtml(draft.title)}`);
  const route = [draft.country, draft.fromCity, draft.toCity].filter(Boolean).join(" → ");
  if (route) lines.push(`🌍 ${escapeHtml(route)}`);
  if (draft.startDate || draft.endDate) lines.push(`📅 ${escapeHtml([draft.startDate, draft.endDate].filter(Boolean).join(" → "))}`);
  if (draft.price) lines.push(`💰 Цена для коллег: ${escapeHtml(draft.price)}`);
  if (draft.grossPrice) lines.push(`💳 Для туристов: ${escapeHtml(draft.grossPrice)}`);
  if (draft.pricePeriod || draft.surchargesStatus) lines.push(escapeHtml(require('../ai/bookingPricing').pricingText(draft)));
  lines.push(`📎 Подтверждений: <b>${Number(count || 0)}</b>`);
  return lines.join("\n");
}

async function getProofImagesForService(serviceId) {
  if (!pool || !serviceId) return [];
  // Ownership is checked by the caller because this helper is also used to render
  // already-authorized service cards.
  const r = await pool.query(
    `SELECT details FROM services WHERE id = $1 LIMIT 1`,
    [Number(serviceId)]
  );
  const details = r.rows?.[0]?.details && typeof r.rows[0].details === "object" ? r.rows[0].details : {};
  return Array.isArray(details.proofImages) ? details.proofImages.filter(Boolean) : [];
}

async function assertTelegramActorOwnsService(ctx, serviceId, action) {
  if(String(action || "").startsWith("proof") && (ctx.chat?.type!=="private" || String(ctx.chat?.id)!==String(ctx.from?.id))){
    const error=new Error("Подтверждения доступны только в личном чате с ботом.");error.status=403;throw error;
  }
  const actorTelegramId = ctx?.from?.id;
  const resolved = await resolveProviderByTelegramActorId(pool, actorTelegramId, {
    action,
    serviceId,
  });
  if (!resolved?.id) {
    const error = new Error("Provider not found");
    error.code = "PROVIDER_NOT_FOUND";
    error.status = 404;
    throw error;
  }
  const owned = await pool.query(
    `SELECT id, provider_id FROM services WHERE id = $1 AND provider_id = $2 LIMIT 1`,
    [Number(serviceId), resolved.id]
  );
  if (!owned.rowCount) {
    const error = new Error("Service does not belong to Telegram actor");
    error.code = "SERVICE_PROVIDER_MISMATCH";
    error.status = 403;
    throw error;
  }
  return resolved.id;
}

async function replyProofUploadPrompt(ctx, { serviceId, category, isEditMode = false, service } = {}) {
  if (!ctx.session) ctx.session = {};
  if (serviceId) ctx.session.awaitingProofForServiceId = Number(serviceId);
  if (category) ctx.session.awaitingProofForCategory = String(category || "").toLowerCase();

  const count = (await getProofImagesForService(serviceId)).length;
  await safeReply(
    ctx,
    `📎 <b>Подтверждение услуги #${escapeHtml(serviceId)}</b>\n\n` +
      (service?.title ? `📝 ${escapeHtml(service.title)}\n\n` : "") +
      (category === "refused_flight" ? "✈️ Пришлите билет или скриншот бронирования рейса.\n" : category === "refused_hotel" ? "🏨 Пришлите бронь отеля или ваучер.\n" : "🧳 Пришлите бронь тура или ваучер.\n") +
      `💬 Подойдёт и переписка с поставщиком.\n\n` +
      `👀 Должны быть видны услуга, даты и подтверждение брони. Цену можно подтвердить отдельно.\n` +
      `🔒 Скройте ФИО, документы, QR-коды и оплату. Файлы увидят только модераторы.\n` +
      `❌ Реклама и фото без подтверждения брони не подходят.\n` +
      `📄 PDF → скриншот нужной страницы.\n\n` +
      `📎 <b>Прикреплено:</b> ${count}.\n` +
      `👇 Нажмите 📎 и отправьте фото / скриншот. Затем — «✅ Отправить на модерацию».`,
    {
      parse_mode: "HTML",
      ...buildProofKeyboard(serviceId, count, ctx.session?.awaitingProofForCategory || ctx.session?.serviceDraft?.category),
    }
  );
}

async function sendProofPreview(ctx, serviceId) {
  await assertTelegramActorOwnsService(ctx,serviceId,"proof_view");
  const images = await getProofImagesForService(serviceId);
  if (!images.length) {
    await safeReply(ctx, "📎 Доказательства пока не загружены. Отправьте фото/скриншот сюда в чат.", buildProofKeyboard(serviceId, 0, ctx.session?.awaitingProofForCategory || ctx.session?.serviceDraft?.category));
    return;
  }

  await safeReply(ctx, `👀 Загружено доказательств: ${images.length}. Показываю первые ${Math.min(images.length, 8)}.`);

  for (const item of images.slice(0, 8)) {
    const s = String(item || "");
    try {
      if (s.startsWith("data:image/")) {
        const base64 = s.split(",")[1] || "";
        const buf = Buffer.from(base64, "base64");
        await ctx.replyWithPhoto({ source: buf }, { caption: "📎 Подтверждение" });
      } else {
        await ctx.replyWithPhoto(s, { caption: "📎 Подтверждение" });
      }
    } catch (e) {
      console.error("[tg-bot] proof preview item error:", e?.message || e);
    }
  }

  await safeReply(ctx, "Что сделать дальше?", buildProofKeyboard(serviceId, images.length, ctx.session?.awaitingProofForCategory || ctx.session?.serviceDraft?.category));
}


async function sendProofCardPreview(ctx, serviceId) {
  await assertTelegramActorOwnsService(ctx,serviceId,"proof_card_view");
  if (!pool || !serviceId) return;
  const r = await pool.query(`SELECT * FROM services WHERE id = $1 LIMIT 1`, [Number(serviceId)]);
  const svc = r.rows?.[0] || null;
  if (!svc) {
    await safeReply(ctx, "⚠️ Услуга для предпросмотра не найдена.");
    return;
  }
  try {
    if (typeof svc.details === "string") svc.details = JSON.parse(svc.details);
  } catch {}
  try {
    if (typeof svc.images === "string") svc.images = JSON.parse(svc.images);
  } catch {}

  const category = String(svc.category || svc.type || "refused_tour").toLowerCase();
  const built = buildServiceMessage(svc, category, "provider", { forceRefused: true });
  const caption =
    `🧾 <b>Предпросмотр перед модерацией</b>\n\n` +
    `${built.text || "Карточка сформирована."}\n\n` +
    `Проверьте, как выглядит услуга. Если всё верно — отправьте на модерацию.`;
  const proofCount = (await getProofImagesForService(serviceId)).length;
  const kb = buildProofKeyboard(serviceId, proofCount, category).reply_markup;

  if (built.photoUrl) {
    await safeReplyWithPhoto(ctx, built.photoUrl, caption, {
      parse_mode: "HTML",
      reply_markup: kb,
    });
    return;
  }

  await safeReply(ctx, caption, {
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: kb,
  });
}

async function deleteLastProofImage(ctx) {
  const serviceId = Number(ctx.session?.awaitingProofForServiceId || 0);
  if (!serviceId) return;
  await assertTelegramActorOwnsService(ctx, serviceId, "proof_delete");

  const r = await pool.query(`SELECT details,status,moderation_status FROM services WHERE id = $1 LIMIT 1`, [serviceId]);
  if(r.rows[0]?.status==="pending" || r.rows[0]?.moderation_status==="pending"){await safeReply(ctx,"Услуга уже на модерации. Менять proof сейчас нельзя.");return;}
  const currentDetails = r.rows?.[0]?.details && typeof r.rows[0].details === "object" ? r.rows[0].details : {};
  const proofImages = Array.isArray(currentDetails.proofImages) ? currentDetails.proofImages.filter(Boolean) : [];
  if (!proofImages.length) {
    await safeReply(ctx, "📎 Список доказательств уже пуст.", buildProofKeyboard(serviceId, 0, ctx.session?.awaitingProofForCategory || ctx.session?.serviceDraft?.category));
    return;
  }

  proofImages.pop();
  const proofUpdate=await pool.query(
    `UPDATE services SET details = $1::jsonb, updated_at = NOW() WHERE id = $2 AND status IS DISTINCT FROM 'pending' AND moderation_status IS DISTINCT FROM 'pending'`,
    [JSON.stringify({ ...currentDetails, proofImages }), serviceId]
  );
  if(!proofUpdate.rowCount){await safeReply(ctx,"Статус услуги изменился. Обновите карточку.");return;}
  await safeReply(ctx, `🗑 Последнее доказательство удалено. Осталось: ${proofImages.length}.`, buildProofKeyboard(serviceId, proofImages.length, ctx.session?.awaitingProofForCategory || ctx.session?.serviceDraft?.category));
}

function yesNoWizardKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [
          { text: "✅ Да", callback_data: "wiz_bool:yes" },
          { text: "❌ Нет", callback_data: "wiz_bool:no" },
        ],
        [{ text: "⏭ Пропустить", callback_data: "svc_wiz:skip" }],
        [
          { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
          { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
        ],
      ],
    },
  };
}

function authorDayNavKeyboard({ skip = true } = {}) {
  const rows = [];

  if (skip) {
    rows.push([{ text: "⏭ Пропустить", callback_data: "svc_wiz:skip" }]);
  }

  rows.push([
    { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
    { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
  ]);

  return {
    reply_markup: {
      inline_keyboard: rows,
    },
  };
}


const AUTHOR_INCLUDED_PRESETS = [
  { key:"flights", label:"Авиабилеты", icon:"✈️" },
  { key:"stay", label:"Проживание", icon:"🏨" },

  { key:"transfer", label:"Трансферы", icon:"🚐" },
  { key:"visa", label:"Виза", icon:"🛂" },

  { key:"guide", label:"Гид", icon:"🧑‍🏫" },
  { key:"insurance", label:"Страхование", icon:"🛡" },

  { key:"excursions", label:"Экскурсии", icon:"🎟" },
  { key:"entrance", label:"Входные билеты", icon:"🎫" },

  { key:"escort", label:"Сопровождение", icon:"📞" },
  { key:"lunch", label:"Обед", icon:"🍲" },

  { key:"dinner", label:"Ужин", icon:"🍽" },
  { key:"photo", label:"Фото/видео съёмка", icon:"📸" },
];

const AUTHOR_EXCLUDED_PRESETS = [
  { key: "flight", icon: "✈️", label: "Авиабилеты" },
  { key: "visa", icon: "🛂", label: "Виза" },

  { key: "insurance", icon: "🛡", label: "Страхование" },
  { key: "personal", icon: "💸", label: "Личные расходы" },

  { key: "shopping", icon: "🛍", label: "Шопинг" },
  { key: "citytax", icon: "🏨", label: "Туристический сбор" },

  { key: "optional", icon: "🎟", label: "Доп. экскурсии" },
  { key: "single", icon: "🛏", label: "Single доплата" },

  { key: "lunch", icon: "🍲", label: "Обед" },
  { key: "dinner", icon: "🍽", label: "Ужин" },

  { key: "photo", icon: "📸", label: "Фото/видео съёмка" },
  { key: "tips", icon: "💵", label: "Чаевые" },
];

function normalizeAuthorList(value) {
  if (Array.isArray(value)) {
    return value.map((x) => String(x || "").trim()).filter(Boolean);
  }

  const raw = String(value || "").trim();
  if (!raw) return [];

  return raw
    .replace(/\r/g, "\n")
    .split(/\n|;/g)
    .map((x) =>
      String(x || "")
        .trim()
        .replace(/^[\s•●▪▫◦·*-]+/g, "")
        .replace(/^—\s*/g, "")
        .trim()
    )
    .filter(Boolean);
}

function authorPresetByKey(kind, key) {
  const list = kind === "excluded" ? AUTHOR_EXCLUDED_PRESETS : AUTHOR_INCLUDED_PRESETS;
  return list.find((x) => x.key === key) || null;
}

function toggleAuthorListItem(list, item) {
  const arr = normalizeAuthorList(list);
  const value = String(item || "").trim();
  if (!value) return arr;

  const idx = arr.findIndex((x) => x.toLowerCase() === value.toLowerCase());
  if (idx >= 0) {
    arr.splice(idx, 1);
    return arr;
  }

  arr.push(value);
  return arr;
}

function formatAuthorListPreview(items) {
  const arr = normalizeAuthorList(items);
  if (!arr.length) return "Пока ничего не выбрано.";
  return arr.map((x, i) => `${i + 1}. ${x}`).join("\n");
}

function buildAuthorIncludedKeyboard(selected = []) {
  const picked = new Set(normalizeAuthorList(selected).map((x) => x.toLowerCase()));
  const rows = [];

  for (let i = 0; i < AUTHOR_INCLUDED_PRESETS.length; i += 2) {
    const pair = AUTHOR_INCLUDED_PRESETS.slice(i, i + 2).map((item) => ({
      text: `${picked.has(item.label.toLowerCase()) ? "✅" : "⬜️"} ${item.icon} ${item.label}`,
      callback_data: `author_included:toggle:${item.key}`,
    }));
    rows.push(pair);
  }

  rows.push([{ text: "➕ Свой пункт", callback_data: "author_included:custom" }]);
  rows.push([{ text: "✅ Продолжить", callback_data: "author_included:done" }]);
  rows.push([
    { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
    { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
  ]);

  return rows;
}

function buildAuthorExcludedKeyboard(selected = []) {
  const picked = new Set(normalizeAuthorList(selected).map((x) => x.toLowerCase()));
  const rows = [];

  for (let i = 0; i < AUTHOR_EXCLUDED_PRESETS.length; i += 2) {
    const pair = AUTHOR_EXCLUDED_PRESETS.slice(i, i + 2).map((item) => ({
      text: `${picked.has(item.label.toLowerCase()) ? "✅" : "⬜️"} ${item.icon} ${item.label}`,
      callback_data: `author_excluded:toggle:${item.key}`,
    }));
    rows.push(pair);
  }

  rows.push([{ text: "➕ Свой пункт", callback_data: "author_excluded:custom" }]);
  rows.push([{ text: "✅ Продолжить", callback_data: "author_excluded:done" }]);
  rows.push([{ text: "⏭ Пропустить", callback_data: "svc_wiz:skip" }]);
  rows.push([
    { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
    { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
  ]);

  return rows;
}

async function replyAuthorIncludedBuilder(ctx) {
  if (!ctx.session) ctx.session = {};
  if (!ctx.session.serviceDraft) ctx.session.serviceDraft = {};
  const selected = normalizeAuthorList(ctx.session.serviceDraft.included);

  await ctx.reply(
    `✅ Что включено в стоимость?\n\nВыбрано:\n${formatAuthorListPreview(selected)}`,
    {
      reply_markup: {
        inline_keyboard: buildAuthorIncludedKeyboard(selected),
      },
    }
  );
}

async function replyAuthorExcludedBuilder(ctx) {
  if (!ctx.session) ctx.session = {};
  if (!ctx.session.serviceDraft) ctx.session.serviceDraft = {};
  const selected = normalizeAuthorList(ctx.session.serviceDraft.notIncluded);

  await ctx.reply(
    `➖ Что не включено?\n\nВыбрано:\n${formatAuthorListPreview(selected)}`,
    {
      reply_markup: {
        inline_keyboard: buildAuthorExcludedKeyboard(selected),
      },
    }
  );
}


function pushWizardState(ctx, prevState) {
  if (!ctx.session) ctx.session = {};
  if (!ctx.session.wizardStack) ctx.session.wizardStack = [];
  if (
    prevState &&
    (String(prevState).startsWith("svc_create_") ||
      String(prevState).startsWith("svc_hotel_") ||
      String(prevState).startsWith("svc_author_") ||
      String(prevState).startsWith("author_stay_") ||
      String(prevState).startsWith("author_day_") ||
      String(prevState).startsWith("author_included_") ||
      String(prevState).startsWith("author_excluded_"))
  ) {
    ctx.session.wizardStack.push(prevState);
  }
}

const TG_CALENDAR_MONTHS_RU = [
  "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
  "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь",
];

function pad2(n) {
  return String(n).padStart(2, "0");
}

function toYmdLocal(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseYmdLocal(value) {
  const m = String(value || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(y, mo - 1, d, 0, 0, 0, 0);
  if (Number.isNaN(dt.getTime())) return null;
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return dt;
}

function formatYmdDMY(value) {
  const ymd = normalizeDateInput(value) || normalizeAuthorDateInput(value) || String(value || "").slice(0, 10);
  const m = String(ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(value || "").trim();
  return `${m[3]}.${m[2]}.${m[1]}`;
}

function normalizeTimeHHMM(value) {
  const s = String(value || "").trim();
  const m = s.match(/^(\d{2})(\d{2})$/) || s.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return `${pad2(hh)}:${pad2(mm)}`;
}

function getDraftForCalendar(ctx) {
  if (!ctx.session) ctx.session = {};
  if (!ctx.session.serviceDraft) ctx.session.serviceDraft = {};
  return ctx.session.serviceDraft;
}

function getCurrentCalendarValue(draft, state) {
  switch (state) {
    case "svc_author_start":
    case "svc_create_tour_start":
    case "svc_hotel_checkin":
      return draft.startDate || null;
    case "svc_author_end":
    case "svc_create_tour_end":
    case "svc_hotel_checkout":
      return draft.endDate || null;
    case "svc_create_flight_departure":
      return draft.departureFlightDate || null;
    case "svc_create_flight_return":
      return draft.returnFlightDate || null;
    case "svc_ticket_event_date":
      return draft.eventDate || draft.startDate || null;
    case "author_day_date":
      return draft._programDayDate || null;
    case "svc_create_expiration":
      return draft.expiration || null;
    default:
      return null;
  }
}

function getCalendarConfig(state, draft = {}) {
  switch (state) {
    case "svc_author_start":
      return { title: "📅 Выберите дату начала авторского тура", field: "startDate", next: "svc_author_end", kind: "date", required: true };
    case "svc_author_end":
      return { title: "📅 Выберите дату окончания авторского тура", field: "endDate", next: "svc_author_format", kind: "date", required: true };
    case "author_day_date":
      return { title: "📅 Выберите дату дня программы", field: "_programDayDate", next: "author_day_route", kind: "author_day_date", required: false };
    case "svc_create_tour_start":
      return { title: "📅 Выберите дату начала тура", field: "startDate", next: "svc_create_tour_end", kind: "date", required: true };
    case "svc_create_tour_end":
      return {
        title: "📅 Выберите дату окончания тура",
        field: "endDate",
        next: draft.category === "refused_hotel" ? "svc_hotel_name" : "svc_create_flight_details",
        kind: "date",
        required: true
      };
    case "svc_create_flight_departure":
      return {
        title: "🛫 Выберите дату рейса вылета",
        field: "departureFlightDate",
        next: draft.category === "refused_flight" && draft.flightType === "round_trip"
          ? "svc_create_flight_return"
          : "svc_create_flight_details",
        kind: "date",
        required: false
      };
    case "svc_create_flight_return":
      return { title: "🛬 Выберите дату рейса обратно", field: "returnFlightDate", next: "svc_create_flight_details", kind: "date", required: false };
    case "svc_hotel_checkin":
      return { title: "📅 Выберите дату заезда", field: "startDate", next: "svc_hotel_checkout", kind: "date", required: true };
    case "svc_hotel_checkout":
      return { title: "📅 Выберите дату выезда", field: "endDate", next: "svc_hotel_roomcat", kind: "date", required: true };
    case "svc_ticket_event_date":
      return { title: "🎫 Выберите дату мероприятия / билета", field: "eventDate", next: "svc_create_price", kind: "date", required: true };
    case "svc_create_expiration":
      return { title: "⏳ Выберите дату окончания актуальности", field: "expiration", next: getNextWizardStep(draft.category, state, draft) || "svc_create_photo", kind: "datetime", required: false };
    default:
      return null;
  }
}

function calendarManualText(state) {
  switch (state) {
    case "svc_create_expiration":
      return "✍️ Введите дату и время актуальности вручную.\n\nФормат: YYYY-MM-DD HH:mm или YYYY.MM.DD HH:mm";
    case "svc_author_start":
      return "✍️ Введите дату начала авторского тура вручную.\n\nФормат: 29.05.2026 или 2026-05-29";
    case "svc_author_end":
      return "✍️ Введите дату окончания авторского тура вручную.\n\nФормат: 05.06.2026 или 2026-06-05";
    case "author_day_date":
      return "✍️ Введите дату дня программы вручную.\n\nФормат: 29.05.2026 или 2026-05-29";
    default:
      return "✍️ Введите дату вручную.\n\nФормат: YYYY-MM-DD или YYYY.MM.DD";
  }
}

function buildCalendarKeyboard(state, year, monthIndex, selectedYmd = null) {
  const rows = [];
  const prev = new Date(year, monthIndex - 1, 1);
  const next = new Date(year, monthIndex + 1, 1);

  rows.push([
    { text: "◀️", callback_data: `cal:nav:${state}:${prev.getFullYear()}:${pad2(prev.getMonth() + 1)}` },
    { text: `${TG_CALENDAR_MONTHS_RU[monthIndex]} ${year}`, callback_data: "cal:noop" },
    { text: "▶️", callback_data: `cal:nav:${state}:${next.getFullYear()}:${pad2(next.getMonth() + 1)}` },
  ]);

  rows.push(["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((d) => ({ text: d, callback_data: "cal:noop" })));

  const first = new Date(year, monthIndex, 1);
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const startOffset = (first.getDay() + 6) % 7; // Monday-first
  let day = 1;

  for (let r = 0; r < 6; r += 1) {
    const row = [];
    for (let c = 0; c < 7; c += 1) {
      if ((r === 0 && c < startOffset) || day > daysInMonth) {
        row.push({ text: " ", callback_data: "cal:noop" });
      } else {
        const ymd = `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
        const mark = selectedYmd && normalizeDateInput(selectedYmd) === ymd ? "✅ " : "";
        row.push({ text: `${mark}${day}`, callback_data: `cal:date:${state}:${ymd}` });
        day += 1;
      }
    }
    rows.push(row);
    if (day > daysInMonth) break;
  }

  rows.push([{ text: "✍️ Ввести вручную", callback_data: `cal:manual:${state}` }]);

  const cfg = getCalendarConfig(state);
  if (cfg && !cfg.required) {
    rows.push([{ text: "❌ Нет / не указано", callback_data: `cal:none:${state}` }]);
  }

  rows.push([{ text: "⬅️ Назад", callback_data: "svc_wiz:back" }, { text: "❌ Отмена", callback_data: "svc_wiz:cancel" }]);

  return { inline_keyboard: rows };
}

async function replyWizardCalendar(ctx, state, opts = {}) {
  const draft = getDraftForCalendar(ctx);
  const cfg = getCalendarConfig(state, draft);
  if (!cfg) return false;

  const current = getCurrentCalendarValue(draft, state);
  const base = current ? (normalizeDateInput(current) || normalizeAuthorDateInput(current) || String(current).slice(0, 10)) : null;
  const baseDate = parseYmdLocal(opts.ymd || base) || new Date();
  const year = Number(opts.year || baseDate.getFullYear());
  const month = Number(opts.month || baseDate.getMonth() + 1);
  const monthIndex = Math.max(0, Math.min(11, month - 1));
  const currentText = current
    ? `\n\nТекущее: ${state === "svc_create_expiration" ? String(current).replace("T", " ").slice(0, 16) : formatYmdDMY(current)}`
    : "\n\nТекущее: не указано";

  await ctx.reply(`${cfg.title}${currentText}`, {
    reply_markup: buildCalendarKeyboard(state, year, monthIndex, current),
  });
  return true;
}

async function replyExpirationTimePicker(ctx, state, ymd) {
  const pretty = formatYmdDMY(ymd);
  await ctx.reply(`🕒 Выберите время актуальности для даты ${pretty}`, {
    reply_markup: {
      inline_keyboard: [
        [
          { text: "09:00", callback_data: `cal:time:${state}:${ymd}:0900` },
          { text: "12:00", callback_data: `cal:time:${state}:${ymd}:1200` },
        ],
        [
          { text: "18:00", callback_data: `cal:time:${state}:${ymd}:1800` },
          { text: "23:59", callback_data: `cal:time:${state}:${ymd}:2359` },
        ],
        [{ text: "✍️ Ввести вручную", callback_data: `cal:manual:${state}` }],
        [{ text: "⬅️ Назад к календарю", callback_data: `cal:nav:${state}:${ymd.slice(0, 4)}:${ymd.slice(5, 7)}` }],
      ],
    },
  });
}

function setDraftDateByState(draft, state, ymdOrDateTime) {
  const cfg = getCalendarConfig(state, draft);
  if (!cfg) return false;

  if (state === "author_day_date") {
    draft._programDayDate = formatAuthorDateDMY(ymdOrDateTime);
    return true;
  }

  if (state === "svc_ticket_event_date") {
    draft.eventDate = ymdOrDateTime;
    draft.startDate = ymdOrDateTime;
    return true;
  }

  draft[cfg.field] = ymdOrDateTime;
  return true;
}

async function advanceAfterCalendarDate(ctx, state) {
  const draft = getDraftForCalendar(ctx);
  const cfg = getCalendarConfig(state, draft);
  if (!cfg) return;

  pushWizardState(ctx, state);
  ctx.session.state = cfg.next;

  if (cfg.next === "svc_create_photo") {
    await promptWizardState(ctx, "svc_create_photo");
  } else {
    await promptWizardState(ctx, cfg.next);
  }

  await persistProviderCreateWizard(ctx);
}

function calendarDateValidationError(draft, state, ymdOrDateTime) {
  if (state === "svc_create_expiration") {
    if (ymdOrDateTime && isPastDateTime(ymdOrDateTime)) {
      return "⚠️ Дата актуальности уже в прошлом. Выберите будущую дату.";
    }
    if (ymdOrDateTime && isExpirationAfterTripStart(draft, ymdOrDateTime)) {
      return "⚠️ Срок актуальности не может быть позже даты начала тура / вылета.";
    }
    return null;
  }

  const ymd = normalizeDateInput(ymdOrDateTime) || normalizeAuthorDateInput(ymdOrDateTime);
  if (!ymd) return "⚠️ Некорректная дата.";

  if (isPastYMD(ymd)) {
    return "⚠️ Эта дата уже в прошлом. Выберите будущую дату.";
  }

  if ((state === "svc_author_end" || state === "svc_create_tour_end" || state === "svc_hotel_checkout") && draft.startDate && isBeforeYMD(ymd, draft.startDate)) {
    return "⚠️ Дата окончания раньше даты начала. Выберите корректную дату.";
  }

  if (state === "svc_create_flight_return" && draft.departureFlightDate && isBeforeYMD(ymd, draft.departureFlightDate)) {
    return "⚠️ Дата обратного рейса раньше даты вылета. Выберите корректную дату.";
  }

  return null;
}

async function handleCalendarApply(ctx, state, value) {
  const draft = getDraftForCalendar(ctx);
  const err = calendarDateValidationError(draft, state, value);
  if (err) {
    await safeCb(ctx, err, true);
    return;
  }

  setDraftDateByState(draft, state, value);
  ctx.session.serviceDraft = draft;
  await safeCb(ctx, "Дата выбрана");
  await advanceAfterCalendarDate(ctx, state);
}

function normReq(text) {
  const v = String(text ?? "").replace(/\s+/g, " ").trim();
  return v.length ? v : null;
}

// универсальная проверка “обязательное текстовое поле”
async function requireTextField(ctx, text, label, opts = {}) {
  const { min = 2 } = opts;
  const v = normReq(text);
  if (!v) {
    await ctx.reply(`⚠️ Поле *${label}* обязательно.\nВведите значение ещё раз.`, {
      parse_mode: "Markdown",
      ...wizNavKeyboard(),
    });
    return null;
  }
  if (v.length < min) {
    await ctx.reply(`⚠️ Слишком коротко для *${label}*.\nВведите минимум ${min} символа(ов).`, {
      parse_mode: "Markdown",
      ...wizNavKeyboard(),
    });
    return null;
  }
  return v;
}

// проверка gross >= net
async function validateGrossNotLessThanNet(ctx, netStr, grossStr, backToState) {
  const net = normalizePrice(netStr);
  const gross = normalizePrice(grossStr);

  // если gross пустой/пропуск — валидировать нечего
  if (grossStr == null || String(grossStr).trim() === "") return true;
  if (gross === null) return true; // это уже отдельно обрабатывается у тебя

  if (net !== null && gross < net) {
    await ctx.reply(
      `⚠️ Цена *ЦЕНА ДЛЯ КЛИЕНТА* не может быть меньше *ЦЕНА ПОСТАВЩИКА*.\n` +
        `Цена для коллег: *${net}*\nЦена для туристов: *${gross}*\n\nВведите корректную цену для туристов.`,
      { parse_mode: "Markdown", ...wizNavKeyboard() }
    );
    if (backToState) ctx.session.state = backToState;
    return false;
  }
  return true;
}

function wizardCurrentPreview(ctx, state) {
  const d = ctx.session?.serviceDraft || {};
  const show = (label, value) => {
    if (value === null || value === undefined || value === "") return "";
    if (Array.isArray(value)) return value.length ? `📌 Сейчас сохранено:\n${label}: ${value.join(", ")}` : "";
    return `📌 Сейчас сохранено:\n${label}: ${value}`;
  };

  const bool = (v) => {
    if (v === true) return "Да";
    if (v === false) return "Нет";
    return "";
  };

  const map = {
    svc_author_title: ["Название", d.title],
    svc_author_country: ["Страна", d.country],
    svc_author_from: ["Старт", d.fromCity],
    svc_author_to: ["Финиш/маршрут", d.toCity || d.directionTo],
    svc_author_start: ["Дата начала", d.startDate],
    svc_author_end: ["Дата окончания", d.endDate],
    svc_author_format: ["Формат", d.tourFormat],

    author_stay_city: ["Проживание", (d.stays || []).map(x => `${x.city} — ${x.hotel} — ${x.nights} ноч.`)],
    author_stay_hotel: ["Город", d._stayCity],
    author_stay_nights: ["Город / отель", [d._stayCity, d._stayHotel].filter(Boolean).join(" — ")],

    author_day_date: ["Программа", (d.programDays || []).map(x => `${x.day}. ${x.date} — ${x.route} — ${x.title}`)],
    author_day_route: ["Дата дня", d._programDayDate],
    author_day_title: ["Дата / маршрут", [d._programDayDate, d._programDayRoute].filter(Boolean).join(" — ")],
    author_day_items: ["День программы", [d._programDayDate, d._programDayRoute, d._programDayTitle].filter(Boolean).join(" — ")],

    svc_author_language: ["Языки", d.languages || d.language],
    author_language_custom: ["Языки", d.languages || d.language],
    svc_author_meeting: ["Место встречи", d.meetingPoint],
    svc_author_cancel: ["Условия отмены", d.cancelPolicy || d.cancellationPolicy],

    svc_create_title: ["Название", d.title],
    svc_create_tour_country: ["Страна", d.country],
    svc_create_tour_from: ["Город вылета", d.fromCity],
    svc_create_tour_to: ["Город прибытия", d.toCity],
    svc_create_tour_start: ["Дата начала", d.startDate],
    svc_create_tour_end: ["Дата окончания", d.endDate],
    svc_create_flight_departure: ["Дата рейса вылета", d.departureFlightDate],
    svc_create_flight_return: ["Дата рейса обратно", d.returnFlightDate],
    svc_ticket_event_date: ["Дата мероприятия", d.eventDate || d.ticketDate],
    svc_create_flight_details: ["Детали рейса", d.flightDetails],
    svc_create_tour_hotel: ["Отель", d.hotel],
    svc_create_tour_accommodation: ["Размещение", d.accommodation],
    svc_create_tour_roomcat: ["Категория номера", d.roomCategory],
    svc_create_tour_food: ["Питание", d.food],
    svc_create_tour_transfer: ["Трансфер", bool(d.transferIncluded)],
    svc_create_tour_insurance: ["Страховка", bool(d.insuranceIncluded)],
    svc_create_tour_visa: ["Виза", bool(d.visaIncluded)],
    svc_create_tour_early_checkin: ["Ранний заезд", bool(d.earlyCheckIn)],
    svc_create_tour_fast_track: ["Fast Track", bool(d.arrivalFastTrack)],

    svc_hotel_country: ["Страна", d.country],
    svc_hotel_city: ["Город", d.toCity || d.city],
    svc_hotel_name: ["Отель", d.hotel],
    svc_hotel_checkin: ["Заезд", d.startDate],
    svc_hotel_checkout: ["Выезд", d.endDate],
    svc_hotel_roomcat: ["Категория номера", d.roomCategory],
    svc_hotel_accommodation: ["Размещение", d.accommodation],
    svc_hotel_food: ["Питание", d.food],
    svc_hotel_transfer: ["Трансфер", d.transfer],
    svc_hotel_pax: ["Гости", `${d.adt || 0}/${d.chd || 0}/${d.inf || 0}`],
    svc_hotel_halal: ["Halal", bool(d.halal)],
    svc_hotel_changeable: ["Можно менять", bool(d.changeable)],
    svc_hotel_insurance: ["Страховка", bool(d.insuranceIncluded)],
    svc_hotel_early_checkin: ["Ранний заезд", bool(d.earlyCheckIn)],
    svc_hotel_fast_track: ["Fast Track", bool(d.arrivalFastTrack)],

    svc_create_price: ["Цена для коллег", d.price || d.netPrice],
    svc_create_grossPrice: ["Цена для туристов", d.grossPrice],
    svc_create_expiration: ["Актуально до", d.expiration],
    svc_create_additional_contact: ["Дополнительный контакт", d.additionalContact],
    svc_create_photo: ["Фото", Array.isArray(d.images) ? `${d.images.length} шт.` : ""],
  };

  const row = map[state];
  return row ? show(row[0], row[1]) : "";
}

async function promptWizardState(ctx, state) {
  const importedStep = require("../ai/bookingScreenshot").importedNextStep(ctx.session?.serviceDraft, state, getServiceWizardOrder(ctx.session?.serviceDraft?.category, state, ctx.session?.serviceDraft));
  if (importedStep !== state) { ctx.session.state = importedStep; return promptWizardState(ctx, importedStep); }

  if (state === "svc_create_price" && !ctx.session?.serviceDraft?.id && ["refused_tour", "refused_hotel"].includes(ctx.session?.serviceDraft?.category) && ctx.session.serviceDraft.companion === undefined) return companionFlow.startDraft(ctx);
  await trackProviderFunnelFromBot(ctx, "wizard_step", {
    step: state,
    meta: { state },
  });

  const progressText = wizardProgressText(ctx, state);
  if (progressText) {
    await ctx.reply(progressText, { parse_mode: "HTML" });
  }

  const currentPreview = wizardCurrentPreview(ctx, state);
  if (currentPreview) {
    await ctx.reply(currentPreview);
  }
  switch (state) {
    case "svc_author_title":
      await ctx.reply(
        "🧭 Напишите *название авторского тура*.\nПример: *Авторский тур по Самарканду и горам*.\n\nЕсли не нужно — нажмите «⏭ Пропустить».",
        { parse_mode: "Markdown", ...wizNavKeyboard() }
      );
      return;

    case "svc_author_country":
      await ctx.reply("🌍 Укажите *страну / направление* авторского тура:", { parse_mode: "Markdown", ...wizNavKeyboard() });
      return;

    case "svc_author_from":
      await ctx.reply("📍 Укажите *город старта / место начала* тура:", { parse_mode: "Markdown", ...wizNavKeyboard() });
      return;

    case "svc_author_to":
      await ctx.reply("🏁 Укажите *город финиша / конечную точку*. Если маршрут круговой — можно повторить город старта:", { parse_mode: "Markdown", ...wizNavKeyboard() });
      return;

    case "svc_author_start":
      await replyWizardCalendar(ctx, "svc_author_start");
      return;

    case "svc_author_end":
      await replyWizardCalendar(ctx, "svc_author_end");
      return;

    case "svc_author_format":
      await ctx.reply(
        "👥 Выберите формат авторского тура",
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "👥 Групповой тур", callback_data: "author_fmt:group" }],
              [{ text: "👤 Индивидуальный тур", callback_data: "author_fmt:private" }],
              [{ text: "✨ Под запрос", callback_data: "author_fmt:custom" }],
              [{ text: "⬅️ Назад", callback_data: "svc_wiz:back" }],
              [{ text: "❌ Отмена", callback_data: "svc_wiz:cancel" }],
            ],
          },
        }
      );
      return;

    case "svc_author_stays": {
      const draft = ctx.session.serviceDraft || {};
    
      const stays = Array.isArray(draft.stays)
        ? draft.stays
        : Array.isArray(draft.details?.stays)
          ? draft.details.stays
          : [];
    
      const text = stays.length
        ? stays
            .map((x, i) => {
              const city = x.city || "Город";
              const hotel =
                x.hotel ||
                x.hotelName ||
                x.name ||
                "Отель";
    
              const nights =
                Number(
                  x.nights ??
                  x.nightCount ??
                  x.days ??
                  0
                ) || 0;
    
              return `${i + 1}. 🌍 ${city}\n🏨 ${hotel}${nights ? `\n🌙 ${nights} ноч.` : ""}`;
            })
            .join("\n\n")
        : "Пока ничего не добавлено.\n\nДобавьте проживание по городам.";
    
      await ctx.reply(
        `🏨 *Проживание тура*\n\n${text}`,
        {
          parse_mode: "Markdown",
          reply_markup: {
            inline_keyboard: [
              [
                {
                  text: stays.length
                    ? "➕ Добавить ещё"
                    : "➕ Добавить проживание",
                  callback_data: "author_stay:add",
                },
              ],
              [{ text: "✅ Продолжить", callback_data: "author_stay:done" }],
              [
                { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
                { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
              ],
            ],
          },
        }
      );
    
      return;
    }

    case "svc_author_program_days": {
      const draft = ctx.session.serviceDraft || {};
    
      const programDays = Array.isArray(draft.programDays)
        ? draft.programDays
        : Array.isArray(draft.details?.programDays)
          ? draft.details.programDays
          : [];
    
      const text = programDays.length
        ? programDays
            .map((x, i) => {
              const date = x.date ? `📅 ${x.date}\n` : "";
              const route = x.route ? `🛣 ${x.route}\n` : "";
              const title = x.title ? `📝 ${x.title}\n` : "";
              const items = Array.isArray(x.items)
                ? x.items.map((it) => `• ${it}`).join("\n")
                : String(x.items || "").trim();
    
              return `${i + 1}-kun\n${date}${route}${title}${items}`;
            })
            .join("\n\n")
        : "Пока дни программы не добавлены.\n\nДобавьте каждый день как отдельный блок: дата, маршрут, заголовок и пункты программы.";
    
      await ctx.reply(
        `🗓 *Программа тура по дням*\n\n${text}`,
        {
          parse_mode: "Markdown",
          reply_markup: {
            inline_keyboard: [
              [
                {
                  text: programDays.length ? "➕ Добавить ещё день" : "➕ Добавить день программы",
                  callback_data: "author_day:add",
                },
              ],
              [{ text: "✅ Продолжить", callback_data: "author_day:done" }],
              [
                { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
                { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
              ],
            ],
          },
        }
      );
    
      return;
    }

    case "author_stay_city":
      await ctx.reply(
        "🌍 Укажите город проживания\n\nНапример:\nUzungol",
        authorDayNavKeyboard({ skip: false })
      );
      return;

    case "author_stay_hotel":
      await ctx.reply(
        "🏨 Укажите отель\n\nНапример:\nKar Hotel",
        authorDayNavKeyboard({ skip: false })
      );
      return;

    case "author_stay_nights":
      await ctx.reply(
        "🌙 Количество ночей\n\nНапример:\n2",
        authorDayNavKeyboard({ skip: false })
      );
      return;
    
    case "author_day_date":
      await replyWizardCalendar(ctx, "author_day_date");
      return;

    case "author_day_route":
      await ctx.reply(
        "🛫 Укажите *маршрут / локацию дня*\n\nНапример:\nУзунгёль → Трабзон\n\nЕсли маршрута нет — нажмите «⏭ Пропустить».",
        { parse_mode: "Markdown", ...authorDayNavKeyboard({ skip: true }) }
      );
      return;

    case "author_day_title":
      await ctx.reply(
        "📝 Укажите *заголовок дня*\n\nНапример:\nЭкскурсия по окрестностям Узунгёля\n\nЕсли заголовок не нужен — нажмите «⏭ Пропустить».",
        { parse_mode: "Markdown", ...authorDayNavKeyboard({ skip: true }) }
      );
      return;

    case "author_day_items":
      await ctx.reply(
        "📌 Укажите *пункты программы*\n\nМожно через точку с запятой или каждый пункт с новой строки.\n\nПример:\nВстреча в аэропорту; Трансфер; Размещение в отеле",
        { parse_mode: "Markdown", ...authorDayNavKeyboard({ skip: false }) }
      );
      return;

    case "svc_author_included":
      await replyAuthorIncludedBuilder(ctx);
      return;

    case "svc_author_not_included":
      await replyAuthorExcludedBuilder(ctx);
      return;

    case "author_included_custom":
      await ctx.reply(
        "➕ Введите свой пункт, который включён в стоимость.\n\nНапример:\nСтраховка",
        { ...wizNavKeyboard() }
      );
      return;

    case "author_excluded_custom":
      await ctx.reply(
        "➕ Введите свой пункт, который не включён в стоимость.\n\nНапример:\nЛичные расходы",
        { ...wizNavKeyboard() }
      );
      return;

    case "svc_author_pax": {
      const currentMin = ctx.session.serviceDraft?.minPax || "";
      const currentMax = ctx.session.serviceDraft?.maxPax || "";
      const current =
        currentMin || currentMax
          ? `\n\nТекущее: ${currentMin || "?"}/${currentMax || "?"}`
          : "";
      await ctx.reply(`👥 Укажите *минимум/максимум человек* в формате \`2/10\`.${current}`, { parse_mode: "Markdown", ...wizNavKeyboard() });
      return;
    }

    case "svc_author_language": {
        const selected = Array.isArray(ctx.session.serviceDraft?.languages)
          ? ctx.session.serviceDraft.languages
          : [];
      
        const has = (name) => selected.includes(name);
      
        await ctx.reply(
          "🗣 Укажите язык гида\n\nМожно выбрать несколько языков, затем нажмите ✅ Продолжить.",
          {
            reply_markup: {
              inline_keyboard: [
                [
                  {
                    text: `${has("Узбекский") ? "✅" : "☐"} 🇺🇿 УЗБ`,
                    callback_data: "author_lang:uz",
                  },
                  {
                    text: `${has("Русский") ? "✅" : "☐"} 🇷🇺 РУС`,
                    callback_data: "author_lang:ru",
                  },
                ],
                [
                  {
                    text: `${has("Английский") ? "✅" : "☐"} 🇬🇧 АНГ`,
                    callback_data: "author_lang:en",
                  },
                ],
                [
                  { text: "➕ Свой вариант", callback_data: "author_lang:custom" },
                ],
                [
                  { text: "✅ Продолжить", callback_data: "author_lang:done" },
                ],
                [
                  { text: "⏭ Пропустить", callback_data: "svc_wiz:skip" },
                ],
                [
                  { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
                  { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
                ],
              ],
            },
          }
        );
      return;
      }
  
      case "author_language_custom":
    await ctx.reply(
      "🗣 Введите язык гида\n\nНапример:\nТурецкий",
      { ...wizNavKeyboard() }
    );
    return;
    
    case "svc_author_meeting":
      await ctx.reply("📌 Укажите *место встречи*. Если по договорённости — так и напишите.", { parse_mode: "Markdown", ...wizNavKeyboard() });
      return;

    case "svc_author_cancel":
      await ctx.reply("📄 Укажите *условия отмены / важные условия*. Если не нужно — нажмите «⏭ Пропустить».", { parse_mode: "Markdown", ...wizNavKeyboard() });
      return;

    case "svc_create_title": {
      const category = String(ctx.session?.serviceDraft?.category || "");
    
      const label =
        category === "refused_flight"
          ? "отказного авиабилета"
          : category === "refused_hotel"
            ? "отказного отеля"
            : "отказного тура";
    
      await ctx.reply(
        `✍️ Напишите *название ${label}*.\n\nЕсли не нужно — нажмите «⏭ Пропустить».`,
        { parse_mode: "Markdown", ...wizNavKeyboard() }
      );
      return;
    }

    case "svc_create_tour_country":
      await ctx.reply("🌍 Выберите *страну направления* или нажмите «✍️ Свой вариант».", {
        parse_mode: "Markdown",
        ...countryChoiceKeyboard("create"),
      });
      return;

    case "svc_create_tour_from":
      await ctx.reply("🛫 Выберите *город вылета* или нажмите «✍️ Свой вариант».", {
        parse_mode: "Markdown",
        ...departureCityChoiceKeyboard("create", ctx.session?.serviceDraft?.category === "refused_flight" ? "flight" : "tour"),
      });
      return;

    case "svc_create_tour_to":
      await ctx.reply("🛬 Укажите *город прибытия* (например: Бангкок):", {
        parse_mode: "Markdown",
        ...wizNavKeyboard(),
      });
      return;

    case "svc_create_tour_start":
      await replyWizardCalendar(ctx, "svc_create_tour_start");
      return;

    case "svc_create_tour_end":
      await replyWizardCalendar(ctx, "svc_create_tour_end");
      return;

    case "svc_create_flight_type":
      await ctx.reply(
        "✈️ Выберите *тип перелёта*:",
        {
          parse_mode: "Markdown",
          reply_markup: {
            inline_keyboard: [
              [{ text: "➡️ В одну сторону", callback_data: "svc_flight_type:one_way" }],
              [{ text: "🔁 Туда-обратно", callback_data: "svc_flight_type:round_trip" }],
              [
                { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
                { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
              ],
            ],
          },
        }
      );
      return;

    case "svc_create_flight_departure":
      await replyWizardCalendar(ctx, "svc_create_flight_departure");
      return;

    case "svc_create_flight_return":
      await replyWizardCalendar(ctx, "svc_create_flight_return");
      return;

    case "svc_ticket_event_date":
      await replyWizardCalendar(ctx, "svc_ticket_event_date");
      return;

    case "svc_create_flight_airline":
      // Legacy state: airline is no longer a separate product step.
      await ctx.reply(
        "✈️ Укажите *детали рейса* (номер/дата/время/авиакомпания)\nЕсли не нужно — нажмите «⏭ Пропустить».",
        { parse_mode: "Markdown", ...wizNavKeyboard() }
      );
      return;

    case "svc_create_flight_details":
      await ctx.reply(
        "✈️ Укажите *детали рейса* (номер/время/авиакомпания)\nЕсли не нужно — нажмите «⏭ Пропустить».",
        { parse_mode: "Markdown", ...wizNavKeyboard() }
      );
      return;

    case "svc_create_tour_hotel":
      await ctx.reply("🏨 Укажите *название отеля*:", {
        parse_mode: "Markdown",
        ...wizNavKeyboard(),
      });
      return;

    case "svc_create_tour_accommodation":
      await ctx.reply(
        "🛏 Выберите *размещение* или нажмите «✍️ Свой вариант».\n\nSGL — одноместное, DBL — двухместное, TRPL — трёхместное, QDPL — четырёхместное.",
        { parse_mode: "Markdown", ...accommodationChoiceKeyboard("create", "tour") }
      );
      return;
        case "svc_create_tour_roomcat":
      await ctx.reply(
        "⭐️ Выберите *категорию номера* или нажмите «✍️ Свой вариант».\nЕсли не нужно — нажмите «⏭ Пропустить».",
        { parse_mode: "Markdown", ...roomCategoryChoiceKeyboard("create", "tour") }
      );
      return;

    case "svc_create_tour_food":
      await ctx.reply(
        "🍽 Выберите *питание* или нажмите «✍️ Свой вариант».\nЕсли не нужно — нажмите «⏭ Пропустить».",
        { parse_mode: "Markdown", ...mealChoiceKeyboard("create", "tour") }
      );
      return;

    case "svc_create_tour_transfer":
      await ctx.reply("🚐 *Трансфер включён?*", {
        parse_mode: "Markdown",
        ...yesNoWizardKeyboard(),
      });
      return;

    case "svc_create_tour_insurance":
      await ctx.reply("🛡 *Страховка включена?*", {
        parse_mode: "Markdown",
        ...yesNoWizardKeyboard(),
      });
      return;

    case "svc_create_tour_visa":
      await ctx.reply("🛂 *Виза включена?*", {
        parse_mode: "Markdown",
        ...yesNoWizardKeyboard(),
      });
      return;

    case "svc_create_tour_early_checkin":
      await ctx.reply("🏨 *Раннее заселение доступно?*", {
        parse_mode: "Markdown",
        ...yesNoWizardKeyboard(),
      });
      return;

    case "svc_create_tour_fast_track":
      await ctx.reply("🛬 *Arrival Fast Track включён?*", {
        parse_mode: "Markdown",
        ...yesNoWizardKeyboard(),
      });
      return;

    // ===== REFUSED HOTEL =====
    case "svc_hotel_country":
      await ctx.reply("🌍 Выберите *страну* или нажмите «✍️ Свой вариант».", {
        parse_mode: "Markdown",
        ...countryChoiceKeyboard("create"),
      });
      return;

    case "svc_hotel_city":
      await ctx.reply("🏙 Укажите *город* (например: Стамбул):", {
        parse_mode: "Markdown",
        ...wizNavKeyboard(),
      });
      return;

    case "svc_hotel_name":
      await ctx.reply("🏨 Укажите *название отеля*:", {
        parse_mode: "Markdown",
        ...wizNavKeyboard(),
      });
      return;

    case "svc_hotel_checkin":
      await replyWizardCalendar(ctx, "svc_hotel_checkin");
      return;

    case "svc_hotel_checkout":
      await replyWizardCalendar(ctx, "svc_hotel_checkout");
      return;

    case "svc_hotel_roomcat":
      await ctx.reply(
        "⭐️ Выберите *категорию номера* или нажмите «✍️ Свой вариант».",
        { parse_mode: "Markdown", ...roomCategoryChoiceKeyboard("create", "hotel") }
      );
      return;

    case "svc_hotel_accommodation":
      await ctx.reply(
        "🛏 Выберите *размещение* или нажмите «✍️ Свой вариант».\n\nSGL — одноместное, DBL — двухместное, TRPL — трёхместное, QDPL — четырёхместное.",
        { parse_mode: "Markdown", ...accommodationChoiceKeyboard("create", "hotel") }
      );
      return;

    case "svc_hotel_food":
      await ctx.reply(
        "🍽 Выберите *питание* или нажмите «✍️ Свой вариант».",
        { parse_mode: "Markdown", ...mealChoiceKeyboard("create", "hotel") }
      );
      return;

    case "svc_hotel_halal":
      await ctx.reply("🥗 *Halal питание?*", {
        parse_mode: "Markdown",
        ...yesNoWizardKeyboard(),
      });
      return;

    case "svc_hotel_transfer":
      await ctx.reply(
        "🚗 Выберите *трансфер* или нажмите «✍️ Свой вариант».",
        { parse_mode: "Markdown", ...hotelTransferChoiceKeyboard("create") }
      );
      return;

    case "svc_hotel_changeable":
      await ctx.reply("🔁 *Можно вносить изменения?*", {
        parse_mode: "Markdown",
        ...yesNoWizardKeyboard(),
      });
      return;

    case "svc_hotel_pax":
      await ctx.reply(
        "👥 Укажите количество человек в формате *ADT/CHD/INF*\nПример: *2/1/0*",
        { parse_mode: "Markdown", ...wizNavKeyboard() }
      );
      return;

        case "svc_hotel_insurance":
      await ctx.reply("🛡 *Страховка включена?*", {
        parse_mode: "Markdown",
        ...yesNoWizardKeyboard(),
      });
      return;

    case "svc_hotel_early_checkin":
      await ctx.reply("🏨 *Раннее заселение доступно?*", {
        parse_mode: "Markdown",
        ...yesNoWizardKeyboard(),
      });
      return;

    case "svc_hotel_fast_track":
      await ctx.reply("🛬 *Arrival Fast Track включён?*", {
        parse_mode: "Markdown",
        ...yesNoWizardKeyboard(),
      });
      return;
      
    case "svc_create_price": {
      const cat = ctx.session?.serviceDraft?.category;
            const label =
        ctx.session?.serviceDraft?.companion?.enabled ? "за одного попутчика" : cat === "refused_hotel"
          ? "за отель"
          : cat === "refused_flight"
            ? "за авиабилет"
            : cat === "refused_ticket" || cat === "refused_event_ticket"
              ? "за билет"
              : "за тур";
      await ctx.reply(
        `💰 Укажите *цену для коллег* (${label})\nПример: *1130* или *1130 USD*`,
        { parse_mode: "Markdown", ...wizNavKeyboard() }
      );
      return;
    }

    case "svc_create_grossPrice": {
      const cat = ctx.session?.serviceDraft?.category;
            const label =
        ctx.session?.serviceDraft?.companion?.enabled ? "за одного попутчика" : cat === "refused_hotel"
          ? "за отель"
          : cat === "refused_flight"
            ? "за авиабилет"
            : cat === "refused_ticket" || cat === "refused_event_ticket"
              ? "за билет"
              : "за тур";
      await ctx.reply(
        `💳 Укажите *цену для туристов* (${label})\nПример: *1250* или *1250 USD*\n` +
          `Или нажмите «⏭ Пропустить» — посчитаю автоматически (+${
            DEFAULT_GROSS_MARKUP_PERCENT || 10
          }%).`,
        { parse_mode: "Markdown", ...wizNavKeyboard() }
      );
      return;
    }

    case "svc_create_urgency":
      // Legacy fallback: старые сессии могли остановиться на этом шаге.
      // Ручной выбор срочности больше не используется — переходим к сроку актуальности.
      if (ctx.session?.serviceDraft) ctx.session.serviceDraft.urgency = null;
      ctx.session.state = "svc_create_expiration";
      await promptWizardState(ctx, "svc_create_expiration");
      return;

    case "svc_create_expiration":
      await replyWizardCalendar(ctx, "svc_create_expiration");
      return;

    case "svc_create_additional_contact":
      await ctx.reply("📝 Дополнительный контакт\nУкажите имя, телефон или Telegram для связи по этой услуге. До 500 символов.", wizNavKeyboard());
      return;

    case "svc_create_photo": {
      const photos = Array.isArray(ctx.session.serviceDraft?.images)
        ? ctx.session.serviceDraft.images
        : [];
      const currentText = photos.length
        ? `\n\nСейчас загружено: ${photos.length} фото`
        : "\n\nСейчас фото нет";
      await ctx.reply(
        `🖼 Отправьте фото услуги${currentText}\n\n• Можно отправить несколько фото\n• Нажмите «✅ Готово», когда закончите`,
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "🧹 Очистить фото", callback_data: "svc_photo:clear" }],
              [{ text: "✅ Завершить фото", callback_data: "svc_photo:done" }],
              [{ text: "⏭ Пропустить", callback_data: "svc_wiz:skip" }],
              [
                { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
                { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
              ],
            ],
          },
        }
      );
      return;
    }

    default:
      await ctx.reply("Продолжаем создание услуги 👇", wizNavKeyboard());
      return;
  }
}

async function finishCreateServiceFromWizard(ctx) {
  try {
    const draft = ctx.session?.serviceDraft;
    const category = draft?.category;

    if (!draft || !["refused_tour", "author_tour", "refused_hotel", "refused_flight", "refused_ticket", "refused_event_ticket"].includes(category)) {
      await ctx.reply(
        "⚠️ Не вижу данных мастера.\nПожалуйста, начните заново через «🧳 Мои услуги»."
      );
      resetServiceWizard(ctx);
      return;
    }

    const priceNum = normalizePrice(draft.price);
    if (priceNum === null) {
      await ctx.reply(
        "😕 Не понял цену.\nВведите число, например: *1130* или *1130 USD*.",
        { parse_mode: "Markdown" }
      );
      ctx.session.state = "svc_create_price";
      return;
    }

    const grossNum = normalizePrice(draft.grossPrice);
    if (grossNum === null && String(draft.grossPrice || "").trim()) {
      await ctx.reply(
        "😕 Не понял цену для туристов.\nВведите число (например *1250*) или нажмите «⏭ Пропустить».",
        { parse_mode: "Markdown" }
      );
      ctx.session.state = "svc_create_grossPrice";
      return;
    }

    draft.grossPriceNum = grossNum;
    let grossNumFinal = normalizePrice(draft.grossPrice);
    if (grossNumFinal === null) grossNumFinal = calcGrossFromNet(priceNum);
    draft.grossPriceNum = grossNumFinal;
    
    // ✅ ВАЛИДАЦИЯ: БРУТТО НЕ МОЖЕТ БЫТЬ МЕНЬШЕ НЕТТО
    // grossNumFinal уже финальный (введённый или рассчитанный)
    if (grossNumFinal !== null && grossNumFinal < priceNum) {
      await ctx.reply(
        `⚠️ Цена *ЦЕНА ДЛЯ КЛИЕНТА* не может быть меньше *ЦЕНА ПОСТАВЩИКА*.\n` +
          `Сейчас: поставщик=${priceNum}, клиент=${grossNumFinal}.\n\n` +
          `Введите цену для туристов заново (например: *1250* или *1250 USD*) ` +
          `или нажмите «⏭ Пропустить».`,
        { parse_mode: "Markdown" }
      );
      ctx.session.state = "svc_create_grossPrice";
      return;
    }
    
    // ✅ мягкая нормализация строк перед сборкой details
    const clean = (v) => String(v || "").trim();
    
    draft.hotel = clean(draft.hotel);
    draft.accommodation = clean(draft.accommodation);
    draft.roomCategory = clean(draft.roomCategory);
    draft.food = clean(draft.food);
    draft.country = clean(draft.country);
    draft.fromCity = clean(draft.fromCity);
    draft.toCity = clean(draft.toCity);
    
    let details;
    let title;

    if (category === "author_tour") {
      details = buildDetailsForAuthorTour(draft, priceNum);
      title = autoTitleAuthorTour(draft);

    } else if (category === "refused_tour") {
      details = buildDetailsForRefusedTour(draft, priceNum);
      title =
        draft.title && draft.title.trim()
          ? draft.title.trim()
          : autoTitleRefusedTour(draft);
    
    } else if (category === "refused_flight") {
      details = buildDetailsForRefusedFlight(draft, priceNum);
      title =
        draft.title && draft.title.trim()
          ? draft.title.trim()
          : autoTitleRefusedFlight(draft);

    } else if (category === "refused_ticket" || category === "refused_event_ticket") {
      details = buildDetailsForRefusedTicket(draft, priceNum);
      title =
        draft.title && draft.title.trim()
          ? draft.title.trim()
          : autoTitleRefusedTicket(draft);

    } else {
      details = buildDetailsForRefusedHotel(draft, priceNum);
      title =
        draft.title && draft.title.trim()
          ? draft.title.trim()
          : autoTitleRefusedHotel(draft);
    }

    if (category.startsWith("refused_") && typeof draft.additionalContact === "string") {
      details.additionalContact = draft.additionalContact;
    }

    if(draft.bookingCompact){
      Object.assign(details,require("../ai/bookingQuality").priceDetails(draft));
      for(const key of ["transferIncluded","insuranceIncluded","visaIncluded","earlyCheckIn","arrivalFastTrack","halal","changeable"]){
        if(draft[key]===undefined||draft[key]===null){details[key]=null;if(key==='transferIncluded')details.transfer=null;if(key==='visaIncluded')details.visa=null;}
      }
    }
    if (details && typeof details === "object") {
      const computedUrgency = getServiceUrgency(draft.expiration || details.expiration || details.expiration_at);
      details.urgency = computedUrgency.code;
      details.urgencyLabel = computedUrgency.label;
      details.urgencyBadge = computedUrgency.badge;
      details.urgencyPriority = computedUrgency.priority;
    }

    const payload = {
      category,
      title,
      price: priceNum,
      details,
      images: draft.images || [],
    };

    const chatId = getActorId(ctx);
    if (!chatId) return;

    const isEditMode = Number.isFinite(Number(draft.id)) && Number(draft.id) > 0;
    if (!isEditMode && !await bookingDuplicateGuard.check(ctx,draft)) return;

    const { data } = isEditMode
      ? await axios.patch(
          `/api/telegram/provider/${chatId}/services/${Number(draft.id)}`,
          payload
        )
      : await axios.post(
          `/api/telegram/provider/${chatId}/services`,
          payload
        );

    if (!data || !data.success) {
      console.log("[tg-bot] createServiceFromWizard resp:", data);
      await ctx.reply(
        "⚠️ Не удалось сохранить услугу.\nПопробуйте позже или добавьте через кабинет."
      );
      resetServiceWizard(ctx);
      return;
    }

    const createdServiceId = data?.service?.id || (Number.isFinite(Number(draft.id)) ? Number(draft.id) : null);

    await trackProviderFunnelFromBot(ctx, "wizard_saved_draft", {
      serviceId: createdServiceId,
      category,
      status: "draft",
      meta: { is_edit_mode: isEditMode },
    });

    let bookingProofReady=false;
    if (createdServiceId && draft.bookingSourceFiles?.length) {
      try { await bookingProofSources.prepare(ctx,createdServiceId,draft.bookingSourceFiles); bookingProofReady=true; }
      catch { await ctx.reply("Услуга сохранена. Исходные скриншоты не удалось подготовить — подтверждения можно загрузить отдельно."); }
    }
    if(!draft.bookingCompact)await finishProviderServiceDraft(ctx, "submitted");

    if(draft.bookingCompact){
      ctx.session.lastBookingSavedId=createdServiceId;
      ctx.session.awaitingProofForServiceId=createdServiceId;
      resetServiceWizard(ctx);
      return;
    }

    if (proofRequiredCategories.includes(String(category || "").toLowerCase())) {
      ctx.session.awaitingProofForServiceId = createdServiceId;
      ctx.session.awaitingProofForCategory = String(category || "").toLowerCase();

      await replyProofUploadPrompt(ctx, {
        serviceId: createdServiceId,
        category,
        isEditMode,
      });

      await ctx.reply("📋 Черновик сохранён. Для публикации осталось: 1) прикрепить подтверждение, 2) отправить на модерацию.");
      if (bookingProofReady) { try { await bookingProofSources.prompt(ctx,createdServiceId); } catch {} }

      resetServiceWizard(ctx);

      return;
    }

    await trackProviderFunnelFromBot(ctx, "submitted_to_moderation", {
      serviceId: createdServiceId,
      category,
      status: "pending",
      meta: { proof_required: false, is_edit_mode: isEditMode },
    });

    await ctx.reply(
      isEditMode
        ? `✅ Готово!\n\nИзменения услуги #${createdServiceId} сохранены и отправлены на модерацию.`
        : `✅ Готово!\n\nУслуга #${createdServiceId} создана и отправлена на модерацию.\nПосле одобрения она появится в поиске.`
    );

    resetServiceWizard(ctx);

    await ctx.reply("Что делаем дальше? 👇", {
      reply_markup: {
        inline_keyboard: [
          [{ text: "📋 Мои услуги", callback_data: "prov_services:list" }],
          [{ text: "➕ Создать услугу", callback_data: "prov_services:create" }],
          [{ text: "⬅️ Назад", callback_data: "prov_services:back" }],
        ],
      },
    });

    await replyProviderSupportPrompt(ctx, createdServiceId);
  } catch (e) {
    const apiError = e?.response?.data?.error || null;
    console.error(
      "[tg-bot] finishCreateServiceFromWizard error:",
      e?.response?.data || e
    );

    if (apiError === "BAD_EXPIRATION_AFTER_START") {
      await ctx.reply(
        "⚠️ Срок актуальности не может быть позже даты начала тура / вылета.\n" +
          "Вернитесь к шагу актуальности и укажите дату до начала услуги."
      );
      ctx.session.state = "svc_create_expiration";
      return;
    }

    if (apiError === "BAD_EXPIRATION") {
      await ctx.reply(
        "⚠️ Неверный формат срока актуальности. Используйте YYYY-MM-DD HH:mm или YYYY.MM.DD HH:mm."
      );
      ctx.session.state = "svc_create_expiration";
      return;
    }

    if (apiError === "PROVIDER_TELEGRAM_ID_AMBIGUOUS") {
      await ctx.reply(
        "⚠️ Этот Telegram привязан к двум профилям поставщика. Черновик сохранён в боте. " +
          "Обратитесь в поддержку, чтобы оставить одну привязку, затем повторите сохранение."
      );
      return;
    }

    await ctx.reply("⚠️ Ошибка при сохранении услуги. Попробуйте позже.");
    resetServiceWizard(ctx);
  }
}

/* ===================== PHONE LINKING ===================== */

async function handlePhoneRegistration(ctx, requestedRole, phone) {
  try {
    if (ctx.chat?.type && ctx.chat.type !== "private") {
      await ctx.reply(
        "📌 Привязка номера доступна только в личных сообщениях.\nОткройте бота и нажмите /start."
      );
      return;
    }

    const chatId = ctx.chat.id;
    const username = ctx.from.username || null;
    const firstName = ctx.from.first_name || null;

    const payload = { role: requestedRole, phone, chatId, username, firstName };
    console.log("[bot] handlePhoneRegistration payload:", payload);

    const { data } = await axios.post(`/api/telegram/link`, payload);
    console.log("[bot] /api/telegram/link response:", data);

    if (!data || !data.success) {
      await ctx.reply("⚠️ Не удалось привязать номер. Попробуйте позже.");
      return;
    }

    const finalRole =
      data.role === "provider" || data.role === "provider_lead"
        ? "provider"
        : "client";

    if (!ctx.session) ctx.session = {};

    // ✅ pending/lead = НЕ даём меню и НЕ считаем привязку "одобренной"
    const isPending =
      data.role === "provider_lead" ||
      data.created === "provider_lead" ||
      data.pending === true;

    if (isPending) {
      ctx.session.role = null;
      ctx.session.linked = false;
      ctx.session.pending = true;
      ctx.session.pendingRole = finalRole;

      await ctx.reply(
        (data.updated ? "🕒 Заявка обновлена и ожидает модерации.\n\n" : "🕒 Заявка принята и отправлена на модерацию.\n\n") +
          "⏳ Пожалуйста, дождитесь одобрения администратора.\n" +
          "После одобрения меню станет доступно.\n\n" +
          `🌐 Сайт: ${SITE_URL}`,
        { parse_mode: "Markdown" }
      );

      // ❗️ВАЖНО: тут выходим, меню ниже НЕ показываем
      return;
    }

    // ✅ Одобрено (аккаунт найден/создан не через lead)
    ctx.session.role = finalRole;
    ctx.session.linked = true;
    ctx.session.pending = false;
    ctx.session.pendingRole = null;


    if (finalRole === "client") {
      await showClientHome(ctx);
      return;
    }
    
    if (data.existed && data.role === "provider") {
      await ctx.reply(
        "✅ Готово!\n\nВаш Telegram привязан к аккаунту *поставщика*.",
        { parse_mode: "Markdown" }
      );
    
      if (data.requestedRole === "client") {
        await ctx.reply(
          "ℹ️ По этому номеру уже есть аккаунт поставщика.\nЕсли хотите быть клиентом — зарегистрируйтесь на сайте отдельно."
        );
      }
    } else if (data.created === "provider_lead") {
      await ctx.reply(
        "📝 Заявка принята!\n\nМы зарегистрировали вас как *нового поставщика*.\nПосле модерации менеджер свяжется с вами.\n\n" +
          `🌐 Сайт: ${SITE_URL}`,
        { parse_mode: "Markdown" }
      );
    } else {
      await ctx.reply("✅ Привязка выполнена.");
    }
    
    await ctx.reply("📌 Готово! Меню доступно ниже 👇", getMainMenuKeyboard(finalRole));
  } catch (e) {
    console.error("[tg-bot] handlePhoneRegistration error:", e?.response?.data || e);
    await ctx.reply("⚠️ Ошибка привязки номера. Попробуйте позже.");
  }
}

bot.hears(/^\/testpay(?:@\w+)?$/i, async (ctx) => {
  try {
    if (!PAYMENTS_PROVIDER_TOKEN) {
      await ctx.reply("❌ TELEGRAM_PAYMENTS_PROVIDER_TOKEN отсутствует");
      return;
    }

    await ctx.telegram.sendInvoice(ctx.chat.id, {
      title: "Тест Payme",
      description: "Проверка Telegram Payments",
      payload: `contact_topup:${ctx.from.id}:10000:${Date.now()}`,
      provider_token: PAYMENTS_PROVIDER_TOKEN,
      currency: PAYMENTS_CURRENCY,
      prices: [
        {
          label: "Тестовый платеж",
          amount: 10000 * currencyMinorFactor(PAYMENTS_CURRENCY),
        },
      ],
      start_parameter: "test_payment",
    });
  } catch (e) {
    console.error("[tg-bot] /testpay error:", e?.message || e);
    await ctx.reply("❌ Ошибка Telegram Payme testpay");
  }
});

/* ===================== /menu / главное меню ===================== */

async function openMainMenu(ctx) {
  logUpdate(ctx, "/menu");

  const role =
    (await ensureProviderRole(ctx)) ||
    (await ensureClientRole(ctx)) ||
    ctx.session?.role ||
    null;

  if (!role || !ctx.session?.linked) {
    await ctx.reply(
      "🔐 Сначала привяжите аккаунт по номеру телефона. После этого кнопки меню будут закреплены снизу."
    );
    await askRole(ctx);
    return;
  }

  await showMainMenu(ctx, role);
}

bot.command("menu", openMainMenu);
bot.action("browse:main_menu", async (ctx) => {
  if (ctx.chat?.type !== "private" || ctx.chat.id !== ctx.from?.id) {
    await ctx.answerCbQuery("Откройте личный чат с ботом.");
    return;
  }
  await ctx.answerCbQuery();
  await openMainMenu(ctx);
});

bot.hears(MAIN_MENU_TEXT_RE, async (ctx) => {
  logUpdate(ctx, "hears main menu");

  const role =
    (await ensureProviderRole(ctx)) ||
    (await ensureClientRole(ctx)) ||
    ctx.session?.role ||
    null;

  if (!role || !ctx.session?.linked) {
    await ctx.reply(
      "🔐 Сначала привяжите аккаунт по номеру телефона. После этого меню будет доступно без /start."
    );
    await askRole(ctx);
    return;
  }

  forceCloseEditWizard(ctx);
  resetServiceWizard(ctx);

  await showMainMenu(ctx, role);
});

async function getLearningRole(ctx) {
  return (
    (await ensureProviderRole(ctx)) ||
    (await ensureClientRole(ctx)) ||
    ctx.session?.role ||
    null
  );
}

function learningTopicsText(role) {
  if (role === "provider") {
    return (
      "🎓 <b>Инструкция для поставщика</b>\n\n" +
      "Выберите тему. В каждом уроке есть порядок действий, результат, частые ошибки и кнопка перехода к функции.\n\n" +
      "Бот предназначен для отказных и срочных предложений. Обычные услуги Tour Builder настраиваются на сайте."
    );
  }
  return (
    "🎓 <b>Инструкция для клиента</b>\n\n" +
    "Выберите тему. Уроки проведут от поиска предложения до бронирования и отзыва.\n\n" +
    "Перед оплатой уточняйте актуальность, полный состав предложения и условия возврата."
  );
}

const LEARNING_TOPICS = {
  provider: [
    {
      title: "Создание предложения",
      text: "<b>1. Создание отказного или срочного предложения</b>\n\n<b>Как сделать</b>\n1) Откройте «Мои услуги».\n2) Нажмите «Создать предложение».\n3) Выберите тип: тур, отель, авиабилет, билет на мероприятие или авторский тур.\n4) Заполните обязательные поля по шагам.\n5) Проверьте итоговую карточку и отправьте её на модерацию.\n\n<b>Что произойдёт</b>\nДо отправки предложение хранится как черновик. После отправки оно не публикуется мгновенно: сначала карточку проверит модератор.\n\n<b>Важно</b>\nНе создавайте вторую карточку, если ошиблись. Откройте существующий черновик и исправьте его. Обычные тарифы Tour Builder создаются в кабинете на сайте.",
      action: { text: "➕ Создать предложение", callback_data: "prov_services:create" },
    },
    {
      title: "Черновики",
      text: "<b>2. Черновики и продолжение заполнения</b>\n\nБот сохраняет введённые данные по мере прохождения мастера. Если вы закрыли чат или нажали «Назад», откройте «Мои услуги» и продолжите существующий черновик.\n\n<b>Проверьте перед продолжением</b>\n• правильный тип предложения;\n• даты и город отправления;\n• состав пакета;\n• контакты и фотографии.\n\n<b>Частая ошибка</b>\nСоздание нескольких одинаковых черновиков. Оставьте один актуальный, остальные удалите или перенесите в архив.",
      action: { text: "📋 Открыть мои услуги", callback_data: "prov_services:list" },
    },
    {
      title: "Цена и фотографии",
      text: "<b>3. Цена, актуальность и фотографии</b>\n\n<b>Цена</b>\nУкажите полную стоимость и валюту так, как её увидит клиент. Если цена зависит от человека, номера или пакета, выберите соответствующий тип цены.\n\n<b>Срок актуальности</b>\nЭто дата, до которой предложение действительно. После неё карточка перестаёт считаться актуальной. Бот заранее попросит подтвердить или продлить её.\n\n<b>Фотографии</b>\nЗагружайте чёткие реальные фотографии без телефонов и рекламных надписей. Первая фотография становится основной.\n\nПеред отправкой сравните цену, даты и описание с исходными документами.",
      action: { text: "📋 Проверить карточки", callback_data: "prov_services:list" },
    },
    {
      title: "Модерация",
      text: "<b>4. Модерация и исправление карточки</b>\n\nПосле отправки карточка получает статус «На модерации». В этот момент модератор проверяет содержание, цену, даты, фотографии и контакты.\n\n<b>Если карточку одобрили</b>\nОна становится доступна клиентам.\n\n<b>Если вернули на исправление</b>\nБот пришлёт причину. Откройте карточку, измените только указанные поля и отправьте повторно.\n\n<b>Если отклонили</b>\nПрочитайте причину: запрещённую или уже неактуальную карточку нельзя публиковать повторно без исправления исходных условий.",
      action: { text: "📋 Проверить статусы", callback_data: "prov_services:list" },
    },
    {
      title: "Продление и архив",
      text: "<b>5. Продление, архив и удаление</b>\n\n<b>Продлить</b> — подтвердить, что цена и условия всё ещё действуют, и установить новый срок.\n<b>Архивировать</b> — временно скрыть карточку без потери данных. Её можно восстановить.\n<b>Удалить</b> — окончательно убрать карточку; используйте это только для ошибочных или дублирующих записей.\n\nКогда бот спрашивает об актуальности, отвечайте сразу. Неактуальное предложение лучше архивировать, чем оставлять клиентам неверную цену.",
      action: { text: "📋 Управлять услугами", callback_data: "prov_services:list" },
    },
    {
      title: "Контакты и заявки",
      text: "<b>6. Открытие контактов, запросы и бронирования</b>\n\nКлиент может открыть ваши контакты или отправить быстрый запрос из карточки. Новый запрос появится в разделе «Заявки», а бот пришлёт уведомление.\n\n<b>Ваш порядок действий</b>\n1) Откройте запрос и проверьте услугу.\n2) Ответьте клиенту без задержки.\n3) Если договорились, создайте бронь: дата → туристы → итоговая цена.\n4) Дождитесь подтверждения и оплаты клиента.\n5) После оказания услуги бронь завершится, обе стороны смогут оставить отзыв.\n\nНе просите оплату по неподтверждённой или устаревшей карточке.",
      action: { text: "📨 Открыть заявки", callback_data: "reqlist:provider:0" },
    },
    {
      title: "Статусы и оплата",
      text: "<b>7. Статусы брони, оплата и отзывы</b>\n\n<b>Основные статусы</b>\n• «Ожидает подтверждения клиента» — клиент ещё не принял ваши условия.\n• «Ожидает оплаты клиентом» — бронь принята, запущен таймер оплаты.\n• «Подтверждена» или «Оплачена» — услугу нужно поставить в календарь и подготовить.\n• «Завершена» — дата услуги прошла, доступна взаимная оценка.\n• «Отменена» — обязательства прекращены; проверьте причину и возврат, если была оплата.\n\nПосле завершения оценивайте только прямого заказчика по фактическому взаимодействию. Отзыв, связанный с бронью, отмечается как подтверждённый.",
      action: { text: "📄 Открыть бронирования", callback_data: "tgbook:filter:provider:active" },
    },
    {
      title: "Если что-то не работает",
      text: "<b>8. Типичные проблемы</b>\n\n<b>Пропали кнопки</b>\nОтправьте /menu или слово «меню».\n\n<b>Бот не видит профиль</b>\nОткройте /start и повторно подтвердите номер, который указан в кабинете.\n\n<b>Не приходит заявка</b>\nПроверьте, что карточка опубликована, актуальна и не находится в архиве.\n\n<b>Нельзя продолжить черновик</b>\nОткройте «Мои услуги» и выберите существующую карточку. Не создавайте дубль.\n\n<b>Неверная цена или дата</b>\nСразу архивируйте карточку либо исправьте и повторно отправьте на модерацию. Не подтверждайте бронь с неверными условиями.",
      action: { text: "🏠 Открыть главное меню", callback_data: "learning:menu" },
    },
  ],
  client: [
    {
      title: "Поиск предложений",
      text: "<b>1. Поиск отказных и срочных предложений</b>\n\nНажмите «Найти услугу» или выберите категорию в поиске: тур, авторский тур, отель, авиабилет или мероприятие. Откройте подходящую карточку, чтобы увидеть даты, состав и цену.\n\nОтказные предложения ограничены по времени, но спешка не отменяет проверку условий.",
      action: { text: "🔍 Открыть поиск", callback_data: "learning:search" },
    },
    {
      title: "Проверка карточки",
      text: "<b>2. Как проверить карточку</b>\n\nСверьте направление, даты, количество туристов, состав пакета, валюту и срок актуальности. Посмотрите профиль поставщика и отзывы.\n\nПеред оплатой отдельно уточните, что входит в цену, правила изменения дат и возврата, а также необходимые документы. Если данные расходятся, не оплачивайте до письменного подтверждения.",
      action: { text: "🔍 Найти предложение", callback_data: "learning:search" },
    },
    {
      title: "Открытие контактов",
      text: "<b>3. Открытие контактов поставщика</b>\n\nВ карточке нажмите кнопку открытия контактов. Если открытие платное, бот заранее покажет сумму и попросит подтверждение. После успешного открытия станут доступны телефон и Telegram поставщика.\n\nОплата открытия контакта не является оплатой самого тура или услуги.",
      action: { text: "🔍 Перейти к предложениям", callback_data: "learning:search" },
    },
    {
      title: "Запрос и бронь",
      text: "<b>4. Быстрый запрос и бронирование</b>\n\nОтправьте быстрый запрос из карточки и дождитесь ответа поставщика. Если поставщик создаст бронь, вы получите её условия.\n\n<b>Дальше</b>\n1) Проверьте дату, число туристов и итоговую цену.\n2) Подтвердите или отклоните бронь.\n3) После подтверждения оплатите её до окончания таймера.\n4) Следите за статусом в разделе «Бронирования».\n\nНе оплаченная вовремя бронь отменяется автоматически.",
      action: { text: "📨 Открыть заявки", callback_data: "reqlist:client:0" },
    },
    {
      title: "После поездки",
      text: "<b>5. Завершение и отзывы</b>\n\nПеред услугой бот пришлёт напоминание. После даты поездки бронь перейдёт в завершённые, и вы сможете оценить поставщика.\n\nОставляйте оценку по фактически оказанной услуге. Коротко укажите, что соответствовало карточке, а что отличалось. Отзыв по завершённой брони получает отметку «Подтверждённая поездка».\n\nСвои полученные и оставленные оценки можно посмотреть в разделе «Мои отзывы».",
      action: { text: "⭐ Открыть мои отзывы", callback_data: "tgreview:list:client:received:0" },
    },
    {
      title: "Безопасная оплата",
      text: "<b>6. Безопасная оплата и таймер</b>\n\nОплачивайте только бронь, которую вы проверили и подтвердили. На шаге оплаты бот показывает итоговую сумму и оставшееся время. По истечении таймера неоплаченная бронь отменяется автоматически.\n\n<b>Перед оплатой</b>\n• сверьте название услуги, дату и число туристов;\n• проверьте итоговую сумму и валюту;\n• убедитесь, что поставщик и условия совпадают с договорённостью.\n\nНе переводите деньги по реквизитам из неизвестных сообщений. Статус успешной оплаты должен появиться в самой брони.",
      action: { text: "📄 Открыть бронирования", callback_data: "tgbook:filter:client:active" },
    },
    {
      title: "Если что-то не работает",
      text: "<b>7. Типичные проблемы</b>\n\n<b>Пропали кнопки</b>\nОтправьте /menu или слово «меню».\n\n<b>Бот не видит профиль</b>\nОткройте /start и подтвердите номер телефона повторно.\n\n<b>Не открываются контакты</b>\nПроверьте баланс и статус операции. Повторная покупка уже открытого контакта не требуется.\n\n<b>Поставщик не отвечает</b>\nНе оплачивайте услугу, пока условия не подтверждены. Проверьте статус запроса в разделе «Заявки».\n\n<b>Бронь исчезла из активных</b>\nОткройте фильтры «Завершённые» и «Отменённые»: возможно, истёк таймер оплаты или прошла дата услуги.",
      action: { text: "🏠 Открыть главное меню", callback_data: "learning:menu" },
    },
  ],
};

function learningTopicsKeyboard(role) {
  const topics = LEARNING_TOPICS[role] || LEARNING_TOPICS.client;
  const rows = topics.map((topic, index) => [{
    text: `${index + 1}. ${topic.title}`,
    callback_data: `learning:topic:${role}:${index}`,
  }]);
  if (role === "provider") rows.push([{ text: "⚙️ Услуги Tour Builder на сайте", url: `${SITE_URL}/dashboard/services/tourbuilder` }]);
  return { inline_keyboard: rows };
}

function learningTopicKeyboard(role, index) {
  const topics = LEARNING_TOPICS[role] || [];
  const topic = topics[index];
  const rows = [];
  if (topic?.action) rows.push([topic.action]);
  const navigation = [];
  if (index > 0) navigation.push({ text: "⬅️ Назад", callback_data: `learning:topic:${role}:${index - 1}` });
  navigation.push({ text: "☰ Оглавление", callback_data: "learning:topics" });
  rows.push(navigation);
  rows.push([{ text: index < topics.length - 1 ? "✅ Понятно, дальше" : "✅ Завершить инструкцию", callback_data: index < topics.length - 1
    ? `learning:topic:${role}:${index + 1}`
    : "learning:topics" }]);
  return { inline_keyboard: rows };
}

async function showLearningPanel(ctx, text, options = {}) {
  const payload = { parse_mode: "HTML", disable_web_page_preview: true, ...options };
  if (ctx.callbackQuery?.message) {
    try {
      await ctx.editMessageText(text, payload);
      return;
    } catch (error) {
      if (String(error?.description || error?.message || "").includes("message is not modified")) return;
      console.warn("[tg-bot] learning panel edit failed:", error?.message || error);
    }
  }
  await safeReply(ctx, text, payload);
}

async function sendCurrentLearningLesson(ctx, role) {
  const row = await getEnrollmentWithLesson(role, getActorId(ctx));
  if (!row) {
    await safeReply(ctx, "Не удалось найти привязанный профиль. Откройте /start и подтвердите номер телефона.");
    return;
  }
  if (!row.lesson_id || row.status === "completed") {
    await safeReply(ctx, "✅ <b>Курс завершён</b>\n\nВсе инструкции остаются доступны в этом разделе.", {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: "Все инструкции", callback_data: "learning:topics" }],
          [{ text: "Пройти курс заново", callback_data: "learning:restart" }],
        ],
      },
    });
    return;
  }
  await safeReply(ctx, formatLesson(row), {
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: lessonKeyboard(row),
  });
  await completeCurrentLesson(row.id, row.lesson_id, "manual");
}

async function showLearningCenter(ctx) {
  const role = await getLearningRole(ctx);
  if (!role || !ctx.session?.linked) {
    await safeReply(ctx, "🔐 Сначала привяжите аккаунт через /start.");
    return;
  }
  const row = await getEnrollmentWithLesson(role, getActorId(ctx));
  const statusText = row?.status === "unsubscribed"
    ? "Автоматические уроки отключены."
    : row?.status === "completed"
      ? "Курс завершён."
      : `Следующий урок: ${row?.next_lesson_position || 1} из ${row?.lesson_count || "—"}.`;
  await safeReply(ctx,
    `🎓 <b>Обучение работе с ботом</b>\n\n${statusText}\nВыберите действие:`,
    {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: "Продолжить курс", callback_data: "learning:next" }],
          [{ text: "Все инструкции", callback_data: "learning:topics" }],
          [{ text: "🔎 Найти ответ", callback_data: "learning:help_search" }],
          row?.status === "unsubscribed"
            ? [{ text: "Включить автоматические уроки", callback_data: "learning:subscribe" }]
            : [{ text: "Отключить автоматические уроки", callback_data: "learning:unsubscribe" }],
        ],
      },
    }
  );
}

bot.command("help", showLearningCenter);
bot.hears(/🎓\s*Обучение/i, showLearningCenter);

bot.action("learning:next", async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  const role = await getLearningRole(ctx);
  if (!role) return;
  await setEnrollmentStatus(role, getActorId(ctx), "active");
  await sendCurrentLearningLesson(ctx, role);
});

bot.action("learning:later", async (ctx) => {
  await ctx.answerCbQuery("Напомним завтра").catch(() => {});
  const role = await getLearningRole(ctx);
  if (!role) return;
  await snoozeEnrollment(role, getActorId(ctx), 24);
  await safeReply(ctx, "⏰ Хорошо, следующий урок придёт не раньше чем через 24 часа.");
});

bot.action("learning:unsubscribe", async (ctx) => {
  await ctx.answerCbQuery("Обучение отключено").catch(() => {});
  const role = await getLearningRole(ctx);
  if (!role) return;
  await setEnrollmentStatus(role, getActorId(ctx), "unsubscribed");
  await safeReply(ctx, "Автоматические обучающие сообщения отключены. Операционные уведомления бота продолжат работать.", {
    reply_markup: { inline_keyboard: [[{ text: "Включить снова", callback_data: "learning:subscribe" }]] },
  });
});

bot.action("learning:subscribe", async (ctx) => {
  await ctx.answerCbQuery("Обучение включено").catch(() => {});
  const role = await getLearningRole(ctx);
  if (!role) return;
  await setEnrollmentStatus(role, getActorId(ctx), "active");
  await safeReply(ctx, "✅ Автоматические уроки включены. Отправляем не чаще одного урока в сутки и только с 09:00 до 21:00.");
});

bot.action("learning:restart", async (ctx) => {
  await ctx.answerCbQuery("Курс начат заново").catch(() => {});
  const role = await getLearningRole(ctx);
  if (!role) return;
  await restartEnrollment(role, getActorId(ctx));
  await sendCurrentLearningLesson(ctx, role);
});

bot.action("learning:topics", async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  const role = await getLearningRole(ctx);
  if (!role) return;
  await showLearningPanel(ctx, learningTopicsText(role), {
    reply_markup: learningTopicsKeyboard(role),
  });
});

bot.action(/^learning:topic:(provider|client):(\d+)$/, async (ctx) => {
  try {
    const requestedRole = String(ctx.match[1]);
    const role = await getLearningRole(ctx);
    if (role !== requestedRole) return ctx.answerCbQuery("⛔ Этот раздел недоступен", { show_alert: true });
    const index = Number(ctx.match[2]);
    const topic = LEARNING_TOPICS[role]?.[index];
    if (!topic) return ctx.answerCbQuery("Урок не найден", { show_alert: true });
    await ctx.answerCbQuery().catch(() => {});
    const total = LEARNING_TOPICS[role].length;
    const progress = `${"●".repeat(index + 1)}${"○".repeat(total - index - 1)}`;
    await showLearningPanel(ctx, `<b>Урок ${index + 1} из ${total}</b>  ${progress}\n\n🎓 ${topic.text}`, {
      reply_markup: learningTopicKeyboard(role, index),
    });
  } catch (error) {
    console.error("[tg-bot] learning topic error:", error?.message || error);
    try { await ctx.answerCbQuery("Не удалось открыть урок", { show_alert: true }); } catch {}
  }
});

bot.action("learning:menu", async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  const role = await getLearningRole(ctx);
  if (!role) return;
  await showMainMenu(ctx, role, { text: "🏠 Главное меню Travella" });
});

bot.action("learning:search", async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await safeReply(ctx, "🔍 <b>Что вы хотите найти?</b>", {
    parse_mode: "HTML",
    reply_markup: {
      inline_keyboard: [
        [{ text: "Отказной тур", switch_inline_query_current_chat: "#tour refused_tour" }],
        [{ text: "Авторский тур", switch_inline_query_current_chat: "#tour author_tour" }],
        [{ text: "Отказной отель", switch_inline_query_current_chat: "#tour refused_hotel" }],
        [{ text: "Авиабилет", switch_inline_query_current_chat: "#tour refused_flight" }],
        [{ text: "Билет / мероприятие", switch_inline_query_current_chat: "#tour refused_event_ticket" }],
      ],
    },
  });
});

bot.action("learning:requests", async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  const role = await getLearningRole(ctx);
  await safeReply(ctx, "📨 Откройте раздел «Заявки» через закреплённую кнопку внизу.", getMainMenuKeyboard(role || "client"));
});

const { notifyOnce } = require("../services/supportAdminDelivery");
async function notifySupportAdmins(ticket) {
  try {
    const { actor_role: role, category } = ticket;
    const adminText = `🆘 <b>Новое обращение #${ticket.id}</b>\n${escapeHtml(ticket.actor_name || role)} · ${escapeHtml(role)}\nТема: ${escapeHtml(SUPPORT_CATEGORY_LABELS[category] || category)}${ticket.booking_id ? `\nБронь: #${ticket.booking_id}` : ""}${ticket.review_id ? `\nОтзыв: #${ticket.review_id}` : ""}\n\n${escapeHtml(ticket.message.slice(0,3500))}`;
    const ids = String(process.env.TELEGRAM_ADMIN_CHAT_IDS || MANAGER_CHAT_ID || "").split(/[\s,;]+/).filter(Boolean);
    await Promise.all([...new Set(ids)].map(id => notifyOnce(require("../db"), ticket.id, id, adminText,
      (chat, text, options) => bot.telegram.sendMessage(chat, text, options))));
  } catch (err) {
    console.error("[support] admin notification failed", ticket.id, err.code || err.name);
  }
}

const SUPPORT_CATEGORY_LABELS = {
  general: "Общий вопрос",
  booking: "Проблема с бронированием",
  payment: "Оплата или возврат",
  review: "Апелляция по отзыву",
  technical: "Техническая проблема",
};

function supportHomeKeyboard() {
  return { inline_keyboard: [
    [{ text: "➕ Новое обращение", callback_data: "support:new" }],
    [{ text: "📋 Мои обращения", callback_data: "support:list" }],
  ] };
}

async function getOperationsRole(ctx) {
  return (await ensureProviderRole(ctx)) || (await ensureClientRole(ctx)) || ctx.session?.role || null;
}

async function showSupportCenter(ctx) {
  const role = await getOperationsRole(ctx);
  if (!["provider", "client"].includes(role) || !ctx.session?.linked) return safeReply(ctx, "🔐 Сначала привяжите аккаунт через /start.");
  await safeReply(ctx, "🆘 <b>Поддержка Travella</b>\n\nОпишите вопрос прямо в боте. Для брони, оплаты или отзыва мы сохраним связанный контекст и передадим обращение администратору.", { parse_mode: "HTML", reply_markup: supportHomeKeyboard() });
}

bot.hears(/🆘\s*Поддержка/i, showSupportCenter);
bot.action("support:new", async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await safeReply(ctx, "Выберите тему обращения:", { reply_markup: { inline_keyboard: Object.entries(SUPPORT_CATEGORY_LABELS).map(([key, label]) => [{ text: label, callback_data: `support:category:${key}` }]) } });
});
bot.action(/^support:category:(general|booking|payment|review|technical)$/, async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  ctx.session.state = "support_message";
  ctx.session.supportDraft = { category: String(ctx.match[1]) };
  await safeReply(ctx, `${SUPPORT_CATEGORY_LABELS[ctx.match[1]]}\n\nОпишите ситуацию одним сообщением. Если вопрос относится к брони или отзыву, укажите его номер. Не отправляйте данные банковской карты.`);
});
bot.action("support:list", async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  const role = await getOperationsRole(ctx);
  const rows = await listTickets(role, ctx.from?.id);
  if (!rows.length) return safeReply(ctx, "У вас пока нет обращений.", { reply_markup: supportHomeKeyboard() });
  const statuses = { open: "Открыто", in_progress: "В работе", resolved: "Решено", closed: "Закрыто" };
  await safeReply(ctx, rows.map((item) => `#${item.id} · ${SUPPORT_CATEGORY_LABELS[item.category] || item.category}\n${statuses[item.status] || item.status} · ${new Date(item.created_at).toLocaleDateString("ru-RU", { timeZone: "Asia/Tashkent" })}\n${escapeHtml(String(item.message).slice(0, 180))}`).join("\n\n"), { parse_mode: "HTML", reply_markup: supportHomeKeyboard() });
});
bot.action(/^support:reply:(\d+)$/, async (ctx) => {
  const role = await getOperationsRole(ctx);
  const ticket = await getTelegramSupportTicket(Number(ctx.match[1]));
  const actor = await resolveTelegramOperationActor(role, ctx.from?.id);
  if (!ticket || ticket.actor_role !== role || Number(ticket.actor_id) !== Number(actor?.id)) return ctx.answerCbQuery("⛔ Обращение недоступно", { show_alert: true });
  ctx.session.state = "support_thread_reply";
  ctx.session.supportReplyTicketId = ticket.id;
  await ctx.answerCbQuery().catch(() => {});
  await safeReply(ctx, `💬 Ответ по обращению #${ticket.id}\n\nОтправьте текст, фотографию, документ или чек.`);
});

bot.on(["photo", "document"], async (ctx, next) => {
  if (!["support_message", "support_thread_reply"].includes(ctx.session?.state)) return next();
  const role = await getOperationsRole(ctx);
  const actor = await resolveTelegramOperationActor(role, ctx.from?.id);
  const photo = ctx.message?.photo?.at(-1);
  const document = ctx.message?.document;
  const attachment = photo
    ? { type: "photo", file_id: photo.file_id, file_unique_id: photo.file_unique_id, size: photo.file_size || null }
    : { type: "document", file_id: document?.file_id, file_unique_id: document?.file_unique_id, name: String(document?.file_name || "document").slice(0, 180), mime_type: document?.mime_type || null, size: document?.file_size || null };
  const caption = String(ctx.message?.caption || "").trim();
  try {
    if (ctx.session.state === "support_thread_reply") {
      const ticketId = Number(ctx.session.supportReplyTicketId);
      const ticket = await getTelegramSupportTicket(ticketId);
      if (!ticket || ticket.actor_role !== role || Number(ticket.actor_id) !== Number(actor?.id)) throw new Error("forbidden");
      await addTicketMessage({ ticketId, senderRole: role, senderId: actor.id, message: caption, attachments: [attachment] });
      ctx.session.state = null; ctx.session.supportReplyTicketId = null;
      await safeReply(ctx, `✅ Вложение добавлено в обращение #${ticketId}.`);
      return;
    }
    const category = ctx.session.supportDraft?.category || "general";
    const ticket = await createTicket({ role, telegramId: ctx.from?.id, category, sourceMessageId: ctx.message.message_id, attachments: [attachment], message: caption || "Вложение к обращению" });
    await notifySupportAdmins(ticket);
    ctx.session.state = null; ctx.session.supportDraft = null;
    await safeReply(ctx, `✅ Обращение #${ticket.id} с вложением принято.`, { reply_markup: supportHomeKeyboard() });
  } catch (error) {
    console.error("[tg-bot] support attachment", error?.message || error);
    await safeReply(ctx, "⚠️ Не удалось прикрепить файл. Попробуйте ещё раз.");
  }
});

function preferencesKeyboard(prefs) {
  const row = (key, label) => [{ text: `${prefs?.[key] ? "✅" : "◻️"} ${label}`, callback_data: `notify:toggle:${key}` }];
  return { inline_keyboard: [
    ...row("booking_updates", "Бронирования и оплата"),
    ...row("request_updates", "Заявки и ответы"),
    ...row("review_updates", "Отзывы и напоминания"),
    ...row("learning_updates", "Обучающие сообщения"),
    ...row("marketing_updates", "Подборки и новости"),
  ] };
}

async function showNotificationSettings(ctx, edit = false) {
  const role = await getOperationsRole(ctx);
  if (!["provider", "client"].includes(role)) return safeReply(ctx, "🔐 Сначала привяжите аккаунт через /start.");
  const prefs = await getPreferences(role, ctx.from?.id);
  const text = "🔔 <b>Настройки уведомлений</b>\n\nКритические сообщения безопасности и подтверждения платежей отключить нельзя. Остальными уведомлениями можно управлять здесь.";
  if (edit && ctx.callbackQuery?.message) {
    try { await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: preferencesKeyboard(prefs) }); return; } catch (error) { if (!String(error?.message).includes("message is not modified")) console.warn("[tg-bot] notification settings edit failed", error?.message); }
  }
  await safeReply(ctx, text, { parse_mode: "HTML", reply_markup: preferencesKeyboard(prefs) });
}

bot.hears(/🔔\s*Настройки/i, showNotificationSettings);
bot.action(/^notify:toggle:(booking_updates|request_updates|review_updates|learning_updates|marketing_updates)$/, async (ctx) => {
  const role = await getOperationsRole(ctx);
  const prefs = await togglePreference(role, ctx.from?.id, String(ctx.match[1]));
  if (ctx.match[1] === "learning_updates") await setEnrollmentStatus(role, getActorId(ctx), prefs.learning_updates ? "active" : "unsubscribed");
  await ctx.answerCbQuery(prefs[ctx.match[1]] ? "Включено" : "Отключено").catch(() => {});
  await showNotificationSettings(ctx, true);
});

bot.command("bot_status", async (ctx) => {
  if (!isTelegramAdminUserId(ctx.from?.id)) return safeReply(ctx, "⛔ Команда доступна администраторам.");
  const summary = await getAdminSummary();
  await safeReply(ctx, `📊 <b>Состояние Telegram-бота</b>\n\nОткрытые обращения: <b>${summary.open_tickets}</b>\nСрочные: <b>${summary.urgent_tickets}</b>\nНовые за 24 часа: <b>${summary.tickets_24h}</b>\nАктивные ученики: <b>${summary.active_learners}</b>\nОшибки уроков за 24 часа: <b>${summary.failed_learning_24h}</b>`, { parse_mode: "HTML" });
});

bot.action(/^support_admin:(progress|resolved):(\d+)$/, async (ctx) => {
  if (!isTelegramAdminUserId(ctx.from?.id)) return ctx.answerCbQuery("⛔ Недостаточно прав", { show_alert: true });
  const status = ctx.match[1] === "resolved" ? "resolved" : "in_progress";
  const ticket = await updateTicketStatus(Number(ctx.match[2]), status);
  if (!ticket) return ctx.answerCbQuery("Обращение не найдено", { show_alert: true });
  if (ticket.unchanged) return ctx.answerCbQuery(ticket.status === "in_progress" ? "Уже в работе" : "Обращение уже закрыто");
  await ctx.answerCbQuery(status === "resolved" ? "Обращение решено" : "Взято в работу").catch(() => {});
  await ctx.editMessageReplyMarkup({ inline_keyboard: status === "resolved" ? [] : [[{ text: "✅ Отметить решённым", callback_data: `support_admin:resolved:${ticket.id}` }]] }).catch(() => {});
  await bot.telegram.sendMessage(ticket.chat_id, status === "resolved" ? `✅ Обращение #${ticket.id} решено. Если вопрос остался, создайте новое обращение и укажите номер предыдущего.` : `👩‍💻 Обращение #${ticket.id} взято в работу. Мы сообщим, когда оно будет решено.`).catch(() => {});
});

bot.action("learning:help_search", async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  ctx.session.state = "learning_help_search";
  await safeReply(ctx, "🔎 Напишите, что не получается. Например: «оплата», «черновик», «контакты», «отзыв» или «бронь».");
});

bot.action(/^supplier_login:([a-f0-9]{32})$/, async (ctx) => {
  if (ctx.chat?.type !== "private" || ctx.chat.id !== ctx.from?.id) return;
  const approved = await require("../utils/providerBotLogin").approveLogin(ctx.match[1], ctx.from.id);
  await ctx.answerCbQuery();
  await ctx.editMessageText(approved
    ? "Вход подтверждён. Вернитесь в Travella и нажмите «Проверить подтверждение»."
    : "Запрос истёк или уже подтверждён. Проверьте вход в Travella.");
});

/* ===================== /start ===================== */

bot.start(async (ctx) => {
  logUpdate(ctx, "/start");

  const actorId = getActorId(ctx);
  if (!actorId) {
    await ctx.reply("⚠️ Не удалось определить пользователя. Попробуйте позже.");
    return;
  }

  const startPayloadRaw = (ctx.startPayload || "").trim();

  try {
    let role = null;

    const thread = startPayloadRaw.match(/^thread_(\d+)$/);
    if (thread && ctx.chat?.type === "private" && ctx.chat.id === ctx.from?.id) return openRequestThread(ctx, Number(thread[1]));

    const opensTashkentTours = startPayloadRaw === "refused_tashkent";
    const opensMarketplaceWelcome = startPayloadRaw === "marketplace_welcome";
    if ((opensTashkentTours || opensMarketplaceWelcome) && (ctx.chat?.type !== "private" || ctx.chat.id !== ctx.from?.id)) {
      return;
    }

    const supplierLoginMatch = startPayloadRaw.match(/^supplier_login_([a-f0-9]{32})$/);
    if (supplierLoginMatch) {
      if (ctx.chat?.type !== "private" || ctx.chat.id !== ctx.from?.id) return;
      const id = supplierLoginMatch[1];
      await ctx.reply(
        `Вход в кабинет Travella. Код: ${id.slice(0, 6).toUpperCase()}\n` +
        "Подтвердите вход только если вы сами открыли Travella и видите там такой же код. " +
        "Если вы вошли в Telegram под другим аккаунтом, сначала переключите его и заново откройте ссылку с сайта.",
        { reply_markup: { inline_keyboard: [[{ text: "Подтвердить вход", callback_data: `supplier_login:${id}` }]] } }
      );
      return;
    }

    const colleaguePriceMatch = startPayloadRaw.match(/^colleague_price_(\d+)$/);
    if (colleaguePriceMatch) {
      await sendRefusedTourColleaguePrice(ctx, Number(colleaguePriceMatch[1]));
      return;
    }

    if (startPayloadRaw.startsWith("pl_")) {
      const link = verifyProviderTelegramLinkPayload(startPayloadRaw);
      if (!link) {
        await ctx.reply("⚠️ Ссылка привязки устарела или недействительна. Вернитесь в кабинет и нажмите «Подключить Telegram» ещё раз.");
        return;
      }

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const providerResult = await client.query(
          "SELECT id, name FROM providers WHERE id = $1 FOR UPDATE",
          [link.providerId]
        );
        if (!providerResult.rowCount) {
          await client.query("ROLLBACK");
          await ctx.reply("⚠️ Профиль поставщика не найден.");
          return;
        }

        const conflict = await client.query(
          `SELECT id FROM providers
            WHERE id <> $2
              AND $1 = ANY(ARRAY[
                telegram_refused_chat_id::text,
                telegram_chat_id::text,
                tg_chat_id::text,
                telegram_web_chat_id::text
              ])
            LIMIT 1`,
          [String(actorId), link.providerId]
        );
        if (conflict.rowCount) {
          await client.query("ROLLBACK");
          await ctx.reply("⚠️ Этот Telegram уже привязан к другому профилю поставщика. Обратитесь в поддержку.");
          return;
        }

        await client.query(
          "UPDATE providers SET telegram_chat_id = $1, social = COALESCE($2, social) WHERE id = $3",
          [String(actorId), ctx.from?.username ? `@${ctx.from.username}` : null, link.providerId]
        );
        await client.query("COMMIT");

        if (!ctx.session) ctx.session = {};
        ctx.session.role = "provider";
        ctx.session.linked = true;
        ctx.session.pending = false;
        await ctx.reply(
          `✅ Telegram привязан к профилю поставщика «${providerResult.rows[0].name || "Travella"}».`,
          getMainMenuKeyboard("provider")
        );
        return;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    }

    // Public channel deep-link: operator_<serviceId> opens a lightweight contact flow
    // before account binding, so new clients can ask an operator without friction.
    const mOperator = startPayloadRaw.match(/^operator_(\d+)$/i);
    if (mOperator) {
      await sendOperatorContactMenu(ctx, Number(mOperator[1]));
      return;
    }

    // Provider identity is resolved from the same canonical fields as service actions.
    role = await ensureProviderRole(ctx, { fresh: true });

    // Resolve the client from the same database the bot uses for contact access.
    if (!role && await getClientRowByChatId(pool, actorId)) {
      role = "client";
    }

    if (role) {
      if (!ctx.session) ctx.session = {};
      ctx.session.role = role;
      ctx.session.linked = true;

      if (opensMarketplaceWelcome) {
        await sendMarketplaceWelcome(ctx, role);
        return;
      }

      if (opensTashkentTours) {
        await sendTashkentRefusedTours(ctx);
        return;
      }

      // ✅ Deep-link: unlock_<serviceId> => сразу открыть/купить контакты без повторной карточки
      const mUnlock = startPayloadRaw.match(/^unlock_(\d+)$/i);
      if (mUnlock) {
        const serviceId = Number(mUnlock[1]);
        if (!Number.isFinite(serviceId) || serviceId <= 0) {
          await ctx.reply("⚠️ Некорректная ссылка открытия контактов.");
          return;
        }

        if (role === "provider" || role === "admin") {
          await sendPrivilegedProviderContacts(ctx, serviceId, { role });
        } else {
          await doUnlockFlow(ctx, serviceId);
        }
        return;
      }

      // ✅ Deep-link: refused_<serviceId> => показать конкретную услугу
      const mRef = startPayloadRaw.match(/^refused_(\d+)$/i);
      if (mRef) {
        const serviceId = Number(mRef[1]);

        try {
          // берём услугу и данные поставщика (имена полей подстрой под свою БД)
          const { data } = await axios.get(`/api/telegram/service/${serviceId}`, {
            params: { role },
          });

          if (!data?.success || !data?.service) {
            await ctx.reply("❗️Услуга не найдена или уже снята с публикации.");
            await ctx.reply("🏠 Главное меню:", getMainMenuKeyboard(role));
            return;
          }

        const svc = data.service;

        // ✅ важно: в некоторых местах категория хранится в s.type, а не в s.category
        const category = String(svc.category || svc.type || "refused_tour")
          .trim()
          .toLowerCase();

        // 🔐 вычисляем unlock заранее
        let unlocked = true;
        let unlockPrice = 0;

        if (role === "client") {
          const clientRow = await getClientRowByChatId(pool, actorId);

        const unlockSettings = await getContactUnlockSettings(pool);
        unlockPrice = tiyinToSum(unlockSettings.effective_price || 0);

          const alreadyUnlocked = clientRow?.id
            ? await isContactsUnlocked(pool, {
                clientId: clientRow.id,
                serviceId,
              })
            : false;

          // ✅ бесплатный режим = сразу считаем карточку открытой
          unlocked = unlockPrice <= 0 ? true : alreadyUnlocked;
        }

        const cardRole = role === "client" ? "client" : role;
        const isRefused = String(category || "").startsWith("refused_") || String(category || "").toLowerCase() === "author_tour";

        const { text, photoUrl, serviceUrl, kbExtra } =
          buildServiceMessage(svc, category, cardRole, {
            additionalContact: unlocked && ctx.chat?.type === "private" ? await getPublishedAdditionalContact(serviceId) : "",
            unlocked,
            unlockPrice,
            isInline: false,
            forceRefused: isRefused,
          });

        let textFinal = text;
        let kb = { inline_keyboard: [] };

        if (role === "client") {
          if (!unlocked) {
            textFinal = stripLockedLinks(text);

            kb = kbExtra?.replaceDefault && kbExtra?.inline_keyboard?.length
              ? { inline_keyboard: kbExtra.inline_keyboard }
              : {
                  inline_keyboard: [
                    [
                      {
                        text:
                          unlockPrice > 0
                            ? `🔓 Открыть контакты (${unlockPrice.toLocaleString("ru-RU")} сум)`
                            : "🔓 Открыть контакты",
                        callback_data: buildUnlockCbData(ctx.from.id, serviceId),
                      },
                    ],
                  ],
                };
          } else {
            // ✅ в бесплатном режиме / после unlock показываем сразу открытые действия
            kb = kbExtra?.replaceDefault && kbExtra?.inline_keyboard?.length
              ? { inline_keyboard: kbExtra.inline_keyboard }
              : {
                  inline_keyboard: [
                    ...(kbExtra?.inline_keyboard?.length ? kbExtra.inline_keyboard : []),
                    [{ text: "🌐 Подробнее на сайте", url: serviceUrl }],
                    [{ text: "💬 Быстрый запрос", callback_data: `quick:${serviceId}` }],
                  ],
                };
          }
        } else {
          // provider/admin
          kb = kbExtra?.replaceDefault && kbExtra?.inline_keyboard?.length
            ? { inline_keyboard: kbExtra.inline_keyboard }
            : {
                inline_keyboard: [
                  ...(kbExtra?.inline_keyboard?.length ? kbExtra.inline_keyboard : []),
                  [{ text: "🌐 Подробнее на сайте", url: serviceUrl }],
                  [{ text: "💬 Быстрый запрос", callback_data: `quick:${serviceId}` }],
                ],
              };
        }

          if (photoUrl) {
            await safeReplyWithPhoto(ctx, photoUrl, textFinal, {
              parse_mode: "HTML",
              reply_markup: kb,
            });
          } else {
            await ctx.reply(textFinal, {
              parse_mode: "HTML",
              reply_markup: kb,
              disable_web_page_preview: true,
            });
          }

          return; // ✅ не показываем главное меню вместо услуги
        } catch (e) {
          console.log("[tg-bot] refused_<id> open error:", e?.response?.data || e?.message || e);
          await ctx.reply("⚠️ Не удалось открыть услугу. Попробуйте позже.");
          await ctx.reply("🏠 Главное меню:", getMainMenuKeyboard(role));
          return;
        }
      }

      if (startPayloadRaw === "start") {
        await ctx.reply("🏠 Главное меню:", getMainMenuKeyboard(role));
        return;
      }

      if (startPayloadRaw === "my_empty") {
        if (role !== "provider") {
          await ctx.reply(
            "🧳 «Мои услуги» доступны только поставщикам.\nЕсли вы поставщик — привяжите номер как поставщик.",
            getMainMenuKeyboard("client")
          );
          return;
        }

        await ctx.reply(
          "🛑 У вас сейчас нет *актуальных* услуг в боте.\n\nЧто можно сделать:\n• Создать новую услугу\n• Открыть список и продлить/активировать услуги\n",
          { parse_mode: "Markdown" }
        );

        await ctx.reply("🧳 Выберите действие:", {
          reply_markup: {
            inline_keyboard: [
              [{ text: "➕ Создать услугу", callback_data: "prov_services:create" }],
              [{ text: "📤 Выбрать мою услугу", switch_inline_query_current_chat: "#my refused_tour" }],
              [{ text: "📋 Мои услуги", callback_data: "prov_services:list" }],
              [{ text: "⬅️ Назад", callback_data: "prov_services:back" }],
            ],
          },
        });
        return;
      }

      if (startPayloadRaw === "search_empty") {
        await ctx.reply(
          "😕 Сейчас нет *актуальных* предложений по выбранному типу.\nПопробуйте другой тип услуги или проверьте позже 👇",
          { parse_mode: "Markdown" }
        );

        await ctx.reply("🔎 Выберите тип услуги (отправка в текущий чат):", {
          reply_markup: {
            inline_keyboard: [
              [{ text: "📍 Отказной тур", switch_inline_query_current_chat: "#tour refused_tour" }],
              [{ text: "🏨 Отказной отель", switch_inline_query_current_chat: "#tour refused_hotel" }],
              [{ text: "✈️ Отказной авиабилет", switch_inline_query_current_chat: "#tour refused_flight" }],
              [{ text: "🎫 Отказной билет", switch_inline_query_current_chat: "#tour refused_event_ticket" }],
            ],
          },
        });

        await ctx.reply("🏠 Главное меню:", getMainMenuKeyboard(role));
        return;
      }

      await ctx.reply("✅ Аккаунт найден.\n\nВыберите раздел в меню ниже 👇", getMainMenuKeyboard(role));
      return;
    }

    if (ctx.session?.linked) {
      ctx.session.role = null;
      ctx.session.linked = false;
      delete ctx.session.__providerFunnelProviderId;
    }

    if (
      startPayloadRaw === "start" ||
      startPayloadRaw === "my_empty" ||
      startPayloadRaw === "search_empty"
    ) {
      await ctx.reply(
        "👋 Чтобы бот работал корректно, нужно привязать аккаунт по номеру телефона.\nСейчас сделаем это 👇"
      );
      await askRole(ctx);
      return;
    }

    if (opensMarketplaceWelcome) {
      await sendMarketplaceWelcome(ctx, null);
      return;
    }

    await askRole(ctx);
  } catch (e) {
    console.error("[tg-bot] /start error:", e?.response?.data || e);
    await ctx.reply("⚠️ Ошибка. Попробуйте позже.");
  }
});

/* ===================== ROLE PICK ===================== */

bot.action(/^role:(client|provider)$/, async (ctx) => {
  try {
    const role = ctx.match[1];
    if (!ctx.session) ctx.session = {};
    await ctx.answerCbQuery();

    if (role === "provider") {
      const existingProviderRole = await ensureProviderRole(ctx);
      if (existingProviderRole === "provider") {
        ctx.session.requestedRole = null;
        ctx.session.state = null;
        await ctx.reply(
          "✅ Аккаунт поставщика найден. Выберите раздел в меню ниже 👇",
          getMainMenuKeyboard("provider")
        );
        return;
      }

      ctx.session.requestedRole = null;
      ctx.session.state = "choosing_provider_type";
      await askProviderType(ctx);
      return;
    }

    ctx.session.state = null;
    ctx.session.requestedRole = "client";
    await askRegistrationPhone(ctx, "client");
  } catch (e) {
    console.error("[tg-bot] role action error:", e);
  }
});

bot.action(/^provider_type:(agent|guide|transport|hotel|restaurant|activity|media)$/, async (ctx) => {
  try {
    const providerType = ctx.match[1];
    if (!ctx.session) ctx.session = {};
    ctx.session.state = null;
    ctx.session.requestedRole = providerType;
    await ctx.answerCbQuery(`Выбрано: ${PROVIDER_TYPE_LABELS[providerType]}`);
    await askRegistrationPhone(ctx, providerType);
  } catch (e) {
    console.error("[tg-bot] provider type action error:", e);
  }
});

bot.action("provider_type:back", async (ctx) => {
  try {
    if (!ctx.session) ctx.session = {};
    ctx.session.state = null;
    ctx.session.requestedRole = null;
    await ctx.answerCbQuery();
    await askRole(ctx);
  } catch (e) {
    console.error("[tg-bot] provider type back error:", e);
  }
});

bot.on("contact", async (ctx) => {
  logUpdate(ctx, "contact");

  const contact = ctx.message.contact;
  if (!contact || !contact.phone_number) {
    await ctx.reply("⚠️ Не удалось прочитать номер. Попробуйте ещё раз.");
    return;
  }

  if (ctx.chat?.type && ctx.chat.type !== "private") {
    await ctx.reply(
      "📌 Привязка номера доступна только в личных сообщениях.\nОткройте бота и нажмите /start."
    );
    return;
  }

  const phone = contact.phone_number;

  if (ctx.session?.state === "awaiting_provider_support_click_phone" || ctx.session?.pendingProviderSupportClick) {
    await handleProviderSupportClickPhoneInput(ctx, phone);
    return;
  }

  if (ctx.session?.state === "awaiting_click_unlock_phone" || ctx.session?.pendingClickUnlock) {
    await handleClickUnlockPhoneInput(ctx, phone);
    return;
  }

  if (ctx.session?.state === "choosing_provider_type") {
    await ctx.reply("Сначала выберите тип поставщика 👇");
    await askProviderType(ctx);
    return;
  }

  const requestedRole = ctx.session?.requestedRole || "client";
  await handlePhoneRegistration(ctx, requestedRole, phone);
});

// ==== TEXT PHONE INPUT (не мешаем мастеру/датам) ====
bot.hears(/^\+?\d[\d\s\-()]{5,}$/i, async (ctx, next) => {
  const st = ctx.session?.state || null;

  if (
    st &&
    (String(st).startsWith("svc_create_") ||
      String(st).startsWith("svc_hotel_") ||
      String(st).startsWith("svc_edit_"))
  ) {
    return next();
  }

  const t = String(ctx.message?.text || "").trim();
  if (normalizeDateInput(t)) return next();

  if (ctx.session?.state === "awaiting_provider_support_click_phone" || ctx.session?.pendingProviderSupportClick) {
    await handleProviderSupportClickPhoneInput(ctx, t);
    return;
  }

  if (ctx.session?.state === "choosing_provider_type") {
    await ctx.reply("Сначала выберите тип поставщика 👇");
    await askProviderType(ctx);
    return;
  }

  if (!ctx.session || !ctx.session.requestedRole) return next();

  const phone = t;
  const requestedRole = ctx.session.requestedRole;
  await handlePhoneRegistration(ctx, requestedRole, phone);
});


async function fetchClientHotOffersForBot(limit = 3) {
  if (!pool) return [];
  const safeLimit = Math.max(1, Math.min(10, Number(limit) || 3));
  const categories = [
    "refused_tour",
    "author_tour",
    "refused_hotel",
    "refused_flight",
    "refused_ticket",
    "refused_event_ticket",
  ];

  const { rows } = await pool.query(
    `
    SELECT
      id,
      title,
      category,
      price,
      details,
      expiration_at,
      created_at,
      published_at,
      approved_at
    FROM services
    WHERE deleted_at IS NULL
      AND status IN ('published', 'approved', 'active')
      AND COALESCE(LOWER(moderation_status), 'approved') IN ('approved', 'published', 'active')
      AND category = ANY($1::text[])
      AND (expiration_at IS NULL OR expiration_at > NOW())
      AND COALESCE(NULLIF(LOWER(details->>'isActive'), ''), 'true') <> 'false'
    ORDER BY
      CASE WHEN expiration_at IS NULL THEN 1 ELSE 0 END ASC,
      expiration_at ASC NULLS LAST,
      COALESCE(published_at, approved_at, created_at) DESC NULLS LAST,
      id DESC
    LIMIT $2
    `,
    [categories, safeLimit]
  );

  return rows || [];
}

function hotOfferCategoryLabelForBot(category) {
  const c = String(category || "").toLowerCase();
  return ({
    refused_tour: "Отказной тур",
    author_tour: "Авторский тур",
    refused_hotel: "Отказной отель",
    refused_flight: "Отказной авиабилет",
    refused_ticket: "Отказной билет",
    refused_event_ticket: "Билет / мероприятие",
  })[c] || "Предложение";
}

function hotOfferDateForBot(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function hotOfferMoneyForBot(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  return n.toLocaleString("ru-RU");
}

function hotOfferPublicUrlForBot(id) {
  return SERVICE_URL_TEMPLATE
    .replace("{SITE_URL}", SITE_URL)
    .replace("{id}", String(id));
}

function buildHotOfferMiniCardForBot(service, idx) {
  const d = parseDetailsAny(service.details);
  const title = firstNonEmptyValue(
    service.title,
    d.title,
    d.hotelName,
    d.hotel,
    d.eventName,
    d.directionCountry,
    "Горящее предложение"
  );
  const dateFrom = firstNonEmptyValue(
    d.departureFlightDate,
    d.startDate,
    d.checkIn,
    d.checkin,
    d.eventDate,
    d.date
  );
  const dateTo = firstNonEmptyValue(d.returnFlightDate, d.endDate, d.checkOut, d.checkout);
  const fromCity = firstNonEmptyValue(d.directionFrom, d.fromCity, d.departureCity);
  const toCity = firstNonEmptyValue(d.directionTo, d.toCity, d.arrivalCity, d.directionCountry, d.country);
  const price = firstNonEmptyValue(d.grossPrice, d.netPrice, d.price, service.price);
  const expire = service.expiration_at ? hotOfferDateForBot(service.expiration_at) : "";

  const lines = [
    `🔥 <b>${idx}. ${escapeHtml(hotOfferCategoryLabelForBot(service.category))}</b>`,
    `📌 <b>${escapeHtml(title)}</b>`,
  ];

  if (fromCity || toCity) lines.push(`📍 ${escapeHtml([fromCity, toCity].filter(Boolean).join(" → "))}`);
  if (dateFrom || dateTo) lines.push(`🗓 ${escapeHtml([hotOfferDateForBot(dateFrom), hotOfferDateForBot(dateTo)].filter(Boolean).join(" → "))}`);
  if (price) lines.push(`💰 ${escapeHtml(hotOfferMoneyForBot(price))}`);
  if (expire) lines.push(`⏳ Актуально до: ${escapeHtml(expire)}`);

  return lines.join("\n");
}

bot.action("browse:tashkent_refused", async (ctx) => {
  if (ctx.chat?.type !== "private" || ctx.chat.id !== ctx.from?.id) {
    await ctx.answerCbQuery("Откройте личный чат с ботом.");
    return;
  }

  await ctx.answerCbQuery();
  try {
    await sendTashkentRefusedTours(ctx);
  } catch (error) {
    console.error("[tg-bot] Tashkent refused tours error:", error?.message || error);
    await ctx.reply("Не удалось загрузить подборку. Попробуйте ещё раз.");
  }
});

async function sendTashkentRefusedTours(ctx) {
  const { createSeoPublicServices } = require("../utils/seoPublicServices");
  const tours = await createSeoPublicServices(pool).tashkentRefusedTours();
  const username = ctx.botInfo?.username || BOT_USERNAME;
  const offers = tours.slice(0, 8);
  const heading = "<b>Отказные туры из Ташкента</b>";
  const entries = offers.map((tour, index) => {
    const title = escapeHtml(tour.hotel || tour.title || `Тур #R${tour.id}`);
    const departureDate = tour.start?.split("-").reverse().join("-");
    const route = escapeHtml([tour.destination, departureDate].filter(Boolean).join(" · "));
    const price = tour.price ? ` · ${escapeHtml(String(tour.price) + " " + tour.currency)}` : "";
    return `${index + 1}. <a href="https://t.me/${username}?start=refused_${tour.id}">${title}</a>` +
      (route || price ? `\n${route}${price}` : "");
  });
  await ctx.reply(`${heading}\n\n${entries.join("\n\n") || "Сейчас актуальных предложений нет."}`, {
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: { inline_keyboard: [[{
      text: "Все предложения на Travella",
      url: `${SITE_URL}/ru/otkaznye-tury-iz-tashkenta`,
    }]] },
  });
}

async function sendClientHotOffersPreview(ctx, limit = 3) {
  try {
    const offers = await fetchClientHotOffersForBot(limit);
    if (!offers.length) {
      await ctx.reply(
        "🔥 Сейчас нет горящих предложений.\n\nНажмите «🔍 Найти услугу», чтобы посмотреть все актуальные варианты."
      );
      return;
    }

    await ctx.reply(
      `🔥 <b>${Math.min(offers.length, limit)} свежих горящих предложения</b>\n\n` +
        "Актуальные варианты, которые могут быстро уйти:",
      { parse_mode: "HTML" }
    );

    for (let i = 0; i < offers.length; i += 1) {
      const svc = offers[i];
      await ctx.reply(buildHotOfferMiniCardForBot(svc, i + 1), {
        parse_mode: "HTML",
        disable_web_page_preview: true,
        reply_markup: {
          inline_keyboard: [[
            { text: "🔎 Открыть предложение", url: hotOfferPublicUrlForBot(svc.id) },
          ]],
        },
      });
    }
  } catch (e) {
    console.error("[tg-bot] sendClientHotOffersPreview error:", e?.message || e);
    await ctx.reply("⚠️ Не удалось загрузить горящие предложения. Попробуйте позже.");
  }
}

/* ===================== MAIN MENU BUTTONS ===================== */

bot.hears(/🔍 Найти услугу/i, async (ctx) => {
  logUpdate(ctx, "hears Найти услугу");
  forceCloseEditWizard(ctx);
  resetServiceWizard(ctx);


  const maybeProvider = await ensureProviderRole(ctx);
  const maybeClient = maybeProvider ? null : await ensureClientRole(ctx);
  const linked = !!ctx.session?.linked;
  const role = maybeProvider || maybeClient || ctx.session?.role || null;

  if (!linked && !role) {
    await ctx.reply("📌 Чтобы искать и бронировать услуги, нужно привязать аккаунт по номеру телефона.");
    await askRole(ctx);
    return;
  }

  await ctx.reply(
    "🔥 <b>Что ищем?</b>\n\n" +
      "Выберите выгодное предложение 👇\n\n" +
      "💰 Обычно такие варианты дешевле рынка на 20–40%",
    {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: "🌴 Отказной тур (пакет)", switch_inline_query_current_chat: "#tour refused_tour" }],
          [{ text: "🧭 Авторский тур", switch_inline_query_current_chat: "#author" }],
          [{ text: "🏨 Отказной отель", switch_inline_query_current_chat: "#tour refused_hotel" }],
          [{ text: "✈️ Отказной авиабилет", switch_inline_query_current_chat: "#tour refused_flight" }],
          [{ text: "🎫 Билет / мероприятие", switch_inline_query_current_chat: "#tour refused_event_ticket" }],
        ],
      },
      disable_web_page_preview: true,
    }
  );

  await ctx.reply("💡 Нажмите кнопку, выберите карточку — бот отправит её в этот чат.");
});



bot.hears(/🔥 Горящие предложения/i, async (ctx) => {
  logUpdate(ctx, "hears Горящие предложения");
  forceCloseEditWizard(ctx);
  resetServiceWizard(ctx);

  const maybeProvider = await ensureProviderRole(ctx);
  const maybeClient = maybeProvider ? null : await ensureClientRole(ctx);
  const linked = !!ctx.session?.linked;
  const role = maybeProvider || maybeClient || ctx.session?.role || null;

  if (!linked && !role) {
    await ctx.reply("📌 Чтобы смотреть горящие предложения, нужно привязать аккаунт по номеру телефона.");
    await askRole(ctx);
    return;
  }

  await sendClientHotOffersPreview(ctx, 3);
});

bot.hears(/❤️ Избранное/i, async (ctx) => {
  logUpdate(ctx, "hears Избранное");
  await ctx.reply(
    "❤️ Избранное в боте пока в разработке.\n\nСейчас вы можете добавлять и смотреть избранное на сайте:\n" +
      `${SITE_URL}`
  );
});

bot.hears(/📄 (Мои брони|Бронирования)/i, async (ctx) => {
  logUpdate(ctx, "hears Бронирования");

  const maybeProvider = await ensureProviderRole(ctx);
  const linked = !!ctx.session?.linked;
  const role = maybeProvider || ctx.session?.role || null;

  if (!linked && !role) {
    await ctx.reply("📌 Чтобы показать ваши бронирования, нужно привязать аккаунт по номеру телефона.");
    await askRole(ctx);
    return;
  }

  try {
    await renderTelegramBookings(ctx, role === "provider" ? "provider" : "client", "active", 0);
  } catch (error) {
    console.error("[tg-bot] bookings list error:", error?.message || error);
    await ctx.reply("⚠️ Не удалось загрузить бронирования. Попробуйте позже.");
  }
});

bot.hears(/⭐ Мои отзывы/i, async (ctx) => {
  logUpdate(ctx, "hears Мои отзывы");
  const maybeProvider = await ensureProviderRole(ctx);
  const maybeClient = maybeProvider ? null : await ensureClientRole(ctx);
  const role = maybeProvider || maybeClient || ctx.session?.role || null;
  if (!ctx.session?.linked || !["provider", "client"].includes(role)) {
    await ctx.reply("📌 Чтобы показать отзывы, нужно привязать аккаунт по номеру телефона.");
    await askRole(ctx);
    return;
  }
  try {
    await renderTelegramReviews(ctx, role, "received", 0);
  } catch (error) {
    console.error("[tg-bot] reviews list error:", error?.message || error);
    await safeReply(ctx, "⚠️ Не удалось загрузить отзывы. Попробуйте позже.");
  }
});

bot.action(/^tgreview:list:(provider|client):(\d+)$/, async (ctx) => {
  try {
    const requestedRole = String(ctx.match[1]);
    const maybeProvider = await ensureProviderRole(ctx);
    const actualRole = maybeProvider || await ensureClientRole(ctx);
    if (requestedRole !== actualRole) return ctx.answerCbQuery("⛔ Недостаточно прав", { show_alert: true });
    await ctx.answerCbQuery();
    await renderTelegramReviews(ctx, actualRole, "received", Number(ctx.match[2]) || 0);
  } catch (error) {
    console.error("[tg-bot] reviews pagination error:", error?.message || error);
    try { await ctx.answerCbQuery("Не удалось загрузить отзывы", { show_alert: true }); } catch {}
  }
});

bot.action(/^tgreview:list:(provider|client):(received|given):(\d+)$/, async (ctx) => {
  try {
    const requestedRole = String(ctx.match[1]);
    const maybeProvider = await ensureProviderRole(ctx);
    const actualRole = maybeProvider || await ensureClientRole(ctx);
    if (requestedRole !== actualRole) return ctx.answerCbQuery("⛔ Недостаточно прав", { show_alert: true });
    await ctx.answerCbQuery();
    await renderTelegramReviews(ctx, actualRole, String(ctx.match[2]), Number(ctx.match[3]) || 0);
  } catch (error) {
    console.error("[tg-bot] reviews mode error:", error?.message || error);
    try { await ctx.answerCbQuery("Не удалось загрузить отзывы", { show_alert: true }); } catch {}
  }
});

bot.action(/^tgreview:respond:(provider|client):(\d+)$/, async (ctx) => {
  const role = await getOperationsRole(ctx);
  if (role !== String(ctx.match[1])) return ctx.answerCbQuery("⛔ Недостаточно прав", { show_alert: true });
  ctx.session.state = "review_response";
  ctx.session.reviewResponse = { reviewId: Number(ctx.match[2]), role };
  await ctx.answerCbQuery().catch(() => {});
  await safeReply(ctx, "Напишите публичный ответ на отзыв. Он будет виден рядом с отзывом. Не публикуйте телефоны и другие персональные данные.");
});

bot.action(/^tgreview:appeal:(provider|client):(\d+)$/, async (ctx) => {
  const role = await getOperationsRole(ctx);
  if (role !== String(ctx.match[1])) return ctx.answerCbQuery("⛔ Недостаточно прав", { show_alert: true });
  ctx.session.state = "support_message";
  ctx.session.supportDraft = { category: "review", reviewId: Number(ctx.match[2]) };
  await ctx.answerCbQuery().catch(() => {});
  await safeReply(ctx, `⚖️ Апелляция по отзыву #${ctx.match[2]}\n\nОпишите, какое правило нарушено и что нужно проверить. Отрицательная оценка сама по себе не является основанием для удаления.`);
});

bot.action(/^tgbook:(?:list|filter):(provider|client):(active|completed|cancelled)(?::(\d+))?$/, async (ctx) => {
  try {
    const role = String(ctx.match[1]);
    const actualRole = (await ensureProviderRole(ctx)) === "provider" ? "provider" : "client";
    if (role !== actualRole) return ctx.answerCbQuery("⛔ Недостаточно прав", { show_alert: true });
    await ctx.answerCbQuery();
    await renderTelegramBookings(ctx, role, String(ctx.match[2]), Number(ctx.match[3]) || 0);
  } catch (error) {
    console.error("[tg-bot] booking pagination error:", error?.message || error);
  }
});

bot.action(/^tgbook:open:(\d+)$/, async (ctx) => {
  try {
    const booking = await getTelegramBooking(Number(ctx.match[1]));
    if (!booking || !(await isTelegramBookingParticipant(ctx, booking))) {
      return ctx.answerCbQuery("⛔ Бронь недоступна", { show_alert: true });
    }
    await ctx.answerCbQuery();
    await safeReply(ctx, telegramBookingText(booking), { parse_mode: "HTML" });
  } catch (error) {
    console.error("[tg-bot] booking open error:", error?.message || error);
  }
});

bot.action(/^tgbook:(confirm|decline):(\d+)$/, async (ctx) => {
  const action = String(ctx.match[1]);
  const bookingId = Number(ctx.match[2]);
  try {
    const booking = await getTelegramBooking(bookingId);
    if (!booking || !(await isTelegramBookingParticipant(ctx, booking, "client"))) {
      return ctx.answerCbQuery("⛔ Бронь недоступна", { show_alert: true });
    }
    if (!["pending", "quoted"].includes(String(booking.status))) {
      return ctx.answerCbQuery("Статус брони уже изменился", { show_alert: true });
    }
    const nextStatus = action === "confirm" ? "awaiting_payment" : "cancelled";
    const updated = await pool.query(
      `UPDATE bookings SET status=$2,updated_at=NOW(),
              hold_until=CASE WHEN $2='awaiting_payment' THEN NOW() + INTERVAL '30 minutes' ELSE hold_until END
        WHERE id=$1 AND client_id=$3 AND status IN ('pending','quoted') RETURNING id`,
      [bookingId, nextStatus, booking.client_id]
    );
    if (!updated.rowCount) return ctx.answerCbQuery("Статус брони уже изменился", { show_alert: true });
    const notifier = require("../utils/telegram");
    if (action === "confirm") void notifier.notifyBookingAcceptedAwaitingPayment({ booking: { id: bookingId }, by: "requester", inBot: true });
    else void notifier.notifyCancelledByRequester({ booking: { id: bookingId } });
    const fresh = await getTelegramBooking(bookingId);
    await ctx.answerCbQuery(action === "confirm" ? "Бронь подтверждена" : "Бронь отклонена");
    try { await ctx.editMessageReplyMarkup({ inline_keyboard: [] }); } catch {}
    await safeReply(ctx, telegramBookingText(fresh), {
      parse_mode: "HTML",
      reply_markup: action === "confirm" ? { inline_keyboard: [[{
        text: "💳 Перейти к оплате",
        url: `${SITE_URL}/client/dashboard?tab=bookings&payment_booking=${bookingId}`,
      }]] } : undefined,
    });
  } catch (error) {
    console.error("[tg-bot] booking decision error:", error?.message || error);
    try { await ctx.answerCbQuery("Не удалось изменить бронь", { show_alert: true }); } catch {}
  }
});

bot.action(/^tgbook:rate:(\d+):([1-5])$/, async (ctx) => {
  const bookingId = Number(ctx.match[1]);
  const rating = Number(ctx.match[2]);
  try {
    const booking = await getTelegramBooking(bookingId);
    if (!booking || !(await isTelegramBookingParticipant(ctx, booking, "client"))) {
      return ctx.answerCbQuery("⛔ Бронь недоступна", { show_alert: true });
    }
    if (String(booking.status) !== "completed") {
      return ctx.answerCbQuery("Оценка доступна после завершения услуги", { show_alert: true });
    }
    const db = await pool.connect();
    let review;
    try {
      await db.query("BEGIN");
      await db.query(`SELECT pg_advisory_xact_lock($1)`, [bookingId]);
      const existing = await db.query(
        `SELECT id FROM reviews
          WHERE booking_id=$1 AND target_type='provider' AND author_role='client' AND author_id=$2
          LIMIT 1`,
        [bookingId, booking.client_id]
      );
      if (existing.rowCount) {
        await db.query("ROLLBACK");
        return ctx.answerCbQuery("Вы уже оценили эту бронь", { show_alert: true });
      }
      const inserted = await db.query(
        `INSERT INTO reviews(target_type,target_id,author_role,author_id,booking_id,rating,text)
         VALUES ('provider',$1,'client',$2,$3,$4,NULL)
         RETURNING id`,
        [booking.provider_id, booking.client_id, bookingId, rating]
      );
      review = inserted.rows[0];
      await db.query("COMMIT");
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
    if (!ctx.session) ctx.session = {};
    ctx.session.state = "booking_review_comment";
    ctx.session.bookingReview = { reviewId: review.id, bookingId };
    await ctx.answerCbQuery(`Оценка ${rating}/5 сохранена`);
    try { await ctx.editMessageReplyMarkup({ inline_keyboard: [] }); } catch {}
    await safeReply(ctx, `Спасибо за оценку ${rating}/5. Напишите короткий комментарий или отправьте «Пропустить».`);
  } catch (error) {
    console.error("[tg-bot] booking rating error:", error?.message || error);
    try { await ctx.answerCbQuery("Не удалось сохранить оценку", { show_alert: true }); } catch {}
  }
});

bot.action(/^tgbook:rate_client:(\d+):([1-5])$/, async (ctx) => {
  const bookingId = Number(ctx.match[1]);
  const rating = Number(ctx.match[2]);
  try {
    const booking = await getTelegramBooking(bookingId);
    if (!booking || !booking.client_id || !(await isTelegramBookingParticipant(ctx, booking, "provider"))) {
      return ctx.answerCbQuery("⛔ Бронь недоступна", { show_alert: true });
    }
    if (String(booking.status) !== "completed") {
      return ctx.answerCbQuery("Оценка доступна после завершения услуги", { show_alert: true });
    }
    const db = await pool.connect();
    let review;
    try {
      await db.query("BEGIN");
      await db.query(`SELECT pg_advisory_xact_lock($1)`, [bookingId]);
      const existing = await db.query(
        `SELECT id FROM reviews
          WHERE booking_id=$1 AND target_type='client' AND author_role='provider' AND author_id=$2
          LIMIT 1`,
        [bookingId, booking.provider_id]
      );
      if (existing.rowCount) {
        await db.query("ROLLBACK");
        return ctx.answerCbQuery("Вы уже оценили клиента по этой брони", { show_alert: true });
      }
      const inserted = await db.query(
        `INSERT INTO reviews(target_type,target_id,author_role,author_id,booking_id,rating,text)
         VALUES ('client',$1,'provider',$2,$3,$4,NULL)
         RETURNING id`,
        [booking.client_id, booking.provider_id, bookingId, rating]
      );
      review = inserted.rows[0];
      await db.query("COMMIT");
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
    if (!ctx.session) ctx.session = {};
    ctx.session.state = "booking_review_comment";
    ctx.session.bookingReview = { reviewId: review.id, bookingId, authorRole: "provider" };
    await ctx.answerCbQuery(`Оценка ${rating}/5 сохранена`);
    try { await ctx.editMessageReplyMarkup({ inline_keyboard: [] }); } catch {}
    await safeReply(ctx, `Спасибо за оценку ${rating}/5. Напишите короткий комментарий или отправьте «Пропустить».`);
  } catch (error) {
    console.error("[tg-bot] client rating error:", error?.message || error);
    try { await ctx.answerCbQuery("Не удалось сохранить оценку", { show_alert: true }); } catch {}
  }
});

bot.hears(/📨 (Мои заявки|Заявки)/i, async (ctx) => {
  logUpdate(ctx, "hears Заявки");

  const maybeProvider = await ensureProviderRole(ctx);
  const maybeClient = maybeProvider ? null : await ensureClientRole(ctx);
  const linked = !!ctx.session?.linked;
  const role = maybeProvider || maybeClient || ctx.session?.role || null;

  if (!linked && !role) {
    await ctx.reply("📌 Чтобы показать ваши заявки, нужно привязать аккаунт по номеру телефона.");
    await askRole(ctx);
    return;
  }

  try {
    await renderTelegramRequests(ctx, role === "provider" ? "provider" : "client", 0);
  } catch (e) {
    console.error("[tg-bot] requests list error:", e?.message || e);
    await ctx.reply("⚠️ Не удалось загрузить заявки. Попробуйте позже.");
  }
});

bot.action(/^reqlist:(provider|client):(\d+)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    const requestedRole = String(ctx.match[1]);
    const actualRole = (await ensureProviderRole(ctx)) === "provider" ? "provider" : "client";
    if (requestedRole !== actualRole) {
      await safeReply(ctx, "⛔ Этот список заявок вам недоступен.");
      return;
    }
    await renderTelegramRequests(ctx, actualRole, Number(ctx.match[2]) || 0);
  } catch (e) {
    console.error("[tg-bot] reqlist action error:", e?.message || e);
    await safeReply(ctx, "⚠️ Не удалось загрузить заявки.");
  }
});

bot.action(/^reqopen:(\d+)$/, ctx => openRequestThread(ctx, Number(ctx.match[1])));

async function openRequestThread(ctx, requestId) {
  try {

    if (!(await isRequestParticipant(ctx, requestId))) {
      if (ctx.callbackQuery) await ctx.answerCbQuery("⛔ Недостаточно прав", { show_alert: true });
      return;
    }
    const req = await getReqById(requestId);
    if (!req) {
      if (ctx.callbackQuery) await ctx.answerCbQuery("Заявка не найдена", { show_alert: true });
      return;
    }
    const providerSide = await isRequestOperatorChat(ctx, requestId);
    const clientName = [req.client_first_name, req.client_last_name].filter(Boolean).join(" ").trim();
    const lines = [
      `📨 <b>Заявка #${requestId}</b>`,
      `Статус: ${escapeHtml(statusLabelForManager(req.status || "new"))}`,
      `📦 ${escapeHtml(req.service_title || `Услуга #${req.service_id}`)}`,
      providerSide && clientName ? `👤 ${escapeHtml(clientName)}` : "",
      `🕒 ${escapeHtml(formatTashkentTime(req.updated_at || req.created_at) || "—")}`,
    ].filter(Boolean);
    const keyboard = providerSide
      ? [
          [
            { text: "✅ Принять", callback_data: `reqst:${requestId}:accepted` },
            ...(String(req.status) === "accepted" && !req.booking_id
              ? [{ text: "📄 Создать бронь", callback_data: `reqbook:${requestId}` }]
              : []),
          ],
          [{ text: "❌ Отклонить", callback_data: `reqst:${requestId}:rejected` }],
          [
            { text: "✍️ Ответить", callback_data: `reqreply:${requestId}` },
            { text: "📜 История", callback_data: `reqhist:${requestId}` },
          ],
        ]
      : [
          [
            { text: "💬 Дописать", callback_data: `reqadd:${requestId}` },
            { text: "📜 История", callback_data: `reqhist:${requestId}` },
          ],
        ];
    if (ctx.callbackQuery) await ctx.answerCbQuery();
    await safeReply(ctx, lines.join("\n"), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: keyboard },
    });
  } catch (e) {
    console.error("[tg-bot] reqopen action error:", e?.message || e);
    try { if (ctx.callbackQuery) await ctx.answerCbQuery("Ошибка", { show_alert: true }); } catch {}
  }
}

bot.hears(/^👤 (?:Мой профиль|Профиль)$/i, async (ctx) => {
  if (ctx.chat?.type !== "private") {
    await ctx.reply("👤 Откройте личный чат с ботом, чтобы посмотреть свой профиль.");
    return;
  }
  logUpdate(ctx, "hears Профиль");

  const maybeProvider = await ensureProviderRole(ctx);
  const linked = !!ctx.session?.linked;
  const role = maybeProvider || ctx.session?.role || null;

  if (!linked && !role) {
    await ctx.reply(
      "👤 Похоже, аккаунт ещё не привязан.\n\nДавайте привяжем по номеру телефона 👇"
    );
    await askRole(ctx);
    return;
  }

  if (role === "provider") {
    await replyProviderProfile(ctx, { pool, resolveProviderId: resolveProviderIdByTelegramChatId, siteUrl: SITE_URL });
    return;
  }

  // ✅ CLIENT: добавляем кнопку оферты + ссылку на оферту
  await ctx.reply(
    `👤 Профиль клиента можно изменить на сайте:\n\n${SITE_URL}`,
    {
      reply_markup: {
        inline_keyboard: [
          [{ text: "🌐 Открыть сайт", url: SITE_URL }],
          [{ text: "📄 Оферта (что я принял)", callback_data: "profile:offer" }],
          [{ text: "📄 Открыть оферту", url: "https://travella.uz/page/oferta" }],
        ],
      },
      disable_web_page_preview: true,
    }
  );
});

bot.hears(/🏢 Стать поставщиком/i, async (ctx) => {
  logUpdate(ctx, "hears Стать поставщиком");
  await ctx.reply(
    "🏢 Хотите стать поставщиком Travella?\n\nЗаполните форму на сайте и дождитесь модерации:\n" +
      `${SITE_URL}\n\nМы свяжемся с вами по указанным контактам.`
  );
});

/* ===================== PROVIDER MENU: МОИ УСЛУГИ ===================== */

bot.hears(/🧳 Мои услуги/i, async (ctx) => {
  logUpdate(ctx, "hears Мои услуги");
  forceCloseEditWizard(ctx);
  resetServiceWizard(ctx);


  const role = await ensureProviderRole(ctx);
  if (role !== "provider") {
    await ctx.reply(
      "🧳 «Мои услуги» доступны только поставщикам.\n\nЕсли хотите размещать туры/отели — зарегистрируйтесь как поставщик на сайте:\n" +
        `${SITE_URL}`
    );
    return;
  }

const counters = await fetchProviderServiceCounters(ctx);

await ctx.reply("🧳 Выберите действие:", {
  reply_markup: {
    inline_keyboard: [
      [{ text: "➕ Создать услугу", callback_data: "prov_services:create" }],
      [{ text: "📤 Выбрать мою услугу", switch_inline_query_current_chat: "#my refused_tour" }],
      [{ text: "📢 Актуальные", callback_data: "prov_services:list_cards" }],
      [{ text: `↩️ Нужны исправления${counters.corrections ? ` (${counters.corrections.waiting})` : ""}`, callback_data: "corr:list:0" }],
      [{ text: `📨 На повторной проверке${counters.corrections ? ` (${counters.corrections.returned})` : ""}`, callback_data: "corr:returned:0" }],
      [
        { text: pendingButtonLabel(counters.pending), callback_data: "pending:open" },
        { text: draftButtonLabel(counters.draft), callback_data: "drafts:open" },
      ],
      [
        { text: archiveButtonLabel(counters.archive), callback_data: "archive:open" },
        { text: trashButtonLabel(counters.trash), callback_data: "trash:open" },
      ],
      [{ text: "⬅️ Назад", callback_data: "prov_services:back" }],
    ],
  },
});
});


bot.hears("🗄 Архив", async (ctx) => {
  try {
    await renderArchive(ctx);
  } catch (e) {
    console.error("[bot] archive hears error:", e?.message || e);
    return ctx.reply("❌ Не удалось загрузить архив. Попробуйте позже.");
  }
});

bot.hears("🧺 Корзина", async (ctx) => {
  try {
    await renderTrash(ctx);
  } catch (e) {
    console.error("[bot] trash hears error:", e?.message || e);
    return ctx.reply("❌ Не удалось загрузить корзину. Попробуйте позже.");
  }
});

bot.hears("📝 Черновики", async (ctx) => {
  try {
    await renderDrafts(ctx);
  } catch (e) {
    console.error("[bot] drafts hears error:", e?.message || e);
    return ctx.reply("❌ Не удалось загрузить черновики. Попробуйте позже.");
  }
});

bot.hears("🕓 На модерации", async (ctx) => {
  try {
    await renderPending(ctx);
  } catch (e) {
    console.error("[bot] pending hears error:", e?.message || e);
    return ctx.reply("❌ Не удалось загрузить услуги на модерации. Попробуйте позже.");
  }
});

bot.action("drafts:open", async (ctx) => {
  try {
    await ctx.answerCbQuery();
    forceCloseEditWizard(ctx);
    await renderDrafts(ctx);
  } catch (e) {
    console.error("[tg-bot] drafts:open error:", e?.response?.data || e?.message || e);
    await safeReply(ctx, "⚠️ Не удалось загрузить черновики. Попробуйте позже.");
  }
});

bot.action("pending:open", async (ctx) => {
  try {
    await ctx.answerCbQuery();
    forceCloseEditWizard(ctx);
    await renderPending(ctx);
  } catch (e) {
    console.error("[tg-bot] pending:open error:", e?.response?.data || e?.message || e);
    await safeReply(ctx, "⚠️ Не удалось загрузить услуги на модерации. Попробуйте позже.");
  }
});

bot.action("profile:offer", async (ctx) => {
  try {
    await safeCb(ctx);

    const chatId = ctx.from?.id;
    if (!chatId) {
      await safeReply(ctx, "⚠️ Не удалось определить пользователя.");
      return;
    }

    if (!pool) {
      await safeReply(ctx, "⚠️ База данных недоступна. Попробуйте позже.");
      return;
    }

    // ⚠️ У тебя оферта хранится “на пользователя” (user_id = chatId)
    const r = await pool.query(
      `SELECT offer_version, accepted_at, source
         FROM user_offer_accepts
        WHERE user_role = 'client'
          AND user_id = $1
        ORDER BY accepted_at DESC
        LIMIT 1`,
      [Number(chatId)]
    );

    if (!r.rowCount) {
      await safeReply(
        ctx,
        "📄 Вы ещё не принимали оферту.\n\nОна будет предложена при первом открытии контактов.",
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "📄 Открыть оферту", url: "https://travella.uz/page/oferta" }],
            ],
          },
        }
      );
      return;
    }

    const row = r.rows[0];
    const acceptedAt = row.accepted_at
      ? new Date(row.accepted_at).toLocaleString("ru-RU", { timeZone: "Asia/Tashkent" })
      : "—";

    const acceptedVer = row.offer_version || "—";
    const nowVer = OFFER_VERSION || "—";
    const src = row.source ? String(row.source) : "—";

    await safeReply(
      ctx,
      "📄 <b>Оферта Travella</b>\n\n" +
      "ℹ️ <b>Оферта принимается один раз и действует для всех открытий контактов.</b>\n\n" +
        `✅ Принятая версия: <b>${acceptedVer}</b>\n` +
        `🕒 Дата принятия: <b>${acceptedAt}</b>\n` +
        `📌 Источник: <b>${src}</b>\n` +
        `📎 Текущая версия в боте: <b>${nowVer}</b>\n\n` +
        "👇 Открыть текст оферты:",
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: "📄 Открыть оферту", url: "https://travella.uz/page/oferta" }],
          ],
        },
      }
    );
  } catch (e) {
    console.error("[tg-bot] profile:offer error:", e?.message || e);
    try {
      await safeReply(ctx, "⚠️ Не удалось получить данные оферты. Попробуйте позже.");
    } catch {}
  }
});

bot.action("prov_services:back", async (ctx) => {
  try {
    await ctx.answerCbQuery();
    try {
      await ctx.editMessageReplyMarkup({ inline_keyboard: [] });
    } catch (_) {}

    const role = (await ensureProviderRole(ctx)) || ctx.session?.role || "client";
    await safeReply(ctx, "🏠 Главное меню:", getMainMenuKeyboard(role));
  } catch (e) {
    console.error("[tg-bot] prov_services:back error:", e?.response?.data || e);
  }
});

bot.action("prov_services:create", async (ctx) => {
  try {
    await ctx.answerCbQuery();
    await ctx.reply("➕ Ок! Давайте создадим новую услугу 👇");

    if (!ctx.session) ctx.session = {};
    // ✅ ВАЖНО: сбрасываем edit-wizard, чтобы создание НЕ перехватывалось редактированием
    ctx.session.editWiz = null;
    ctx.session.editDraft = null;
    ctx.session.editingServiceId = null;
    
    ctx.session.serviceDraft = { category: null, images: [] };
    ctx.session.wizardStack = [];
    ctx.session.state = "svc_create_choose_category";

    await ctx.reply("Выберите категорию отказной услуги:", {
      reply_markup: {
        inline_keyboard: [
          [{ text: "📷 Создать по скриншоту", callback_data: "booking:start" }],
          [{ text: "📍 Отказной тур", callback_data: "svc_new_cat:refused_tour" }],
          [{ text: "🧭 Авторский тур", callback_data: "svc_new_cat:author_tour" }],
          [{ text: "🏨 Отказной отель", callback_data: "svc_new_cat:refused_hotel" }],
          [{ text: "✈️ Отказной авиабилет", callback_data: "svc_new_cat:refused_flight" }],
          [{ text: "🎫 Отказной билет", callback_data: "svc_new_cat:refused_event_ticket" }],
          [{ text: "⬅️ Назад", callback_data: "prov_services:list" }],
        ],
      },
    });
  } catch (e) {
    console.error("[tg-bot] prov_services:create error:", e?.response?.data || e);
  }
});

bot.action("prov_services:list", async (ctx) => {
  await ctx.answerCbQuery();

  // 🔴 принудительно закрываем wizard
  forceCloseEditWizard(ctx);

  const counters = await fetchProviderServiceCounters(ctx);

  return ctx.telegram.sendMessage(
    ctx.chat.id,
    "🧳 Выберите действие:",
    {
      reply_markup: {
        inline_keyboard: [
          [{ text: "➕ Создать услугу", callback_data: "prov_services:create" }],
          [{ text: "📤 Выбрать мою услугу", switch_inline_query_current_chat: "#my refused_tour" }],
          [{ text: "📢 Актуальные", callback_data: "prov_services:list_cards" }],
      [{ text: `↩️ Нужны исправления${counters.corrections ? ` (${counters.corrections.waiting})` : ""}`, callback_data: "corr:list:0" }],
      [{ text: `📨 На повторной проверке${counters.corrections ? ` (${counters.corrections.returned})` : ""}`, callback_data: "corr:returned:0" }],
          [
            { text: pendingButtonLabel(counters.pending), callback_data: "pending:open" },
            { text: draftButtonLabel(counters.draft), callback_data: "drafts:open" },
          ],
          [
            { text: archiveButtonLabel(counters.archive), callback_data: "archive:open" },
            { text: trashButtonLabel(counters.trash), callback_data: "trash:open" },
          ],
          [{ text: "⬅️ Назад", callback_data: "prov_services:back" }],
        ],
      },
    }
  );
});

bot.action(/^prov_services:list_cards(?::more)?$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
        // 🔴 ВАЖНО: принудительно закрываем wizard редактирования
    forceCloseEditWizard(ctx);

    const role = await ensureProviderRole(ctx);
    if (role !== "provider") {
      await safeReply(ctx, "⚠️ Раздел доступен только поставщикам.", getMainMenuKeyboard("client"));
      return;
    }

    const actorId = getActorId(ctx);
    if (!actorId) {
      await safeReply(
        ctx,
        "⚠️ Не удалось определить пользователя. Откройте бота в ЛС и попробуйте ещё раз."
      );
      return;
    }

    await safeReply(ctx, "⏳ Загружаю ваши услуги...");
    const { data } = await axios.get(
        `/api/telegram/provider/${actorId}/services/all`
      );

    if (!data || !data.success || !Array.isArray(data.items)) {
      console.log("[tg-bot] provider services malformed:", data);
      await safeReply(ctx, "⚠️ Не удалось загрузить услуги. Попробуйте позже.");
      return;
    }

    if (!data.items.length) {
      await safeReply(
        ctx,
        "Пока нет опубликованных услуг.\n\nНажмите «➕ Создать услугу» или добавьте через кабинет.",
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "➕ Создать услугу", callback_data: "prov_services:create" }],
              [{ text: "🌐 Открыть кабинет", url: `${SITE_URL}/dashboard/services/marketplace?from=tg` }],
              [{ text: "⬅️ Назад", callback_data: "prov_services:back" }],
            ],
          },
        }
      );
      return;
    }

    const PAGE_SIZE = 5;
    await safeReply(
      ctx,
      `✅ Найдено услуг: ${data.items.length}.\nПоказываю первые ${PAGE_SIZE} (по ближайшей дате).`
    );
    const offset = Number(ctx.session?.cardsOffset || 0);
    
    const itemsSorted = [...data.items].sort((a, b) => {
      const da = getStartDateForSort(a);
      const db = getStartDateForSort(b);
      if (!da && !db) return 0;
      if (!da) return 1;
      if (!db) return -1;
      return da.getTime() - db.getTime();
    });
    const escapeHtml = (s) =>
      String(s ?? "")
       .replace(/&/g, "&amp;")
       .replace(/</g, "&lt;")
       .replace(/>/g, "&gt;")
       .replace(/"/g, "&quot;")
       .replace(/'/g, "&#39;");

    const pageItems = itemsSorted.slice(offset, offset + PAGE_SIZE);

    for (const svc of pageItems) {
      const category = svc.category || svc.type || "refused_tour";
      const details = parseDetailsAny(svc.details);

      const { photoUrl, serviceUrl } = buildServiceMessage(svc, category, "provider", { forceRefused: true });
      const additionalContact = ctx.chat?.type === "private" && String(category).startsWith("refused_")
        ? await getPublishedAdditionalContact(svc.id)
        : "";
      const msg = buildProviderCompactManageCardHtml(svc, category, details, additionalContact);
      const manageUrl = `${SITE_URL}/dashboard?from=tg&service=${svc.id}`;
      const detailsUrl = serviceUrl || buildServiceUrl(svc.id);

      const keyboard = {
        inline_keyboard: [
          ...(["refused_tour", "refused_hotel"].includes(svc.category) ? [[{ text: "👥 Попутчик", callback_data: `comp:open:${svc.id}` }, { text: "🎉 Гала-ужин", callback_data: `gala:open:${svc.id}` }]] : []),
          [
            { text: "✏️ Редактировать", callback_data: `svc_edit_start:${svc.id}` },
            { text: "⏳ Продлить", callback_data: `svc_extend:${svc.id}` },
          ],
          [
            { text: "⛔ Снять", callback_data: `svc_unpublish:${svc.id}` },
            { text: "🗄 Архивировать", callback_data: `svc_archive:${svc.id}` },
            { text: "🗑 Удалить", callback_data: `svc_delete:${svc.id}` },
          ],
          [{ text: "👁 Подробнее", url: detailsUrl }],
          [{ text: "🌐 Открыть в кабинете", url: manageUrl }],
        ],
      };

      if (photoUrl) {
        const photo = String(photoUrl).startsWith("tgfile:")
          ? String(photoUrl).replace(/^tgfile:/, "").trim()
          : photoUrl;
      
        await safeReplyWithPhoto(ctx, photo, msg, {
          parse_mode: "HTML",
          reply_markup: keyboard,
        });
      } else {
        await ctx.reply(msg, {
          parse_mode: "HTML",
          reply_markup: keyboard,
          disable_web_page_preview: true,
        });
      }
    }
    ctx.session.cardsOffset = offset + PAGE_SIZE;

    if (itemsSorted.length > ctx.session.cardsOffset) {
      await ctx.reply("⬇️ Показать ещё?", {
        reply_markup: {
          inline_keyboard: [
            [{ text: "⬇️ Показать ещё", callback_data: "prov_services:list_cards:more" }],
            [{ text: "⬅️ Назад", callback_data: "prov_services:back" }],
          ],
        },
      });
      return; // ⛔ важно: не показываем "Что делаем дальше?"
    } else {
      ctx.session.cardsOffset = 0;
    }

    await safeReply(ctx, "Что делаем дальше? 👇", {
      reply_markup: {
        inline_keyboard: [
          [{ text: "📋 Мои услуги", callback_data: "prov_services:list" }],
          [{ text: "➕ Создать услугу", callback_data: "prov_services:create" }],
          [{ text: "⬅️ Назад", callback_data: "prov_services:back" }],
        ],
      },
    });
  } catch (e) {
    console.error(
      "[tg-bot] provider services error:",
      e?.response?.data || e?.message || e
    );
    await safeReply(ctx, "⚠️ Не удалось загрузить услуги. Попробуйте позже.");
  }
});

/* ===================== SERVICE ACTION BUTTONS ===================== */

bot.action(/^svc_extend:(\d+)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery("⏳ Продлеваю…");
    const serviceId = Number(ctx.match[1]);
    const actorId = getActorId(ctx);

    await axios.post(
      `/api/telegram/provider/${actorId}/services/${serviceId}/extend7`
    );

    await safeReply(ctx, "✅ Услуга продлена на 7 дней.");
  } catch (e) {
    console.error("[tg-bot] svc_extend error:", e?.response?.data || e);
    await safeReply(ctx, "⚠️ Не удалось продлить услугу.");
  }
});

bot.hears(/^отказ\s*бот[\s,!:]+(?:(?:дай(?:\s+мне)?|покажи(?:\s+мне)?)\s+(?:все\s+)?мои\s+актуальные\s+услуги|сними\s+(?:мою\s+)?№?\s*(\d+)(?:\s*[-–—]\s*(?:ю\s+)?)?\s*(?:актуальную\s+)?услугу)[.!?\s]*$/iu, async (ctx) => {
  if (ctx.chat?.type !== "private" || ctx.chat.id !== ctx.from?.id) {
    await ctx.reply("Откройте личный чат с ботом, чтобы управлять своими услугами.");
    return;
  }

  const listCommand = "ОТКАЗБОТ дай мне все мои актуальные услуги";
  try {
    if (await ensureProviderRole(ctx) !== "provider") {
      await ctx.reply("Команда доступна поставщикам с привязанным аккаунтом.");
      return;
    }

    const position = ctx.match[1] ? Number(ctx.match[1]) : null;
    const snapshot = ctx.session.actualServiceCommandIds;
    const serviceId = position === null ? null : snapshot?.[position - 1];
    if (position !== null && !serviceId) {
      await ctx.reply(`Сначала запросите список или проверьте номер услуги:\n${listCommand}`);
      return;
    }

    const { data } = await axios.get(`/api/telegram/provider/${ctx.from.id}/services/all`);
    if (!data?.success || !Array.isArray(data.items)) throw new Error("Invalid provider service list");
    const items = data.items;
    const serviceLabel = (service) =>
      `#R${service.id} · ${String(getServiceDisplayTitle(service) || service.title || "Услуга").replace(/\s+/g, " ").trim().slice(0, 150)}`;

    if (position !== null) {
      const service = items.find((item) => Number(item.id) === serviceId);
      if (!service) {
        await ctx.reply(`Этой услуги уже нет среди актуальных. Запросите новый список:\n${listCommand}`);
        return;
      }
      await ctx.reply(`Снять с публикации услугу №${position}?\n${serviceLabel(service)}`, {
        reply_markup: { inline_keyboard: [[
          { text: "Снять с публикации", callback_data: `svc_unpublish:${serviceId}` },
        ]] },
      });
      return;
    }

    ctx.session.actualServiceCommandIds = [];
    if (!items.length) {
      await ctx.reply("У вас нет актуальных опубликованных услуг.");
      return;
    }

    const lines = items.map((service, index) => `${index + 1}. ${serviceLabel(service)}`);
    for (let offset = 0; offset < lines.length; offset += 20) {
      await ctx.reply([offset === 0 ? `Ваши актуальные услуги (${lines.length}):` : "Продолжение списка:", ...lines.slice(offset, offset + 20)].join("\n"));
    }
    ctx.session.actualServiceCommandIds = items.map((service) => Number(service.id));
    await ctx.reply("Чтобы снять услугу, отправьте: ОТКАЗБОТ сними мою 1-актуальную услугу. Замените 1 на номер из списка.");
  } catch (error) {
    console.error("[tg-bot] actual services command failed:", error?.message || error);
    await ctx.reply("Не удалось загрузить актуальные услуги. Попробуйте ещё раз.");
  }
});

bot.action(/^svc_unpublish:(\d+)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery("⛔ Снимаю…");
    const serviceId = Number(ctx.match[1]);
    const actorId = getActorId(ctx);

    await axios.post(
      `/api/telegram/provider/${actorId}/services/${serviceId}/unpublish`
    );

    await safeReply(ctx, "⛔ Услуга снята с публикации.");

    await replyUnpaidPublicationReminder(ctx, serviceId);
  } catch (e) {
    console.error("[tg-bot] svc_unpublish error:", e?.response?.data || e);
    await safeReply(ctx, "⚠️ Не удалось снять услугу.");
  }
});


bot.action(/^svc_restore_archive:(\d+)(?::[a-f0-9]{12})?$/, async (ctx) => {
  try {
    await ctx.answerCbQuery("♻️ Возвращаю…");
    const serviceId = Number(ctx.match[1]);
    const actorId = getActorId(ctx);

    if(ctx.chat?.type!=="private")return safeReply(ctx,"Откройте личный чат с ботом.");
    const {data}=await axios.post(`/api/telegram/provider/${actorId}/services/${serviceId}/restore-archive`,{expected_edit_version:ctx.state.serviceActionVersion});
    const service=data?.service;
    await safeReply(ctx,service?.status === "published" ? "♻️ Услуга восстановлена в опубликованные. Срок актуальности — 7 дней." : "♻️ Услуга восстановлена. Если остались замечания, продолжите в «Нужны исправления». Иначе откройте «Черновики» и отправьте на проверку.",{reply_markup:{inline_keyboard:[[{text:"Мои услуги",callback_data:"prov_services:list"}]]}});
  } catch (e) {
    console.error("[tg-bot] svc_restore_archive error:", e?.response?.data || e);
    await safeReply(ctx, "⚠️ Не удалось вернуть услугу в активные.");
  }
});

bot.action(/^svc_archive:(\d+)$/, async (ctx) => {
  await ctx.answerCbQuery();
  if(ctx.chat?.type!=="private")return safeReply(ctx,"Откройте личный чат с ботом.");
  const serviceId=Number(ctx.match[1]),actorId=getActorId(ctx);
  try {
    const {data}=await axios.get(`/api/telegram/provider/${actorId}/services/${serviceId}`);
    const service=data?.service;if(!service)throw new Error("not found");
    await safeReply(ctx,`🗄 Отправить услугу #${serviceId} в архив?\n${String(service.title||"").slice(0,150)}\n\nОна исчезнет из активных списков. Данные сохранятся, и услугу можно будет восстановить из архива.`,{reply_markup:{inline_keyboard:[[{text:"🗄 Да, в архив",callback_data:`svc_archive_confirm:${serviceId}:${serviceButtonVersion(service)}`}],[{text:"Отмена — в меню услуг",callback_data:"prov_services:list"}]]}});
  }catch{await safeReply(ctx,"Не удалось открыть услугу. Обновите список.");}
});

bot.action(/^svc_archive_confirm:(\d+)(?::[a-f0-9]{12})?$/, async (ctx) => {
  await ctx.answerCbQuery("Архивирую…");
  if(ctx.chat?.type!=="private")return safeReply(ctx,"Откройте личный чат с ботом.");
  const serviceId=Number(ctx.match[1]),actorId=getActorId(ctx);
  try {
    const {data}=await axios.post(`/api/telegram/provider/${actorId}/services/${serviceId}/archive`,{expected_edit_version:ctx.state.serviceActionVersion});
    await safeReply(ctx,`🗄 Услуга #${serviceId} архивирована. Данные сохранены.`,{reply_markup:{inline_keyboard:[[{text:"♻️ Восстановить услугу",callback_data:`svc_restore_archive:${serviceId}:${serviceButtonVersion(data.service)}`}],[{text:"🗄 Открыть архив",callback_data:"archive:open"}],[{text:"Мои услуги",callback_data:"prov_services:list"}]]}});
  }catch{await safeReply(ctx,"⚠️ Не удалось архивировать услугу. Обновите список и попробуйте снова.");}
});

/* ===================== УДАЛЕНИЕ УСЛУГИ ИЗ "МОИ КАРТОЧКИ" ===================== */

bot.action(/^svc_delete:(\d+)$/, async (ctx) => {
  try {
    const serviceId = ctx.match[1];
    await ctx.answerCbQuery();

    // гасим кнопки на исходной карточке, чтобы не было повторных кликов
    try {
      await ctx.editMessageReplyMarkup({ inline_keyboard: [] });
    } catch {}

    await ctx.reply(
      `🗑 <b>Удалить услугу #${serviceId}?</b>\n\nУслуга будет скрыта из всех списков и попадёт в корзину.`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [
              { text: "↩️ Отмена", callback_data: "prov_services:list" },
              { text: "🗑 Удалить", callback_data: `svc_delete_confirm:${serviceId}` },
            ],
            [{ text: "📢 Актуальные", callback_data: "prov_services:list_cards" }],
          ],
        },
      }
    );
  } catch (e) {
    console.error("[bot] svc_delete error:", e?.message || e);
    return ctx.reply("❌ Не удалось открыть подтверждение удаления.");
  }
});

// Подтверждение в боте

bot.action(/^svc_delete_confirm:(\d+)$/, async (ctx) => {
  try {
    const serviceId = ctx.match[1];
    await ctx.answerCbQuery("Удаляю...");

    // гасим кнопки confirm-сообщения
    try {
      await ctx.editMessageReplyMarkup({ inline_keyboard: [] });
    } catch {}

    const actorId = getActorId(ctx);

    const r = await axios.post(
      `/api/telegram/provider/${actorId}/services/${serviceId}/delete`
    );

    if (r?.data?.success === true) {
      await ctx.reply(
        `✅ Услуга <code>#${serviceId}</code> удалена.\n\nОна перемещена в корзину.`,
        {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [
              [
                { text: "🧺 Открыть корзину", callback_data: "trash:open" },
                { text: "📢 Актуальные", callback_data: "prov_services:list_cards" },
              ],
              [{ text: "📋 Мои услуги", callback_data: "prov_services:list" }],
            ],
          },
        }
      );
      return;
    }

    return ctx.reply(`❌ Не удалось удалить услугу <code>#${serviceId}</code>.`, {
      parse_mode: "HTML",
    });
  } catch (e) {
    const data = e?.response?.data || {};
    const code = e?.response?.status;

    console.error("[bot] svc_delete_confirm error:", data || e?.message || e);

    if (code === 404 || data?.error === "SERVICE_NOT_FOUND") {
      return ctx.reply("⚠️ Услуга уже не найдена.");
    }

    if (code === 409 || data?.error === "ALREADY_DELETED") {
      return ctx.reply("⚠️ Услуга уже удалена.", {
        reply_markup: {
          inline_keyboard: [[{ text: "🧺 Открыть корзину", callback_data: "trash:open" }]],
        },
      });
    }

    if (
      code === 403 ||
      data?.error === "FORBIDDEN" ||
      data?.error === "PROVIDER_NOT_FOUND"
    ) {
      return ctx.reply("⛔ Нет доступа к этой услуге.");
    }

    return ctx.reply("❌ Ошибка при удалении услуги.");
  }
});



// ❌ Purge (confirm screen)
bot.action(/^svc_purge:(\d+)$/, async (ctx) => {
  const serviceId = ctx.match[1];
  await ctx.answerCbQuery();

  // ✅ гасим кнопки на панели выбора (restore/purge), чтобы не нажали 2 раза
  try {
    await ctx.editMessageReplyMarkup({ inline_keyboard: [] });
  } catch {}

  return ctx.reply(
    `❌ <b>Удалить навсегда услугу</b> <code>#${serviceId}</code>?\n\nЭто действие нельзя отменить.`,
    {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [
            { text: "↩️ Отмена", callback_data: "noop:0" },
            { text: "❌ Удалить навсегда", callback_data: `svc_purge_confirm:${serviceId}` },
          ],
        ],
      },
    }
  );
});


bot.action(/^archive:open$/, async (ctx) => {
  await ctx.answerCbQuery();
  try {
    await renderArchive(ctx);
  } catch (e) {
    console.error("[bot] archive:open error:", e?.message || e);
    return ctx.reply("❌ Не удалось обновить архив.");
  }
});

bot.action(/^archive:item:(\d+)$/, async (ctx) => {
  await ctx.answerCbQuery();
  const serviceId = Number(ctx.match[1]);

  const chatId = ctx.update?.callback_query?.message?.chat?.id;
  const items = ARCHIVE_ITEMS_BY_CHAT.get(String(chatId)) || [];
  let svc = items.find((x) => Number(x.id) === serviceId);

  if (!svc) {
    try {
      const actorId = getActorId(ctx);
      const { data } = await axios.get(`/api/telegram/provider/${actorId}/services/archive`);
      const freshItems = data?.services || data?.items || [];
      if (Array.isArray(freshItems)) {
        ARCHIVE_ITEMS_BY_CHAT.set(String(chatId), freshItems);
        svc = freshItems.find((x) => Number(x.id) === serviceId);
      }
    } catch (e) {
      console.error("[bot] archive:item refetch error:", e?.response?.data || e?.message || e);
    }
  }

  const reply_markup = {
    inline_keyboard: [
      [
        { text: "♻️ Восстановить услугу", callback_data: `svc_current:${serviceId}` },
        { text: "⏳ Продлить 7 дней", callback_data: `svc_extend:${serviceId}` },
      ],
      [
        { text: "✏️ Редактировать", callback_data: `svc_edit_start:${serviceId}` },
        { text: "🗑 Удалить", callback_data: `svc_delete:${serviceId}` },
      ],
      [{ text: "⬅️ Назад в архив", callback_data: "archive:open" }],
    ],
  };

  try {
    if (!svc) {
      await ctx.reply(
        `🗄 <b>Архивная услуга</b> <code>#R${serviceId}</code>\n\nНе удалось загрузить подробности, но действия доступны ниже.`,
        { parse_mode: "HTML", reply_markup, disable_web_page_preview: true }
      );
      return;
    }

    const category = svc.category || svc.type || "refused_tour";
    const built = buildServiceMessage(svc, category, "provider", { forceRefused: true });
    const introHtml = buildArchiveItemIntroHtml(svc, serviceId);
    const msg = `${introHtml}\n\n${built.text}`;

    try {
      await ctx.editMessageReplyMarkup({ inline_keyboard: [] });
    } catch {}

    if (built.photoUrl) {
      const photo = String(built.photoUrl).startsWith("tgfile:")
        ? String(built.photoUrl).replace(/^tgfile:/, "").trim()
        : built.photoUrl;

      await safeReplyWithPhoto(ctx, photo, msg, {
        parse_mode: "HTML",
        reply_markup,
      });
      return;
    }

    await ctx.reply(msg, {
      parse_mode: "HTML",
      reply_markup,
      disable_web_page_preview: true,
    });
  } catch (e) {
    console.error("[bot] archive:item render error:", e?.response?.data || e?.message || e);
    await ctx.reply(
      `🗄 <b>Архивная услуга</b> <code>#R${serviceId}</code>\n\nЧто сделать?`,
      { parse_mode: "HTML", reply_markup, disable_web_page_preview: true }
    );
  }
});

bot.action(/^trash:open$/, async (ctx) => {
  await ctx.answerCbQuery();
  try {
    await renderTrash(ctx);
  } catch (e) {
    console.error("[bot] trash:open error:", e?.message || e);
    return ctx.reply("❌ Не удалось обновить корзину.");
  }
});

bot.action(/^trash:item:(\d+)$/, async (ctx) => {
  await ctx.answerCbQuery();
  const serviceId = Number(ctx.match[1]);

  const chatId = ctx.update?.callback_query?.message?.chat?.id;
  const items = TRASH_ITEMS_BY_CHAT.get(String(chatId)) || [];
  const s = items.find((x) => Number(x.id) === serviceId);

  const text = s
    ? buildTrashItemText(s)
    : (`🧺 <b>Выбрана услуга</b>\n\n🧾 <b>ID:</b> <code>#${serviceId}</code>\n\nЧто сделать?`);

  const reply_markup = {
    inline_keyboard: [
      [
        { text: "♻️ Восстановить", callback_data: `trash:restore:${serviceId}` },
        { text: "❌ Удалить навсегда", callback_data: `trash:purge:${serviceId}` },
      ],
      [{ text: "⬅️ Назад", callback_data: "trash:open" }],
    ],
  };

  try {
    await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup });
  } catch (e) {
    console.error("[bot] trash:item edit error:", e?.message || e);
  }
});

bot.action(/^trash:restore:(\d+)$/, async (ctx) => {
  try {
    const serviceId = ctx.match[1];
    await ctx.answerCbQuery("Восстанавливаю...");

    try {
      await ctx.editMessageReplyMarkup({ inline_keyboard: [] });
    } catch {}

    const actorId = getActorId(ctx);
    const r = await axios.post(
      `/api/telegram/provider/${actorId}/services/${serviceId}/restore`
    );

    if (r?.data?.success === true || r?.data?.ok === true) {
      await ctx.reply(`♻️ Услуга <code>#${serviceId}</code> восстановлена.`, {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [
              { text: "🧺 Обновить корзину", callback_data: "trash:open" },
              { text: "📢 Актуальные", callback_data: "prov_services:list_cards" },
            ],
          ],
        },
      });

      await renderTrash(ctx);
      return;
    }

    if (
      (r?.data?.success === false && r?.data?.error === "NOT_DELETED") ||
      (r?.data?.ok === false && r?.data?.reason === "NOT_IN_TRASH")
    ) {
      await ctx.reply(`⚠️ Услуга <code>#${serviceId}</code> уже не в корзине.`, {
        parse_mode: "HTML",
      });
      await renderTrash(ctx);
      return;
    }

    await ctx.reply(`❌ Не удалось восстановить услугу <code>#${serviceId}</code>.`, {
      parse_mode: "HTML",
    });
    return renderTrash(ctx);
  } catch (e) {
    const data = e?.response?.data || {};
    const code = e?.response?.status;

    console.error("[bot] trash:restore error:", data || e?.message || e);

    if (code === 404 || data?.error === "SERVICE_NOT_FOUND") {
      await ctx.reply("⚠️ Услуга не найдена.");
      return renderTrash(ctx);
    }

    if (code === 409 || data?.error === "NOT_DELETED") {
      await ctx.reply("⚠️ Услуга уже восстановлена.");
      return renderTrash(ctx);
    }

    if (
      code === 403 ||
      data?.error === "FORBIDDEN" ||
      data?.error === "PROVIDER_NOT_FOUND"
    ) {
      await ctx.reply("⛔ Нет доступа к этой услуге.");
      return renderTrash(ctx);
    }

    await ctx.reply("❌ Ошибка при восстановлении услуги.");
    return renderTrash(ctx);
  }
});

bot.action(/^trash:purge:(\d+)$/, async (ctx) => {
  await ctx.answerCbQuery();
  const serviceId = ctx.match[1];

  const text =
    `❌ <b>Удалить навсегда услугу</b> <code>#${serviceId}</code>?\n\n` +
    `Это действие нельзя отменить.`;

  const reply_markup = {
    inline_keyboard: [
      [
        { text: "↩️ Отмена", callback_data: `trash:item:${serviceId}` },
        { text: "❌ Удалить навсегда", callback_data: `trash:purge_confirm:${serviceId}` },
      ],
      [{ text: "⬅️ В корзину", callback_data: "trash:open" }],
    ],
  };

  try {
    await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup });
  } catch (e) {
    console.error("[bot] trash:purge confirm screen error:", e?.message || e);
  }
});

bot.action(/^trash:purge_confirm:(\d+)$/, async (ctx) => {
  try {
    const serviceId = ctx.match[1];
    await ctx.answerCbQuery("Удаляю навсегда...");

    try {
      await ctx.editMessageReplyMarkup({ inline_keyboard: [] });
    } catch {}

    const actorId = getActorId(ctx);
    const r = await axios.delete(
      `/api/telegram/provider/${actorId}/services/${serviceId}/purge`
    );

    if (r?.data?.success === true || r?.data?.ok === true) {
      await ctx.reply(`🔥 Услуга <code>#${serviceId}</code> удалена навсегда.`, {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [[{ text: "🧺 Обновить корзину", callback_data: "trash:open" }]],
        },
      });

      await renderTrash(ctx);
      return;
    }

    if (
      (r?.data?.success === false && r?.data?.error === "NOT_IN_TRASH") ||
      (r?.data?.ok === false && r?.data?.reason === "NOT_IN_TRASH")
    ) {
      await ctx.reply("⚠️ Услуга уже не находится в корзине.");
      await renderTrash(ctx);
      return;
    }

    await ctx.reply(`❌ Не удалось удалить навсегда <code>#${serviceId}</code>.`, {
      parse_mode: "HTML",
    });
    return renderTrash(ctx);
  } catch (e) {
    const data = e?.response?.data || {};
    const code = e?.response?.status;

    console.error("[bot] trash:purge_confirm error:", data || e?.message || e);

    if (code === 404 || data?.error === "SERVICE_NOT_FOUND") {
      await ctx.reply("⚠️ Услуга не найдена.");
      return renderTrash(ctx);
    }

    if (code === 409 || data?.error === "NOT_IN_TRASH") {
      await ctx.reply("⚠️ Услуга не находится в корзине.");
      return renderTrash(ctx);
    }

    if (code === 409 || data?.error === "FK_CONSTRAINT") {
      await ctx.reply("⚠️ Нельзя удалить навсегда: услуга связана с другими данными.");
      return renderTrash(ctx);
    }

    if (
      code === 403 ||
      data?.error === "FORBIDDEN" ||
      data?.error === "PROVIDER_NOT_FOUND"
    ) {
      await ctx.reply("⛔ Нет доступа к этой услуге.");
      return renderTrash(ctx);
    }

    await ctx.reply("❌ Ошибка при полном удалении услуги.");
    return renderTrash(ctx);
  }
});


// noop (если ещё нет)
bot.action(/^noop:\d+$/, async (ctx) => {
  await ctx.answerCbQuery();
});


/* ===================== PERSISTENT DRAFT ACTIONS ===================== */

bot.action("tg_draft:continue", async (ctx) => {
  try {
    await safeCb(ctx);

    const row = await getActiveProviderServiceDraft(ctx);
    if (!row) {
      await safeReply(ctx, "ℹ️ Активный черновик не найден. Можно начать новую услугу.", {
        reply_markup: {
          inline_keyboard: [
            [{ text: "➕ Создать услугу", callback_data: "prov_services:create" }],
            [{ text: "📋 Мои услуги", callback_data: "prov_services:list" }],
          ],
        },
      });
      return;
    }

    hydrateProviderDraftSession(ctx, row);

    const state = String(ctx.session?.state || "");
    if (state === "svc_create_choose_category" || !ctx.session?.serviceDraft?.category) {
      await safeReply(ctx, "▶️ Продолжаем черновик. Выберите категорию отказной услуги:", {
        reply_markup: {
          inline_keyboard: [
            [{ text: "📍 Отказной тур", callback_data: "svc_new_cat:refused_tour" }],
            [{ text: "🧭 Авторский тур", callback_data: "svc_new_cat:author_tour" }],
            [{ text: "🏨 Отказной отель", callback_data: "svc_new_cat:refused_hotel" }],
            [{ text: "✈️ Отказной авиабилет", callback_data: "svc_new_cat:refused_flight" }],
            [{ text: "🎫 Отказной билет", callback_data: "svc_new_cat:refused_event_ticket" }],
            [{ text: "⬅️ Назад", callback_data: "prov_services:list" }],
          ],
        },
      });
      return;
    }

    await safeReply(ctx, "▶️ Продолжаем сохранённый черновик.");
    await promptWizardState(ctx, state);
  } catch (e) {
    console.error("[tg-bot] tg_draft:continue error:", e?.message || e);
    await safeReply(ctx, "⚠️ Не удалось открыть черновик. Попробуйте начать создание заново.");
  }
});

bot.action("tg_draft:delete", async (ctx) => {
  try {
    await safeCb(ctx);
    await clearProviderServiceDraft(ctx);
    resetServiceWizard(ctx);
    if (!ctx.session) ctx.session = {};
    ctx.session.__draftRestoreOffered = false;

    await safeReply(ctx, "🗑 Черновик удалён.", {
      reply_markup: {
        inline_keyboard: [
          [{ text: "➕ Создать услугу", callback_data: "prov_services:create" }],
          [{ text: "📋 Мои услуги", callback_data: "prov_services:list" }],
        ],
      },
    });
  } catch (e) {
    console.error("[tg-bot] tg_draft:delete error:", e?.message || e);
    await safeReply(ctx, "⚠️ Не удалось удалить черновик.");
  }
});

/* ===================== WIZARD: CANCEL/BACK ===================== */

bot.action("svc_wiz:cancel", async (ctx) => {
  try {
    await ctx.answerCbQuery();
    await clearProviderServiceDraft(ctx);
    resetServiceWizard(ctx);
    await safeReply(ctx, "❌ Создание услуги отменено.", {
      reply_markup: {
        inline_keyboard: [
          [{ text: "📋 Мои услуги", callback_data: "prov_services:list" }],
          [{ text: "➕ Создать услугу", callback_data: "prov_services:create" }],
          [{ text: "⬅️ Назад", callback_data: "prov_services:back" }],
        ],
      },
    });
  } catch (e) {
    console.error("[tg-bot] svc_wiz:cancel error:", e?.response?.data || e);
  }
});


bot.action("svc_wiz:back", async (ctx) => {
  try {
    await ctx.answerCbQuery();

    const cur = ctx.session?.state || null;
    if (!cur || !isWizardStep(cur)) return;

    if (String(cur).startsWith("author_day_")) {
      const localBackMap = {
        author_day_date: "svc_author_program_days",
        author_day_route: "author_day_date",
        author_day_title: "author_day_route",
        author_day_items: "author_day_title",
      };

      const prevLocal = localBackMap[String(cur)] || "svc_author_program_days";

      if (cur === "author_day_date") {
        delete ctx.session.serviceDraft?._programDayDate;
        delete ctx.session.serviceDraft?._programDayRoute;
        delete ctx.session.serviceDraft?._programDayTitle;
      } else if (cur === "author_day_route") {
        delete ctx.session.serviceDraft?._programDayRoute;
        delete ctx.session.serviceDraft?._programDayTitle;
      } else if (cur === "author_day_title") {
        delete ctx.session.serviceDraft?._programDayTitle;
      }

      ctx.session.state = prevLocal;
      await promptWizardState(ctx, prevLocal);
      await persistProviderCreateWizard(ctx);
      return;
    }

    if (cur === "author_included_custom") {
      ctx.session.state = "svc_author_included";
      await promptWizardState(ctx, "svc_author_included");
      await persistProviderCreateWizard(ctx);
      return;
    }

    if (cur === "author_excluded_custom") {
      ctx.session.state = "svc_author_not_included";
      await promptWizardState(ctx, "svc_author_not_included");
      await persistProviderCreateWizard(ctx);
      return;
    }

    const stack = ctx.session?.wizardStack || [];
    const prev = stack.length ? stack.pop() : null;

    if (!prev) {
      resetServiceWizard(ctx);
      await safeReply(ctx, "⬅️ Возвращаюсь в меню.", {
        reply_markup: {
          inline_keyboard: [
            [{ text: "📋 Мои услуги", callback_data: "prov_services:list" }],
            [{ text: "➕ Создать услугу", callback_data: "prov_services:create" }],
            [{ text: "⬅️ Назад", callback_data: "prov_services:back" }],
          ],
        },
      });
      return;
    }

    ctx.session.state = prev;
    await promptWizardState(ctx, prev);
    await persistProviderCreateWizard(ctx);
  } catch (e) {
    console.error("[tg-bot] svc_wiz:back error:", e?.response?.data || e);
  }
});


// ✈️ Тип перелёта для отказного авиабилета.
bot.action(/^svc_flight_type:(one_way|round_trip)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    if (!ctx.session) ctx.session = {};
    const draft = ctx.session.serviceDraft || {};
    ctx.session.serviceDraft = draft;

    const type = ctx.match?.[1] === "round_trip" ? "round_trip" : "one_way";
    draft.flightType = type;
    draft.oneWay = type !== "round_trip";
    if (type !== "round_trip") draft.returnFlightDate = null;

    pushWizardState(ctx, "svc_create_flight_type");
    ctx.session.state = "svc_create_flight_departure";
    await promptWizardState(ctx, "svc_create_flight_departure");
    await persistProviderCreateWizard(ctx);
  } catch (e) {
    console.error("[tg-bot] svc_flight_type error:", e?.response?.data || e);
  }
});

// ✈️ Тип перелёта при редактировании отказного авиабилета.
bot.action(/^svc_edit_flight_type:(one_way|round_trip)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    if (!ctx.session) ctx.session = {};
    const draft = ctx.session.serviceDraft || {};
    ctx.session.serviceDraft = draft;

    const type = ctx.match?.[1] === "round_trip" ? "round_trip" : "one_way";
    draft.flightType = type;
    draft.oneWay = type !== "round_trip";
    if (type !== "round_trip") {
      draft.returnFlightDate = "";
      draft.returnDate = "";
      draft.endFlightDate = "";
      draft.endDate = "";
    }

    ctx.session.wizardStack = Array.isArray(ctx.session.wizardStack) ? ctx.session.wizardStack : [];
    ctx.session.wizardStack.push("svc_edit_flight_type");
    ctx.session.editWiz = ctx.session.editWiz || {};
    ctx.session.editWiz.step = "svc_edit_flight_departure";
    ctx.session.state = "svc_edit_flight_departure";
    await promptEditState(ctx, "svc_edit_flight_departure");
  } catch (e) {
    console.error("[tg-bot] svc_edit_flight_type error:", e?.response?.data || e);
  }
});



// 🌍 Быстрый выбор страны при создании отказного тура/отеля.
bot.action(/^svc_country_pick:(.+)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    if (!ctx.session) ctx.session = {};
    const draft = ctx.session.serviceDraft || {};
    ctx.session.serviceDraft = draft;
    const raw = String(ctx.match?.[1] || "");
    const state = ctx.session.state === "svc_hotel_country" ? "svc_hotel_country" : "svc_create_tour_country";

    if (raw === "custom") {
      ctx.session.state = state;
      await safeReply(ctx, "✍️ Введите свою страну.", wizNavKeyboard());
      return;
    }

    const picked = optionValueByIndex("destinationCountry", raw);
    if (!picked) {
      await safeReply(ctx, "⚠️ Вариант страны устарел. Выберите страну ещё раз.", countryChoiceKeyboard("create"));
      return;
    }
    draft.country = picked;
    pushWizardState(ctx, state);
    ctx.session.state = state === "svc_hotel_country" ? "svc_hotel_city" : "svc_create_tour_from";
    await promptWizardState(ctx, ctx.session.state);
    await persistProviderCreateWizard(ctx);
  } catch (e) {
    console.error("[tg-bot] svc_country_pick error:", e?.response?.data || e);
  }
});

// 🌍 Быстрый выбор страны при редактировании отказного тура/отеля.
bot.action(/^svc_edit_country_pick:(.+)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    if (!ctx.session) ctx.session = {};
    const draft = ctx.session.serviceDraft || {};
    ctx.session.serviceDraft = draft;
    const raw = String(ctx.match?.[1] || "");
    const state = ctx.session.state === "svc_edit_hotel_country" ? "svc_edit_hotel_country" : "svc_edit_tour_country";

    if (raw === "custom") {
      ctx.session.state = state;
      ctx.session.editWiz = ctx.session.editWiz || {};
      ctx.session.editWiz.step = state;
      await safeReply(ctx, "✍️ Введите свою страну.", editWizNavKeyboard());
      return;
    }

    const picked = optionValueByIndex("destinationCountry", raw);
    if (!picked) {
      await safeReply(ctx, "⚠️ Вариант страны устарел. Выберите страну ещё раз.", countryChoiceKeyboard("edit"));
      return;
    }
    draft.country = picked;
    ctx.session.editWiz = ctx.session.editWiz || {};
    const next = state === "svc_edit_hotel_country" ? "svc_edit_hotel_city" : "svc_edit_tour_from";
    ctx.session.editWiz.step = next;
    ctx.session.state = next;
    await promptEditState(ctx, next);
  } catch (e) {
    console.error("[tg-bot] svc_edit_country_pick error:", e?.response?.data || e);
  }
});

// 🛫 Быстрый выбор города вылета при создании отказного тура/авиабилета.
bot.action(/^svc_departure_city:(tour|flight):(.+)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    if (!ctx.session) ctx.session = {};
    const draft = ctx.session.serviceDraft || {};
    ctx.session.serviceDraft = draft;
    const flow = ctx.match?.[1] === "flight" ? "flight" : "tour";
    const raw = String(ctx.match?.[2] || "");
    const state = "svc_create_tour_from";

    if (raw === "custom") {
      ctx.session.state = state;
      await safeReply(ctx, "✍️ Введите свой город вылета.", wizNavKeyboard());
      return;
    }

    const picked = optionValueByIndex("departureCity", raw);
    if (!picked) {
      await safeReply(ctx, "⚠️ Вариант города устарел. Выберите город вылета ещё раз.", departureCityChoiceKeyboard("create", flow));
      return;
    }
    draft.fromCity = picked;
    pushWizardState(ctx, state);
    ctx.session.state = "svc_create_tour_to";
    await promptWizardState(ctx, ctx.session.state);
    await persistProviderCreateWizard(ctx);
  } catch (e) {
    console.error("[tg-bot] svc_departure_city error:", e?.response?.data || e);
  }
});

// 🛫 Быстрый выбор города вылета при редактировании отказного тура/авиабилета.
bot.action(/^svc_edit_departure_city:(tour|flight):(.+)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    if (!ctx.session) ctx.session = {};
    const draft = ctx.session.serviceDraft || {};
    ctx.session.serviceDraft = draft;
    const flow = ctx.match?.[1] === "flight" ? "flight" : "tour";
    const raw = String(ctx.match?.[2] || "");
    const state = flow === "flight" ? "svc_edit_flight_from" : "svc_edit_tour_from";

    if (raw === "custom") {
      ctx.session.state = state;
      ctx.session.editWiz = ctx.session.editWiz || {};
      ctx.session.editWiz.step = state;
      await safeReply(ctx, "✍️ Введите свой город вылета.", editWizNavKeyboard());
      return;
    }

    const picked = optionValueByIndex("departureCity", raw);
    if (!picked) {
      await safeReply(ctx, "⚠️ Вариант города устарел. Выберите город вылета ещё раз.", departureCityChoiceKeyboard("edit", flow));
      return;
    }
    draft.fromCity = picked;
    ctx.session.editWiz = ctx.session.editWiz || {};
    const next = flow === "flight" ? "svc_edit_flight_to" : "svc_edit_tour_to";
    ctx.session.editWiz.step = next;
    ctx.session.state = next;
    await promptEditState(ctx, next);
  } catch (e) {
    console.error("[tg-bot] svc_edit_departure_city error:", e?.response?.data || e);
  }
});

// 🛏 Быстрый выбор размещения при создании отказного тура/отеля.
bot.action(/^svc_accommodation:(tour|hotel):(SGL|DBL|TRPL|QDRPL|QDPL|custom)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    if (!ctx.session) ctx.session = {};
    const draft = ctx.session.serviceDraft || {};
    ctx.session.serviceDraft = draft;

    const flow = ctx.match?.[1] === "hotel" ? "hotel" : "tour";
    const value = String(ctx.match?.[2] || "");
    const state = flow === "hotel" ? "svc_hotel_accommodation" : "svc_create_tour_accommodation";

    if (value === "custom") {
      ctx.session.state = state;
      await safeReply(
        ctx,
        "✍️ Введите свой вариант размещения.\nНапример: DBL+CHD, 2ADL+2CHD, DBL+EB.",
        wizNavKeyboard()
      );
      return;
    }

    draft.accommodation = normalizeAccommodationInput(value);
    pushWizardState(ctx, state);
    ctx.session.state = flow === "hotel" ? "svc_hotel_food" : "svc_create_tour_roomcat";
    await promptWizardState(ctx, ctx.session.state);
    await persistProviderCreateWizard(ctx);
  } catch (e) {
    console.error("[tg-bot] svc_accommodation error:", e?.response?.data || e);
  }
});

// 🛏 Быстрый выбор размещения при редактировании отказного тура/отеля.
bot.action(/^svc_edit_accommodation:(tour|hotel):(SGL|DBL|TRPL|QDRPL|QDPL|custom)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    if (!ctx.session) ctx.session = {};
    const draft = ctx.session.serviceDraft || {};
    ctx.session.serviceDraft = draft;

    const flow = ctx.match?.[1] === "hotel" ? "hotel" : "tour";
    const value = String(ctx.match?.[2] || "");
    const state = flow === "hotel" ? "svc_edit_hotel_accommodation" : "svc_edit_tour_accommodation";

    if (value === "custom") {
      ctx.session.state = state;
      ctx.session.editWiz = ctx.session.editWiz || {};
      ctx.session.editWiz.step = state;
      await safeReply(
        ctx,
        "✍️ Введите свой вариант размещения.\nНапример: DBL+CHD, 2ADL+2CHD, DBL+EB.",
        editWizNavKeyboard()
      );
      return;
    }

    draft.accommodation = normalizeAccommodationInput(value);
    ctx.session.editWiz = ctx.session.editWiz || {};
    const next = flow === "hotel" ? "svc_edit_hotel_food" : "svc_edit_tour_roomcat";
    ctx.session.editWiz.step = next;
    ctx.session.state = next;
    await promptEditState(ctx, next);
  } catch (e) {
    console.error("[tg-bot] svc_edit_accommodation error:", e?.response?.data || e);
  }
});


// 🍽 Быстрый выбор питания при создании отказного тура/отеля.
bot.action(/^svc_meal:(tour|hotel):(RO|BB|HB|FB|AI|UAI|custom)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    if (!ctx.session) ctx.session = {};
    const draft = ctx.session.serviceDraft || {};
    ctx.session.serviceDraft = draft;

    const flow = ctx.match?.[1] === "hotel" ? "hotel" : "tour";
    const value = String(ctx.match?.[2] || "");
    const state = flow === "hotel" ? "svc_hotel_food" : "svc_create_tour_food";

    if (value === "custom") {
      ctx.session.state = state;
      await safeReply(ctx, "✍️ Введите свой вариант питания.\nНапример: FB + напитки, BB + ужин, без питания.", wizNavKeyboard());
      return;
    }

    draft.food = normalizeMealInput(value);
    pushWizardState(ctx, state);
    ctx.session.state = flow === "hotel" ? "svc_hotel_halal" : "svc_create_tour_transfer";
    await promptWizardState(ctx, ctx.session.state);
    await persistProviderCreateWizard(ctx);
  } catch (e) {
    console.error("[tg-bot] svc_meal error:", e?.response?.data || e);
  }
});

// 🍽 Быстрый выбор питания при редактировании отказного тура/отеля.
bot.action(/^svc_edit_meal:(tour|hotel):(RO|BB|HB|FB|AI|UAI|custom)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    if (!ctx.session) ctx.session = {};
    const draft = ctx.session.serviceDraft || {};
    ctx.session.serviceDraft = draft;

    const flow = ctx.match?.[1] === "hotel" ? "hotel" : "tour";
    const value = String(ctx.match?.[2] || "");
    const state = flow === "hotel" ? "svc_edit_hotel_food" : "svc_edit_tour_food";

    if (value === "custom") {
      ctx.session.state = state;
      ctx.session.editWiz = ctx.session.editWiz || {};
      ctx.session.editWiz.step = state;
      await safeReply(ctx, "✍️ Введите свой вариант питания.\nНапример: FB + напитки, BB + ужин, без питания.", editWizNavKeyboard());
      return;
    }

    draft.food = normalizeMealInput(value);
    ctx.session.editWiz = ctx.session.editWiz || {};
    const next = flow === "hotel" ? "svc_edit_hotel_halal" : "svc_edit_tour_transfer";
    ctx.session.editWiz.step = next;
    ctx.session.state = next;
    await promptEditState(ctx, next);
  } catch (e) {
    console.error("[tg-bot] svc_edit_meal error:", e?.response?.data || e);
  }
});

// ⭐️ Быстрый выбор категории номера при создании отказного тура/отеля.
bot.action(/^svc_roomcat:(tour|hotel):(.+)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    if (!ctx.session) ctx.session = {};
    const draft = ctx.session.serviceDraft || {};
    ctx.session.serviceDraft = draft;

    const flow = ctx.match?.[1] === "hotel" ? "hotel" : "tour";
    const raw = String(ctx.match?.[2] || "");
    const state = flow === "hotel" ? "svc_hotel_roomcat" : "svc_create_tour_roomcat";

    if (raw === "custom") {
      ctx.session.state = state;
      await safeReply(ctx, "✍️ Введите свою категорию номера.\nНапример: Deluxe Sea View, DBL+EXB, Family Suite.", wizNavKeyboard());
      return;
    }

    draft.roomCategory = decodeURIComponent(raw);
    pushWizardState(ctx, state);
    ctx.session.state = flow === "hotel" ? "svc_hotel_accommodation" : "svc_create_tour_food";
    await promptWizardState(ctx, ctx.session.state);
    await persistProviderCreateWizard(ctx);
  } catch (e) {
    console.error("[tg-bot] svc_roomcat error:", e?.response?.data || e);
  }
});

// ⭐️ Быстрый выбор категории номера при редактировании отказного тура/отеля.
bot.action(/^svc_edit_roomcat:(tour|hotel):(.+)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    if (!ctx.session) ctx.session = {};
    const draft = ctx.session.serviceDraft || {};
    ctx.session.serviceDraft = draft;

    const flow = ctx.match?.[1] === "hotel" ? "hotel" : "tour";
    const raw = String(ctx.match?.[2] || "");
    const state = flow === "hotel" ? "svc_edit_hotel_roomcat" : "svc_edit_tour_roomcat";

    if (raw === "custom") {
      ctx.session.state = state;
      ctx.session.editWiz = ctx.session.editWiz || {};
      ctx.session.editWiz.step = state;
      await safeReply(ctx, "✍️ Введите свою категорию номера.\nНапример: Deluxe Sea View, DBL+EXB, Family Suite.", editWizNavKeyboard());
      return;
    }

    draft.roomCategory = decodeURIComponent(raw);
    ctx.session.editWiz = ctx.session.editWiz || {};
    const next = flow === "hotel" ? "svc_edit_hotel_accommodation" : "svc_edit_tour_food";
    ctx.session.editWiz.step = next;
    ctx.session.state = next;
    await promptEditState(ctx, next);
  } catch (e) {
    console.error("[tg-bot] svc_edit_roomcat error:", e?.response?.data || e);
  }
});

// 🚗 Быстрый выбор трансфера отеля при создании.
bot.action(/^svc_hotel_transfer_pick:(individual|group|none|custom)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    if (!ctx.session) ctx.session = {};
    const draft = ctx.session.serviceDraft || {};
    ctx.session.serviceDraft = draft;
    const value = String(ctx.match?.[1] || "");

    if (value === "custom") {
      ctx.session.state = "svc_hotel_transfer";
      await safeReply(ctx, "✍️ Введите свой вариант трансфера.\nНапример: аэропорт-отель-аэропорт, шаттл, без трансфера.", wizNavKeyboard());
      return;
    }

    const found = HOTEL_TRANSFER_OPTIONS.find((x) => x.code === value);
    draft.transfer = found ? found.label : value;
    pushWizardState(ctx, "svc_hotel_transfer");
    ctx.session.state = "svc_hotel_changeable";
    await promptWizardState(ctx, "svc_hotel_changeable");
    await persistProviderCreateWizard(ctx);
  } catch (e) {
    console.error("[tg-bot] svc_hotel_transfer_pick error:", e?.response?.data || e);
  }
});

// 🚗 Быстрый выбор трансфера отеля при редактировании.
bot.action(/^svc_edit_hotel_transfer_pick:(individual|group|none|custom)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    if (!ctx.session) ctx.session = {};
    const draft = ctx.session.serviceDraft || {};
    ctx.session.serviceDraft = draft;
    const value = String(ctx.match?.[1] || "");

    if (value === "custom") {
      ctx.session.state = "svc_edit_hotel_transfer";
      ctx.session.editWiz = ctx.session.editWiz || {};
      ctx.session.editWiz.step = "svc_edit_hotel_transfer";
      await safeReply(ctx, "✍️ Введите свой вариант трансфера.\nНапример: аэропорт-отель-аэропорт, шаттл, без трансфера.", editWizNavKeyboard());
      return;
    }

    const found = HOTEL_TRANSFER_OPTIONS.find((x) => x.code === value);
    draft.transfer = found ? found.label : value;
    ctx.session.editWiz = ctx.session.editWiz || {};
    ctx.session.editWiz.step = "svc_edit_hotel_changeable";
    ctx.session.state = "svc_edit_hotel_changeable";
    await promptEditState(ctx, "svc_edit_hotel_changeable");
  } catch (e) {
    console.error("[tg-bot] svc_edit_hotel_transfer_pick error:", e?.response?.data || e);
  }
});

// 🛫 Быстрый выбор авиакомпании при создании.
bot.action(/^svc_airline_pick:(HY|HH|C6|TK|FZ|G9|LO|KC|custom)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    if (!ctx.session) ctx.session = {};
    const draft = ctx.session.serviceDraft || {};
    ctx.session.serviceDraft = draft;

    const value = String(ctx.match?.[1] || "");
    if (value === "custom") {
      ctx.session.state = "svc_create_flight_airline";
      await safeReply(ctx, "✍️ Введите авиакомпанию.\nНапример: FlyDubai, Air Arabia, Turkish Airlines.", wizNavKeyboard());
      return;
    }

    draft.airline = airlineValueFromCode(value);
    pushWizardState(ctx, "svc_create_flight_airline");
    ctx.session.state = "svc_create_flight_details";
    await promptWizardState(ctx, "svc_create_flight_details");
    await persistProviderCreateWizard(ctx);
  } catch (e) {
    console.error("[tg-bot] svc_airline_pick error:", e?.response?.data || e);
  }
});

// 🛫 Быстрый выбор авиакомпании при редактировании.
bot.action(/^svc_edit_airline_pick:(HY|HH|C6|TK|FZ|G9|LO|KC|custom)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    if (!ctx.session) ctx.session = {};
    const draft = ctx.session.serviceDraft || {};
    ctx.session.serviceDraft = draft;

    const value = String(ctx.match?.[1] || "");
    if (value === "custom") {
      ctx.session.state = "svc_edit_flight_airline";
      ctx.session.editWiz = ctx.session.editWiz || {};
      ctx.session.editWiz.step = "svc_edit_flight_airline";
      await safeReply(ctx, "✍️ Введите авиакомпанию.\nНапример: FlyDubai, Air Arabia, Turkish Airlines.", editWizNavKeyboard());
      return;
    }

    draft.airline = airlineValueFromCode(value);
    ctx.session.editWiz = ctx.session.editWiz || {};
    ctx.session.editWiz.step = "svc_edit_flight_details";
    ctx.session.state = "svc_edit_flight_details";
    await promptEditState(ctx, "svc_edit_flight_details");
  } catch (e) {
    console.error("[tg-bot] svc_edit_airline_pick error:", e?.response?.data || e);
  }
});

// ⏭ Пропустить шаг при СОЗДАНИИ услуги.
// Важно: пропуск разрешён только для опциональных полей.
bot.action("svc_wiz:skip", async (ctx) => {
  try {
    await ctx.answerCbQuery();

    const state = String(ctx.session?.state || "");
    const draft = ctx.session?.serviceDraft;
    if (!state || !draft) {
      await safeReply(ctx, "⚠️ Нечего пропускать. Начните создание услуги заново.");
      return;
    }

    const category = String(draft.category || "");
    const isEditFlow = !!ctx.session?.editingServiceId || !!draft?.id;

    const order = getServiceWizardOrder(category, state);
    const nextByEngine = () => getNextWizardStep(category, state, draft);

    // Какие шаги можно пропустить: теперь берём из Travella Wizard Engine v2.

    // При создании часть шагов обязательная.
    // При редактировании кнопка «Пропустить» означает «оставить сохранённое значение»
    // и всегда должна переводить на следующий шаг.
    if (!isEditFlow && !isOptionalWizardStep(state)) {
      await safeReply(ctx, "⚠️ Этот шаг обязателен — его нельзя пропустить.", wizNavKeyboard());
      return;
    }

    // Спец-логика для создания: пропуск записывает дефолт/пустое значение.
    // В режиме редактирования ничего не очищаем — сохраняем текущее значение из услуги.
    if (!isEditFlow) {
      if (state === "author_day_date") {
        draft._programDayDate = "";
      }
      if (state === "author_day_route") {
        draft._programDayRoute = "";
      }
      if (state === "author_day_title") {
        draft._programDayTitle = "";
      }
      if (state === "svc_author_not_included") {
        draft.notIncluded = [];
      }

      if (state === "svc_create_grossPrice") {
        draft.grossPrice = null;
      }
      if (state === "svc_create_expiration") {
        draft.expiration = null;
      }
      if (state === "svc_create_additional_contact") {
        delete draft.additionalContact;
      }
      if (state === "svc_create_flight_type") {
        draft.flightType = "one_way";
        draft.oneWay = true;
        draft.returnFlightDate = null;
      }
      if (state === "svc_create_flight_departure") {
        draft.departureFlightDate = null;
      }
      if (state === "svc_create_flight_return") {
        draft.returnFlightDate = null;
      }
      if (state === "svc_create_flight_details") {
        draft.flightDetails = null;
      }
    }

    // Иногда пользователи нажимают кнопку «Пропустить» под старым сообщением,
    // когда ctx.session.state уже успел измениться. Чтобы не получать
    // «Уже нечего пропускать», делаем явные переходы для optional-шагов.
    const forcedNext =
      state === "author_day_date"
        ? "author_day_route"
        : state === "author_day_route"
          ? "author_day_title"
          : state === "author_day_title"
            ? "author_day_items"
            : null;

    const nextState = forcedNext || nextByEngine();

    // Если пропускаем фото — финализируем.
    // В создании очищаем фото, в редактировании оставляем уже сохранённые фото.
    if (state === "svc_create_photo") {
      if (isEditFlow) {
        await finishEditWizard(ctx);
      } else {
        draft.images = [];
        draft.telegramPhotoFileId = null;
        await finishCreateServiceFromWizard(ctx);
      }
      return;
    }

    if (!nextState) {
      await safeReply(ctx, "⚠️ Уже нечего пропускать на этом шаге.");
      return;
    }

    pushWizardState(ctx, state);
    ctx.session.state = nextState;
    await promptWizardState(ctx, nextState);
    if (!isEditFlow) {
      await persistProviderCreateWizard(ctx);
    }
  } catch (e) {
    console.error("[tg-bot] svc_wiz:skip error:", e?.response?.data || e);
    await safeReply(ctx, "⚠️ Ошибка при пропуске. Попробуйте ещё раз.");
  }
});

/* ===================== CREATE: choose category ===================== */

bot.action(
  /^svc_new_cat:(refused_tour|author_tour|refused_hotel|refused_flight|refused_ticket|refused_event_ticket)$/,
  async (ctx) => {
    try {
      await ctx.answerCbQuery();
      const category = ctx.match[1];

      if (!ctx.session) ctx.session = {};
      if (!ctx.session.serviceDraft) ctx.session.serviceDraft = {};
      ctx.session.serviceDraft.category = category;

      await trackProviderFunnelFromBot(ctx, "wizard_started", {
        category,
        step: "choose_category",
      });

      // ✅ Разрешаем создание через бот только для: tour, hotel, flight
      if (
        category !== "refused_tour" &&
        category !== "author_tour" &&
        category !== "refused_hotel" &&
        category !== "refused_flight" &&
        category !== "refused_ticket" &&
        category !== "refused_event_ticket"
      ) {
        await ctx.reply(
          "⚠️ Создание через бот доступно для отказного тура, авторского тура, отеля, авиабилета и билета на мероприятие.\n\n" +
            "Для остальных категорий используйте личный кабинет:\n" +
            `${SITE_URL}`
        );
        resetServiceWizard(ctx);
        return;
      }

      // старт мастера (очищаем историю шагов)
      ctx.session.wizardStack = [];

      // author_tour — отдельный поток без обязательного отеля/рейса/proof
      if (category === "author_tour") {
        ctx.session.state = "svc_author_title";
        await promptWizardState(ctx, "svc_author_title");
        await persistProviderCreateWizard(ctx);
        return;
      }

      // Wizard Engine v2: all refused categories start from the first contract step.
      ctx.session.state = "svc_create_title";
      await promptWizardState(ctx, "svc_create_title");
      await persistProviderCreateWizard(ctx);
    } catch (e) {
      console.error("[tg-bot] svc_new_cat action error:", e);
    }
  }
);


/* ===================== QUICK REQUEST ===================== */

bot.action(/^request:(\d+)$/, async (ctx) => {
  try {
    const serviceId = Number(ctx.match[1]);
    if (!ctx.session) ctx.session = {};
    ctx.session.pendingRequestServiceId = serviceId;
    ctx.session.pendingRequestSource = "inline";
    ctx.session.state = "awaiting_request_message";

    await ctx.answerCbQuery();

    await safeReply(
      ctx,
      "📩 *Быстрый запрос*\n\nНапишите сообщение по услуге:\n• пожелания\n• даты\n• количество человек\n\n" +
        "Если контактный номер отличается от Telegram — добавьте его в сообщение.",
      { parse_mode: "Markdown" }
    );
  } catch (e) {
    console.error("[tg-bot] request action error:", e);
  }
});

bot.action(/^op:(\d+):([1-3])$/, async (ctx) => {
  try {
    const serviceId = Number(ctx.match[1]);
    const operatorIndex = Number(ctx.match[2]);
    if (!Number.isFinite(serviceId) || serviceId <= 0) {
      await ctx.answerCbQuery("Некорректная услуга", { show_alert: true });
      return;
    }
    await notifySelectedContactOperator(ctx, serviceId, operatorIndex);
  } catch (e) {
    console.error("[tg-bot] operator contact action error:", e?.response?.data || e?.message || e);
    try { await ctx.answerCbQuery("Ошибка. Попробуйте ещё раз", { show_alert: true }); } catch {}
  }
});

/* ===================== REQUEST STATUS (manager buttons) ===================== */
bot.action(/^reqbook:(\d+)$/, async (ctx) => {
  try {
    const requestId = Number(ctx.match[1]);
    if (!(await isRequestOperatorChat(ctx, requestId))) {
      return ctx.answerCbQuery("⛔ Недостаточно прав", { show_alert: true });
    }
    const request = await getReqById(requestId);
    if (!request || String(request.status) !== "accepted" || request.booking_id) {
      return ctx.answerCbQuery(request?.booking_id ? "Бронь уже создана" : "Сначала примите заявку", { show_alert: true });
    }
    if (!ctx.session) ctx.session = {};
    ctx.session.state = "quick_booking_date";
    ctx.session.quickBooking = { requestId };
    await ctx.answerCbQuery();
    await safeReply(ctx,
      `📄 <b>Новая бронь по заявке #${requestId}</b>\n\nШаг 1 из 3. Укажите дату услуги: <code>ДД.ММ.ГГГГ</code>.`,
      { parse_mode: "HTML" });
  } catch (error) {
    console.error("[tg-bot] quick booking start error:", error?.message || error);
    try { await ctx.answerCbQuery("Не удалось начать создание брони", { show_alert: true }); } catch {}
  }
});

bot.action(/^reqst:(\d+):(new|accepted|booked|rejected)$/, async (ctx) => {
  try {
    const requestId = Number(ctx.match[1]);

    if (!(await isRequestOperatorChat(ctx, requestId))) {
      await ctx.answerCbQuery("⛔ Недостаточно прав", { show_alert: true });
      return;
    }

    const status = String(ctx.match[2]);
    const statusLabel = statusLabelForManager(status);

    const ok = await updateReqStatus(requestId, status);
    if (!ok) {
      await ctx.answerCbQuery("⚠️ Не удалось обновить статус", { show_alert: true });
      return;
    }

    await ctx.answerCbQuery(statusLabel);

    // 🔁 Обновляем текст сообщения (показываем новый статус)
    try {
      const currentText = ctx.update.callback_query.message.text;
      const updatedText = replaceStatusLine(currentText, statusLabel);
      await ctx.editMessageText(updatedText, { parse_mode: "Markdown" });
    } catch (_) {}

    // ❌ Убираем кнопки, чтобы не нажимали повторно
    try {
      await ctx.editMessageReplyMarkup({ inline_keyboard: [] });
    } catch (_) {}

    const req = await getReqById(requestId);
    if (req?.client_tg_id) {
      try {
        await sendRequestNotice(req.service_id, requestId,
          Number(req.client_tg_id),
          `📨 Статус заявки #${requestId} изменён\n\n` +
            `📦 ${req.service_title || `Услуга #${req.service_id}`}\n` +
            `${statusLabel}`,
          {
            reply_markup: {
              inline_keyboard: [[
                { text: "Открыть заявку", callback_data: `reqopen:${requestId}` },
                { text: "Дописать", callback_data: `reqadd:${requestId}` },
              ]],
            },
          }
        );
      } catch (notifyError) {
        console.error("[tg-bot] request status client notify error:", notifyError?.message || notifyError);
      }
    }

    if (status === "accepted") {
      await safeReply(ctx, `Заявка #${requestId} принята. Теперь можно оформить реальную бронь.`, {
        reply_markup: { inline_keyboard: [[{
          text: "📄 Создать бронь",
          callback_data: `reqbook:${requestId}`,
        }]] },
      });
    }
  } catch (e) {
    console.error("[tg-bot] reqst action error:", e);
    try {
      await ctx.answerCbQuery("Ошибка", { show_alert: true });
    } catch {}
  }
});

bot.action(/^reqreply:(\d+)$/, async (ctx) => {
  try {
    const requestId = Number(ctx.match[1]);

    if (!(await isRequestOperatorChat(ctx, requestId))) {
      await ctx.answerCbQuery("⛔ Недостаточно прав", { show_alert: true });
      return;
    }

    if (!ctx.session) ctx.session = {};
    ctx.session.state = "awaiting_operator_reply";
    ctx.session.operatorReplyRequestId = requestId;

    await ctx.answerCbQuery("✍️ Напишите ответ текстом");

    await ctx.reply(
      `✍️ Ответ по заявке #${requestId}\n\n` +
      `Отправьте одним сообщением текст, который нужно переслать клиенту.`
    );
  } catch (e) {
    console.error("[tg-bot] reqreply action error:", e?.message || e);
    try { await ctx.answerCbQuery("Ошибка", { show_alert: true }); } catch {}
  }
});

bot.action(/^reqadd:(\d+)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();

    const requestId = Number(ctx.match[1]);
    if (!requestId) {
      await safeReply(ctx, "⚠️ Некорректный ID заявки.");
      return;
    }

    const req = await getReqById(requestId);
    if (!req) {
      await safeReply(ctx, "⚠️ Заявка не найдена (или БД недоступна).");
      return;
    }

    if (String(req.client_tg_id) !== String(ctx.from?.id || "")) {
      await safeReply(ctx, "⛔ Дополнять заявку может только отправивший её клиент.");
      return;
    }

    if (!ctx.session) ctx.session = {};
    ctx.session.state = "awaiting_request_add";
    ctx.session.activeRequestId = requestId;
    ctx.session.pendingAddRequestId = null;

    await safeReply(
      ctx,
      `💬 Дополнение к заявке #${requestId}\n\nНапишите сообщение — я отправлю владельцу услуги.`
    );
  } catch (e) {
    console.error("[tg-bot] reqadd action error:", e?.message || e);
    try { await ctx.answerCbQuery("Ошибка", { show_alert: true }); } catch {}
  }
});

bot.action(/^reqhist:(\d+)$/, async (ctx) => {
  try {
    const requestId = Number(ctx.match[1]);

    if (!(await isRequestParticipant(ctx, requestId))) {
      await ctx.answerCbQuery("⛔ Недостаточно прав", { show_alert: true });
      return;
    }

    const req = await getReqById(requestId);
    if (!req) {
      await ctx.answerCbQuery("Заявка не найдена", { show_alert: true });
      return;
    }

    const msgs = await getReqMessages(requestId, 30);

    const header =
      `📜 *История по заявке #${requestId}*\n` +
      `Услуга ID: *${escapeMarkdown(String(req.service_id))}*\n` +
      `Статус: ${statusLabelForManager(req.status || "new")}\n`;

    if (!msgs.length) {
      await ctx.answerCbQuery();
      await ctx.reply(header + "\n\n(сообщений пока нет)", { parse_mode: "Markdown" });
      return;
    }

    const lines = msgs.map((m) => {
      const role =
      m.sender_role === "operator" ? "🏢 Поставщик" :
      m.sender_role === "manager" ? "🧑‍💼 Менеджер" :
      "👤 Клиент";
      const when = formatTashkentTime(m.created_at);
      const txt = escapeMarkdown(String(m.text || ""));
      const whenLine = when ? `_${escapeMarkdown(when)}_` : "";
      return `*${role}* ${whenLine}\n${txt}`;
    });

    let body = lines.join("\n\n");
    const maxLen = 3500;
    if (body.length > maxLen) body = body.slice(body.length - maxLen);

    await ctx.answerCbQuery();
    await ctx.reply(header + "\n\n" + body, { parse_mode: "Markdown" });
  } catch (e) {
    console.error("[tg-bot] reqhist action error:", e?.message || e);
    try { await ctx.answerCbQuery("Ошибка", { show_alert: true }); } catch {}
  }
});

/* ===================== FLIGHT DETAILS (popup) ===================== */
bot.action(/^fd:(\d+)$/, async (ctx) => {
  try {
    const serviceId = Number(ctx.match?.[1]);
    if (!Number.isFinite(serviceId) || serviceId <= 0) {
      await ctx.answerCbQuery("⚠️ Некорректная кнопка", { show_alert: true });
      return;
    }

    // ⚠️ используем ту же функцию, которой ты уже получаешь услугу по id в этом файле
    // (если у тебя она называется иначе — просто подставь существующее имя функции)
    const svc = await fetchTelegramService(serviceId);

    if (!svc) {
      await ctx.answerCbQuery("⚠️ Услуга не найдена", { show_alert: true });
      return;
    }

    const d = parseDetailsAny(svc.details);
    const raw = require("../utils/publicCardPresentation").flightItineraryText(d);

    if (!raw) {
      await ctx.answerCbQuery("ℹ️ Детали рейса не указаны", { show_alert: true });
      return;
    }

    const chunks=raw.match(/[\s\S]{1,3800}/g)||[];
    await ctx.answerCbQuery(ctx.chat?.type==='private'?'':'Отправляю детали в личный чат.');
    for(const chunk of chunks)await ctx.telegram.sendMessage(ctx.from.id,chunk,{parse_mode:undefined,disable_web_page_preview:true});

  } catch {
    try {
      await ctx.answerCbQuery("⚠️ Ошибка", { show_alert: true });
    } catch {}
  }
});

/* ===================== AUTHOR TOUR PROGRAM (popup/message) ===================== */
bot.action(/^atp:(\d+)$/, async (ctx) => {
  try {
    const serviceId = Number(ctx.match?.[1]);
    if (!Number.isFinite(serviceId) || serviceId <= 0) {
      await ctx.answerCbQuery("⚠️ Некорректная кнопка", { show_alert: true });
      return;
    }

    const userChatId = Number(ctx.from?.id || ctx.chat?.id || 0);
    if (!Number.isFinite(userChatId) || userChatId <= 0) {
      await ctx.answerCbQuery("⚠️ Не удалось определить чат", { show_alert: true });
      return;
    }

    const svc = await fetchTelegramService(serviceId, "client");
    if (!svc) {
      await ctx.answerCbQuery("⚠️ Тур не найден", { show_alert: true });
      return;
    }

    const d = parseDetailsAny(svc.details);

    const escapeHtmlLocal = (value) =>
      String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");

    const normalizeProgramText = (value) =>
      String(value || "")
        .replace(/\r\n/g, "\n")
        .replace(/\r/g, "\n")
        .replace(/\s*[⸻━]{2,}\s*/g, "\n")
        .replace(/[ \t]+/g, " ")
        .replace(/\s*(?=(?:🗓\s*)?(?:ДЕНЬ|DAY)\s*\d+)/giu, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();

    const stripCommercialTail = (value) =>
      String(value || "")
        .replace(/\s*(?:Цена\s+указана|Стоимость\s+указана)[\s\S]*$/i, "")
        .replace(/\s*(?:Для\s+бронирования|Для\s+брони|Бронирование|Обращайтесь)[\s\S]*$/i, "")
        .replace(/\s*(?:@\w{4,}|https?:\/\/\S+|\+?\d[\d\s().-]{7,})[\s\S]*$/i, "")
        .trim();

    const formatStayLine = (stay) => {
      if (!stay || typeof stay !== "object") return "";
      const hotel = String(stay.hotel || stay.name || stay.hotelName || "").trim();
      if (!hotel) return "";
      const city = String(stay.city || stay.location || "").trim();
      const nights = pluralRuNightsBot(stay.nights || stay.days || stay.nightCount || "");
      return [hotel, nights, city].filter(Boolean).join(" — ");
    };

    const formatStructuredProgramDays = (programDays) => {
      if (!Array.isArray(programDays) || !programDays.length) return "";

      return programDays
        .map((day, idx) => {
          if (!day || typeof day !== "object") return "";
          const dayNum = day.day || day.number || idx + 1;
          const dateLabel = day.dateLabel || day.date || "";
          const title = day.title || day.route || day.name || "";
          const text = String(day.text || day.description || day.body || "").trim();
          const stayLine = formatStayLine(day.stay);

          const lines = [];
          lines.push(`📍 <b>День ${escapeHtmlLocal(dayNum)}${dateLabel ? ` — ${escapeHtmlLocal(dateLabel)}` : ""}</b>`);
          if (title) lines.push(`🧭 <b>${escapeHtmlLocal(title)}</b>`);
          if (text) {
            const activityLines = text
              .split(/\n+/g)
              .map((x) => x.trim())
              .filter(Boolean)
              .map((x) => `• ${escapeHtmlLocal(x)}`);
            lines.push(...activityLines);
          }
          if (stayLine) lines.push(`🏨 ${escapeHtmlLocal(stayLine)}`);
          return lines.join("\n");
        })
        .filter(Boolean)
        .join("\n\n");
    };

    const prettifyDayBody = (value) => {
      const s = String(value || "")
        .replace(/\s+/g, " ")
        .replace(/\s+(?=(?:✈️?|🕒|🏨|🚐|🌊|🎢|⛰|🍃|🛍|🕳|🌉|🏞|🛳|☕|🛫|🛬|🚌|🚗|📍))/gu, "\n")
        .replace(/\n{2,}/g, "\n")
        .trim();

      return s
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => `• ${escapeHtmlLocal(line)}`)
        .join("\n");
    };

    const formatLegacyProgram = (value) => {
      const cleaned = stripCommercialTail(normalizeProgramText(value));
      if (!cleaned) return "";

      const dayRegex = /(?:🗓\s*)?(?:ДЕНЬ|DAY)\s*(\d+)\s*(?:\|\s*([^\n]+))?/giu;
      const matches = [];
      let m;

      while ((m = dayRegex.exec(cleaned))) {
        matches.push({ index: m.index, end: dayRegex.lastIndex, number: m[1], date: String(m[2] || "").trim() });
      }

      if (!matches.length) return prettifyDayBody(cleaned);

      const sections = [];
      for (let i = 0; i < matches.length; i += 1) {
        const cur = matches[i];
        const next = matches[i + 1];
        const bodyRaw = cleaned
          .slice(cur.end, next ? next.index : cleaned.length)
          .replace(/^\s*[—–-]+\s*/g, "")
          .trim();
        const body = prettifyDayBody(bodyRaw);
        const datePart = cur.date ? ` — ${cur.date}` : "";
        sections.push(`📍 <b>День ${escapeHtmlLocal(cur.number)}${escapeHtmlLocal(datePart)}</b>${body ? `\n${body}` : ""}`);
      }

      return sections.join("\n\n");
    };

    const rawProgram = String(
      d.program ||
        d.tourProgram ||
        d.programText ||
        d.itinerary ||
        d.routeProgram ||
        ""
    ).trim();

    const formattedProgram = formatStructuredProgramDays(d.programDays) || formatLegacyProgram(rawProgram);

    if (!formattedProgram) {
      await ctx.answerCbQuery("ℹ️ Программа тура не указана", { show_alert: true });
      return;
    }

    await ctx.answerCbQuery("🗓 Отправляю программу тура");

    const title = String(svc.title || d.title || "Авторский тур").trim();
    const header =
      `🗓 <b>Программа тура</b> <code>#R${serviceId}</code>\n` +
      `🧭 <b>${escapeHtmlLocal(title)}</b>`;

    const splitHtmlMessages = (body, maxLen = 3600) => {
      const blocks = String(body || "").split(/\n{2,}/g).filter(Boolean);
      const chunks = [];
      let current = header;

      for (const block of blocks) {
        const candidate = `${current}\n\n${block}`;
        if (candidate.length <= maxLen) {
          current = candidate;
          continue;
        }
        if (current && current !== header) chunks.push(current.trim());
        current = `${header}\n\n${block}`;
      }

      if (current.trim()) chunks.push(current.trim());
      return chunks.length ? chunks.slice(0, 6) : [header];
    };

    const chunks = splitHtmlMessages(formattedProgram, 3600);
    for (let i = 0; i < chunks.length; i += 1) {
      const suffix = chunks.length > 1 ? `\n\n<i>Часть ${i + 1}/${chunks.length}</i>` : "";
      await bot.telegram.sendMessage(userChatId, `${chunks[i]}${suffix}`, {
        parse_mode: "HTML",
        disable_web_page_preview: true,
      });
    }
  } catch (e) {
    console.error("[tg-bot] author tour program action error:", e?.message || e);

    const desc = String(e?.response?.description || e?.description || e?.message || "");
    if (/bot was blocked|chat not found|user is deactivated|forbidden/i.test(desc)) {
      try {
        await ctx.answerCbQuery("Откройте личный чат с ботом и нажмите Start", { show_alert: true });
      } catch {}
      return;
    }

    try { await ctx.answerCbQuery("⚠️ Ошибка", { show_alert: true }); } catch {}
  }
});

bot.action(/^author_fmt:(group|private|custom)$/, async (ctx) => {
  try {
    const mode = ctx.match[1];

    if (!ctx.session) ctx.session = {};
    if (!ctx.session.serviceDraft) ctx.session.serviceDraft = {};

    ctx.session.serviceDraft.tourFormat = mode;

    pushWizardState(ctx, "svc_author_format");

    ctx.session.state = "svc_author_stays";

    await safeCb(ctx);

    try {
      await ctx.editMessageReplyMarkup({
        inline_keyboard: [],
      });
    } catch {}

    await promptWizardState(ctx, "svc_author_stays");

  } catch (e) {
    console.error("[author_fmt]", e);
  }
});

bot.action("author_stay:add", async (ctx) => {
  try {
    if (!ctx.session) ctx.session = {};
    if (!ctx.session.serviceDraft) ctx.session.serviceDraft = {};

    pushWizardState(ctx, "svc_author_stays");
    ctx.session.state = "author_stay_city";
    
    await persistProviderCreateWizard(ctx);
    
    await safeCb(ctx);

    await ctx.reply(
      "🌍 Укажите город проживания\n\nНапример:\nUzungol"
    );
  } catch (e) {
    console.error("[author_stay:add]", e);
  }
});

bot.action("author_stay:done", async (ctx) => {
  try {
    if (!ctx.session?.serviceDraft) return;

    const stays = ctx.session.serviceDraft.stays || [];

    if (!stays.length) {
      await ctx.answerCbQuery(
        "Добавьте хотя бы одно проживание",
        { show_alert: true }
      );
      return;
    }

    pushWizardState(ctx, "svc_author_stays");

    ctx.session.state = "svc_author_program_days";

    await persistProviderCreateWizard(ctx);

    await safeCb(ctx);

    await promptWizardState(
      ctx,
      "svc_author_program_days"
    );

  } catch (e) {
    console.error("[author_stay:done]", e);
  }
});


bot.action("author_day:add", async (ctx) => {
  try {
    if (!ctx.session) ctx.session = {};
    if (!ctx.session.serviceDraft) ctx.session.serviceDraft = {};

    pushWizardState(ctx, "svc_author_program_days");
    ctx.session.state = "author_day_date";

    await persistProviderCreateWizard(ctx);

    await safeCb(ctx);

    await promptWizardState(ctx, "author_day_date");
  } catch (e) {
    console.error("[author_day:add]", e);
  }
});

bot.action("author_day:done", async (ctx) => {
  try {
    if (!ctx.session?.serviceDraft) return;

    const programDays = ctx.session.serviceDraft.programDays || [];

    if (!programDays.length) {
      await ctx.answerCbQuery(
        "Добавьте хотя бы один день программы",
        { show_alert: true }
      );
      return;
    }

    pushWizardState(ctx, "svc_author_program_days");

    ctx.session.state = "svc_author_included";
    
    await persistProviderCreateWizard(ctx);

    await safeCb(ctx);

    await promptWizardState(ctx, "svc_author_included");
  } catch (e) {
    console.error("[author_day:done]", e);
  }
});


bot.action(/^author_included:toggle:([a-z0-9_]+)$/, async (ctx) => {
  try {
    if (!ctx.session) ctx.session = {};
    if (!ctx.session.serviceDraft) ctx.session.serviceDraft = {};

    const key = String(ctx.match?.[1] || "");
    const preset = authorPresetByKey("included", key);
    if (!preset) {
      await ctx.answerCbQuery("⚠️ Неизвестный пункт", { show_alert: true });
      return;
    }

    ctx.session.serviceDraft.included = toggleAuthorListItem(
      ctx.session.serviceDraft.included,
      preset.label
    );
    ctx.session.state = "svc_author_included";

    await safeCb(ctx);

    try {
      await ctx.editMessageText(
        `✅ Что включено в стоимость?\n\nВыбрано:\n${formatAuthorListPreview(ctx.session.serviceDraft.included)}`,
        {
          reply_markup: {
            inline_keyboard: buildAuthorIncludedKeyboard(ctx.session.serviceDraft.included),
          },
        }
      );
    } catch {
      await replyAuthorIncludedBuilder(ctx);
    }

    await persistProviderCreateWizard(ctx);
  } catch (e) {
    console.error("[author_included:toggle]", e);
  }
});

bot.action("author_included:custom", async (ctx) => {
  try {
    if (!ctx.session) ctx.session = {};
    if (!ctx.session.serviceDraft) ctx.session.serviceDraft = {};

    ctx.session.state = "author_included_custom";

    await safeCb(ctx);
    await promptWizardState(ctx, "author_included_custom");
    await persistProviderCreateWizard(ctx);
  } catch (e) {
    console.error("[author_included:custom]", e);
  }
});

bot.action("author_included:done", async (ctx) => {
  try {
    if (!ctx.session) ctx.session = {};
    if (!ctx.session.serviceDraft) ctx.session.serviceDraft = {};

    const included = normalizeAuthorList(ctx.session.serviceDraft.included);

    if (!included.length) {
      await ctx.answerCbQuery("Добавьте хотя бы один пункт", { show_alert: true });
      return;
    }

    ctx.session.serviceDraft.included = included;

    pushWizardState(ctx, "svc_author_included");
    ctx.session.state = "svc_author_not_included";

    await safeCb(ctx);
    await promptWizardState(ctx, "svc_author_not_included");
    await persistProviderCreateWizard(ctx);
  } catch (e) {
    console.error("[author_included:done]", e);
  }
});



async function applyWizardBooleanChoice(ctx, value) {
  if (!ctx.session) ctx.session = {};
  if (!ctx.session.serviceDraft) ctx.session.serviceDraft = {};
  const draft = ctx.session.serviceDraft;
  const state = String(ctx.session.state || "");

  const move = async (field, nextState) => {
    draft[field] = value;
    pushWizardState(ctx, state);
    ctx.session.state = nextState;
    await safeCb(ctx, value ? "Да" : "Нет");
    await promptWizardState(ctx, nextState);
    await persistProviderCreateWizard(ctx);
  };

  switch (state) {
    case "svc_create_tour_transfer":
      return move("transferIncluded", "svc_create_tour_insurance");
    case "svc_create_tour_insurance":
      return move("insuranceIncluded", "svc_create_tour_visa");
    case "svc_create_tour_visa":
      return move("visaIncluded", "svc_create_tour_early_checkin");
    case "svc_create_tour_early_checkin":
      return move("earlyCheckIn", "svc_create_tour_fast_track");
    case "svc_create_tour_fast_track":
      return move("arrivalFastTrack", "svc_create_price");
    case "svc_hotel_halal":
      return move("halal", "svc_hotel_transfer");
    case "svc_hotel_changeable":
      return move("changeable", "svc_hotel_pax");
    case "svc_hotel_insurance":
      return move("insuranceIncluded", "svc_hotel_early_checkin");
    case "svc_hotel_early_checkin":
      return move("earlyCheckIn", "svc_hotel_fast_track");
    case "svc_hotel_fast_track":
      return move("arrivalFastTrack", "svc_create_price");
    default:
      await safeCb(ctx, "Этот шаг не ожидает Да/Нет", true);
  }
}

bot.action(/^wiz_bool:(yes|no)$/, async (ctx) => {
  try {
    await applyWizardBooleanChoice(ctx, ctx.match[1] === "yes");
  } catch (e) {
    console.error("[wiz_bool]", e?.message || e);
    await safeReply(ctx, "⚠️ Не удалось сохранить выбор. Попробуйте ещё раз.");
  }
});


bot.action("cal:noop", async (ctx) => {
  try {
    await ctx.answerCbQuery();
  } catch {}
});

bot.action(/^cal:nav:([^:]+):(\d{4}):(\d{2})$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();
    const state = String(ctx.match?.[1] || "");
    const year = Number(ctx.match?.[2]);
    const month = Number(ctx.match?.[3]);
    const draft = getDraftForCalendar(ctx);
    const current = getCurrentCalendarValue(draft, state);

    await ctx.editMessageReplyMarkup(
      buildCalendarKeyboard(state, year, Math.max(0, Math.min(11, month - 1)), current)
    );
  } catch (e) {
    console.error("[calendar nav]", e?.message || e);
  }
});

bot.action(/^cal:manual:([^:]+)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery("Ручной ввод");
    const state = String(ctx.match?.[1] || "");
    if (!ctx.session) ctx.session = {};
    ctx.session.state = state;
    await ctx.reply(calendarManualText(state), { ...wizNavKeyboard() });
  } catch (e) {
    console.error("[calendar manual]", e?.message || e);
  }
});

bot.action(/^cal:none:([^:]+)$/, async (ctx) => {
  try {
    const state = String(ctx.match?.[1] || "");
    const draft = getDraftForCalendar(ctx);

    if (state === "svc_create_expiration") {
      draft.expiration = null;
      ctx.session.serviceDraft = draft;
      await safeCb(ctx, "Без срока актуальности");
      await advanceAfterCalendarDate(ctx, state);
      return;
    }

    if (state === "author_day_date") {
      draft._programDayDate = "";
      ctx.session.serviceDraft = draft;
      await safeCb(ctx, "Дата не указана");
      await advanceAfterCalendarDate(ctx, state);
      return;
    }

    await safeCb(ctx, "Этот шаг нельзя очистить", true);
  } catch (e) {
    console.error("[calendar none]", e?.message || e);
  }
});

bot.action(/^cal:date:([^:]+):(\d{4}-\d{2}-\d{2})$/, async (ctx) => {
  try {
    const state = String(ctx.match?.[1] || "");
    const ymd = String(ctx.match?.[2] || "");

    if (state === "svc_create_expiration") {
      await safeCb(ctx, "Выберите время");
      await replyExpirationTimePicker(ctx, state, ymd);
      return;
    }

    await handleCalendarApply(ctx, state, ymd);
  } catch (e) {
    console.error("[calendar date]", e?.message || e);
  }
});

bot.action(/^cal:time:([^:]+):(\d{4}-\d{2}-\d{2}):(\d{4})$/, async (ctx) => {
  try {
    const state = String(ctx.match?.[1] || "");
    const ymd = String(ctx.match?.[2] || "");
    const hhmm = normalizeTimeHHMM(ctx.match?.[3]);
    if (!hhmm) {
      await safeCb(ctx, "Некорректное время", true);
      return;
    }
    await handleCalendarApply(ctx, state, `${ymd} ${hhmm}`);
  } catch (e) {
    console.error("[calendar time]", e?.message || e);
  }
});

bot.action(/^(svc_photo|author_photo):clear$/, async (ctx) => {
  try {
    if (!ctx.session) ctx.session = {};
    if (!ctx.session.serviceDraft) ctx.session.serviceDraft = {};
    ctx.session.serviceDraft.images = [];
    ctx.session.serviceDraft.telegramPhotoFileId = null;
    await safeCb(ctx, "Фото очищены");
    await promptWizardState(ctx, "svc_create_photo");
    await persistProviderCreateWizard(ctx);
  } catch (e) {
    console.error("[svc_photo clear]", e?.message || e);
  }
});

bot.action(/^(svc_photo|author_photo):done$/, async (ctx) => {
  try {
    await safeCb(ctx, "Готово");
    const draft = ctx.session?.serviceDraft;
    const isEditFlow = !!ctx.session?.editingServiceId || !!draft?.id;
    if (isEditFlow) {
      await finishEditWizard(ctx);
    } else {
      await finishCreateServiceFromWizard(ctx);
    }
  } catch (e) {
    console.error("[svc_photo done]", e?.message || e);
    await safeReply(ctx, "⚠️ Не удалось завершить сохранение. Попробуйте ещё раз.");
  }
});


bot.action(/^author_lang:(.+)$/, async (ctx) => {
  try {
    const value = String(ctx.match?.[1] || "");

    if (!ctx.session) ctx.session = {};
    if (!ctx.session.serviceDraft) ctx.session.serviceDraft = {};

    const draft = ctx.session.serviceDraft;

    if (value === "done") {
      pushWizardState(ctx, "svc_author_language");
      ctx.session.state = "svc_author_meeting";
      await safeCb(ctx, "Продолжаем");
      await promptWizardState(ctx, "svc_author_meeting");
      await persistProviderCreateWizard(ctx);
      return;
    }

    if (value === "custom") {
      ctx.session.state = "author_language_custom";
      await safeCb(ctx);
      await ctx.reply(
        "🗣 Введите язык гида\n\nНапример:\nТурецкий",
        { ...wizNavKeyboard() }
      );
      await persistProviderCreateWizard(ctx);
      return;
    }

    const map = {
      uz: "Узбекский",
      ru: "Русский",
      en: "Английский",
    };

    const lang = map[value];
    if (!lang) {
      await safeCb(ctx, "⚠️ Неизвестный язык", true);
      return;
    }

    draft.languages = Array.isArray(draft.languages) ? draft.languages : [];

    if (draft.languages.includes(lang)) {
      draft.languages = draft.languages.filter((x) => x !== lang);
    } else {
      draft.languages.push(lang);
    }

    draft.guideLanguage = draft.languages.join(", ");
    draft.language = draft.guideLanguage;

    ctx.session.serviceDraft = draft;
    ctx.session.state = "svc_author_language";

    await safeCb(ctx, draft.languages.length ? `Языки: ${draft.languages.join(", ")}` : "Языки не выбраны");

    try {
      const selected = draft.languages;
      const has = (name) => selected.includes(name);

      await ctx.editMessageText(
        "🗣 Укажите язык гида\n\nМожно выбрать несколько языков, затем нажмите ✅ Продолжить.",
        {
          reply_markup: {
            inline_keyboard: [
              [
                { text: `${has("Узбекский") ? "✅" : "☐"} 🇺🇿 УЗБ`, callback_data: "author_lang:uz" },
                { text: `${has("Русский") ? "✅" : "☐"} 🇷🇺 РУС`, callback_data: "author_lang:ru" },
              ],
              [
                { text: `${has("Английский") ? "✅" : "☐"} 🇬🇧 АНГ`, callback_data: "author_lang:en" },
              ],
              [{ text: "➕ Свой вариант", callback_data: "author_lang:custom" }],
              [{ text: "✅ Продолжить", callback_data: "author_lang:done" }],
              [{ text: "⏭ Пропустить", callback_data: "svc_wiz:skip" }],
              [
                { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
                { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
              ],
            ],
          },
        }
      );
    } catch {
      await promptWizardState(ctx, "svc_author_language");
    }

    await persistProviderCreateWizard(ctx);
  } catch (e) {
    console.error("[author_lang]", e);
  }
});

bot.action(/^author_excluded:toggle:([a-z0-9_]+)$/, async (ctx) => {
  try {
    if (!ctx.session) ctx.session = {};
    if (!ctx.session.serviceDraft) ctx.session.serviceDraft = {};

    const key = String(ctx.match?.[1] || "");
    const preset = authorPresetByKey("excluded", key);
    if (!preset) {
      await ctx.answerCbQuery("⚠️ Неизвестный пункт", { show_alert: true });
      return;
    }

    ctx.session.serviceDraft.notIncluded = toggleAuthorListItem(
      ctx.session.serviceDraft.notIncluded,
      preset.label
    );
    ctx.session.state = "svc_author_not_included";

    await safeCb(ctx);

    try {
      await ctx.editMessageText(
        `➖ Что не включено?\n\nВыбрано:\n${formatAuthorListPreview(ctx.session.serviceDraft.notIncluded)}`,
        {
          reply_markup: {
            inline_keyboard: buildAuthorExcludedKeyboard(ctx.session.serviceDraft.notIncluded),
          },
        }
      );
    } catch {
      await replyAuthorExcludedBuilder(ctx);
    }

    await persistProviderCreateWizard(ctx);
  } catch (e) {
    console.error("[author_excluded:toggle]", e);
  }
});

bot.action("author_excluded:custom", async (ctx) => {
  try {
    if (!ctx.session) ctx.session = {};
    if (!ctx.session.serviceDraft) ctx.session.serviceDraft = {};

    ctx.session.state = "author_excluded_custom";

    await safeCb(ctx);
    await promptWizardState(ctx, "author_excluded_custom");
    await persistProviderCreateWizard(ctx);
  } catch (e) {
    console.error("[author_excluded:custom]", e);
  }
});

bot.action("author_excluded:done", async (ctx) => {
  try {
    if (!ctx.session) ctx.session = {};
    if (!ctx.session.serviceDraft) ctx.session.serviceDraft = {};

    ctx.session.serviceDraft.notIncluded = normalizeAuthorList(ctx.session.serviceDraft.notIncluded);

    pushWizardState(ctx, "svc_author_not_included");
    ctx.session.state = "svc_author_pax";

    await safeCb(ctx);
    await promptWizardState(ctx, "svc_author_pax");
    await persistProviderCreateWizard(ctx);
  } catch (e) {
    console.error("[author_excluded:done]", e);
  }
});


// ✅ Alias для кнопок из deep-link карточек (refused_<id>), где callback_data = quick:<id>
bot.action(/^quick:(\d+)$/, async (ctx) => {
  try {
    const serviceId = Number(ctx.match[1]);
    const client = await getClientRowByChatId(pool, ctx.from?.id);
    if (!client?.id) {
      await ctx.answerCbQuery("Сначала привяжите аккаунт через /start", { show_alert: true });
      return;
    }
    const unlocked = await isContactsUnlocked(pool, { clientId: client.id, serviceId });
    if (!unlocked) {
      await ctx.answerCbQuery("Сначала откройте контакты поставщика", { show_alert: true });
      return;
    }

    if (!ctx.session) ctx.session = {};
    ctx.session.pendingRequestServiceId = serviceId;
    ctx.session.pendingRequestSource = "deeplink";
    ctx.session.state = "awaiting_request_message";

    await ctx.answerCbQuery();

    await safeReply(
      ctx,
      "📩 *Быстрый запрос*\n\nНапишите сообщение по услуге:\n• пожелания\n• даты\n• количество человек\n\n" +
        "Если контактный номер отличается от Telegram — добавьте его в сообщение.",
      { parse_mode: "Markdown" }
    );
  } catch (e) {
    console.error("[tg-bot] quick action error:", e);
    try { await ctx.answerCbQuery("Ошибка. Попробуйте ещё раз", { show_alert: true }); } catch {}
  }
});



async function resolveContactButtonAudience(ctx) {
  const fromId = Number(ctx?.from?.id || 0);
  const chatId = Number(ctx?.chat?.id || ctx?.callbackQuery?.message?.chat?.id || 0);

  if (MANAGER_CHAT_ID && (String(fromId) === String(MANAGER_CHAT_ID) || String(chatId) === String(MANAGER_CHAT_ID))) {
    return { role: "admin", privileged: true, reason: "manager_chat" };
  }

  if (String(ctx?.session?.role || "").toLowerCase() === "provider") {
    return { role: "provider", privileged: true, reason: "session_provider" };
  }

  const providerId = await resolveProviderIdByTelegramChatId(fromId).catch(() => null);
  if (providerId) return { role: "provider", privileged: true, providerId, reason: "provider_chat" };

  return { role: "client", privileged: false };
}

function normalizeTelegramUsernameForLink(value) {
  let u = String(value || "").trim();
  if (!u) return "";
  u = u.replace(/^@/, "");
  u = u.replace(/^https?:\/\/t\.me\//i, "");
  u = u.replace(/^tg:\/\/resolve\?domain=/i, "");
  u = u.split(/[/?#]/)[0].trim();
  return /^[A-Za-z0-9_]{3,64}$/.test(u) ? u : "";
}

function pickServiceProviderContactFields(svc = {}) {
  const details = parseDetailsAny(svc.details);
  const provider = svc.provider && typeof svc.provider === "object" ? svc.provider : {};
  const name =
    svc.provider_name ||
    svc.providerName ||
    svc.provider_title ||
    svc.providerTitle ||
    provider.name ||
    provider.title ||
    details.providerName ||
    "Поставщик";

  const telegram =
    svc.provider_telegram ||
    svc.providerTelegram ||
    svc.telegram ||
    svc.telegram_username ||
    provider.telegram ||
    provider.telegram_username ||
    provider.username ||
    details.providerTelegram ||
    details.telegram ||
    "";

  const phone =
    svc.provider_phone ||
    svc.providerPhone ||
    svc.provider_contact ||
    svc.providerContact ||
    provider.phone ||
    provider.contact ||
    provider.telegram_phone ||
    details.providerPhone ||
    details.phone ||
    "";

  const whatsapp =
    svc.provider_whatsapp ||
    svc.providerWhatsapp ||
    provider.whatsapp ||
    provider.whatsapp_phone ||
    details.whatsapp ||
    "";

  return {
    name: String(name || "Поставщик").trim(),
    telegram: String(telegram || "").trim(),
    phone: String(phone || "").trim(),
    whatsapp: String(whatsapp || "").trim(),
  };
}

async function loadAssistantContactService(id,role,chatId){
 const {data}=await axios.get('/api/telegram/service/'+id,{params:{role,chatId}});
 if(data?.unlocked===true&&data.service){
   const contact=await pool.query('SELECT p.phone FROM services s JOIN providers p ON p.id=s.provider_id WHERE s.id=$1 AND s.deleted_at IS NULL',[id]);
   data.service={...data.service,provider_phone:contact.rows[0]?.phone||data.service.provider_phone||''};
 }
 return data;
}
async function sendPrivilegedProviderContacts(ctx, serviceId, audience = {}) {
  const sid = Number(serviceId || 0);
  const targetChatId = Number(ctx?.from?.id || 0);
  if (!Number.isFinite(sid) || sid <= 0 || !Number.isFinite(targetChatId) || targetChatId <= 0) return false;

  const data = await loadAssistantContactService(sid,audience?.role || "provider",targetChatId);

  if (!data?.success || !data?.service) {
    await safeReply(ctx, "❗️Услуга не найдена или уже снята с публикации.");
    return false;
  }

  const svc = data.service;
  const contacts = pickServiceProviderContactFields(svc);
  const tgUsername = normalizeTelegramUsernameForLink(contacts.telegram);
  const serviceUrl = buildServiceUrl(sid);
  const title =
    getCanonicalServiceDisplayTitle({ ...svc, category: svc.category || svc.type }, { allowFallback: true, maxLength: 90 }) ||
    svc.title ||
    `Услуга #${sid}`;

  const lines = [
    `📞 <b>Контакты поставщика</b>`,
    ``,
    `📌 <b>${escapeHtml(String(title))}</b>`,
    `🤝 <b>${escapeHtml(contacts.name || "Поставщик")}</b>`,
  ];

  if (tgUsername) {
    lines.push(`📲 <b>Telegram:</b> <a href="https://t.me/${encodeURIComponent(tgUsername)}">@${escapeHtml(tgUsername)}</a>`);
  } else if (contacts.telegram) {
    lines.push(`📲 <b>Telegram:</b> ${escapeHtml(contacts.telegram)}`);
  }

  if (contacts.phone) lines.push(`☎️ <b>Телефон:</b> <code>${escapeHtml(contacts.phone)}</code>`);
  if (contacts.whatsapp && contacts.whatsapp !== contacts.phone) lines.push(`🟢 <b>WhatsApp:</b> <code>${escapeHtml(contacts.whatsapp)}</code>`);

  const additionalContact = data.unlocked === true ? await getPublishedAdditionalContact(sid) : "";
  if (additionalContact) lines.push(`📝 <b>Дополнительный контакт:</b> ${escapeHtml(additionalContact)}`);

  if (!contacts.telegram && !contacts.phone && !contacts.whatsapp && !additionalContact) {
    lines.push(``, `⚠️ В карточке не указаны отдельные контактные поля. Проверьте профиль поставщика.`);
  }

  const buttons = [];
  if (tgUsername) buttons.push([{ text: "💬 Написать в Telegram", url: `https://t.me/${tgUsername}` }]);
  buttons.push([{ text: "🌐 Подробнее на сайте", url: serviceUrl }]);

  try { await ctx.answerCbQuery("✅ Контакты отправлены в личку", { show_alert: false }); } catch {}

  await bot.telegram.sendMessage(targetChatId, lines.join("\n"), {
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: { inline_keyboard: buttons },
  });

  return true;
}

/* ===================== AUTHOR TOUR / CARD CONTACTS ALIAS ===================== */

async function sendPublicSafeServiceCardToChannel(ctx, serviceId) {
  const sid = Number(serviceId || 0);
  if (!Number.isFinite(sid) || sid <= 0) {
    try { await ctx.answerCbQuery("⚠️ Некорректная услуга", { show_alert: true }); } catch {}
    return false;
  }

  if (!isTelegramAdminUserId(ctx?.from?.id)) {
    try { await ctx.answerCbQuery("⛔ Только админ может публиковать в канал", { show_alert: true }); } catch {}
    return false;
  }

  if (!PUBLIC_CHANNEL_CHAT_ID) {
    try {
      await ctx.answerCbQuery("⚠️ Не задан TELEGRAM_PUBLIC_CHANNEL_ID", { show_alert: true });
    } catch {}
    await safeReply(
      ctx,
      "⚠️ Канал публикации не настроен. Добавьте в Railway переменную TELEGRAM_PUBLIC_CHANNEL_ID (например @channelname или -100...)."
    );
    return false;
  }

  const { data } = await axios.get(`/api/telegram/service/${sid}`, {
    params: { role: "client", chatId: ctx?.from?.id || undefined },
  });

  if (!data?.success || !data?.service) {
    try { await ctx.answerCbQuery("❗️Услуга не найдена", { show_alert: true }); } catch {}
    return false;
  }

  const svc = data.service;
  const category = String(svc.category || svc.type || "refused_tour").toLowerCase();
  const unlockSettings = await getContactUnlockSettings(pool).catch(() => null);
  const unlockPrice = tiyinToSum(unlockSettings?.effective_price || 0) || CONTACT_UNLOCK_PRICE || 10000;
  const deepLink = buildOperatorContactDeepLink(sid);

  const built = buildServiceMessage(svc, category, "client", {
    audience: "public",
    publicSafe: true,
    unlocked: false,
    unlockPrice,
    forceHideProviderContacts: true,
    forceShowProviderContacts: false,
    publicOpenBotUrl: deepLink,
    forceRefused: String(category).startsWith("refused_") || category === "author_tour",
  });

  const text = String(built?.text || "").trim();
  const photoUrl = built?.photoUrl || null;
  const kbExtra = built?.kbExtra || null;

  const rows = [];
  if (kbExtra?.inline_keyboard?.length) {
    rows.push(...kbExtra.inline_keyboard);
  }
  // Защита от старых версий шаблона: если кнопки связаться нет — добавим её принудительно.
  const hasContactButton = rows.some((row) =>
    (row || []).some((btn) => String(btn?.text || "").includes("Связаться"))
  );
  if (!hasContactButton) rows.unshift([{ text: "💬 Связаться с поставщиком", url: deepLink }]);

  const replyMarkup = { inline_keyboard: rows };

  try {
    if (photoUrl) {
      const photo = String(photoUrl).startsWith("tgfile:")
        ? String(photoUrl).replace(/^tgfile:/, "").trim()
        : photoUrl;
      await bot.telegram.sendPhoto(PUBLIC_CHANNEL_CHAT_ID, photo, {
        caption: text,
        parse_mode: "HTML",
        reply_markup: replyMarkup,
      });
    } else {
      await bot.telegram.sendMessage(PUBLIC_CHANNEL_CHAT_ID, text, {
        parse_mode: "HTML",
        disable_web_page_preview: true,
        reply_markup: replyMarkup,
      });
    }

    try { await ctx.answerCbQuery("✅ Опубликовано в канал", { show_alert: false }); } catch {}
    await safeReply(ctx, "✅ Public-safe карточка опубликована в канал/группу. Кнопки сохранены, контакты скрыты.");
    return true;
  } catch (e) {
    console.error("[tg-bot] public safe publish failed:", e?.response?.data || e?.message || e);
    try { await ctx.answerCbQuery("⚠️ Не удалось опубликовать", { show_alert: true }); } catch {}
    await safeReply(
      ctx,
      `⚠️ Не удалось опубликовать карточку. Проверьте, что бот добавлен админом в канал/группу и TELEGRAM_PUBLIC_CHANNEL_ID указан правильно.\n\nТекущий target: ${PUBLIC_CHANNEL_CHAT_ID || "(not set)"}${PUBLIC_CHANNEL_CHAT_ID_RAW && PUBLIC_CHANNEL_CHAT_ID_RAW !== PUBLIC_CHANNEL_CHAT_ID ? `\nRaw env: ${PUBLIC_CHANNEL_CHAT_ID_RAW}` : ""}`
    );
    return false;
  }
}

bot.action(/^publish_public:(\d+)$/, async (ctx) => {
  try {
    await sendPublicSafeServiceCardToChannel(ctx, Number(ctx.match?.[1]));
  } catch (e) {
    console.error("[tg-bot] publish_public action error:", e?.message || e);
    try { await ctx.answerCbQuery("⚠️ Ошибка публикации", { show_alert: true }); } catch {}
  }
});

bot.action(/^contacts:(\d+)$/, async (ctx) => {
  try {
    const serviceId = Number(ctx.match?.[1]);
    if (!Number.isFinite(serviceId) || serviceId <= 0) {
      await ctx.answerCbQuery("⚠️ Некорректная кнопка", { show_alert: true });
      return;
    }

    const audience = await resolveContactButtonAudience(ctx);
    if (audience.privileged) {
      await sendPrivilegedProviderContacts(ctx, serviceId, audience);
      return;
    }

    await doUnlockFlow(ctx, serviceId);
  } catch (e) {
    console.error("[tg-bot] contacts action error:", e?.message || e);
    try { await ctx.answerCbQuery("⚠️ Ошибка. Попробуйте позже.", { show_alert: true }); } catch {}
  }
});

/* ===================== UNLOCK CORE (ENTERPRISE SHIELD) ===================== */

/* ===================== UNLOCK HANDLER ===================== */

bot.action(/^u:(\d+):(\d+):(\d+):([a-f0-9]{12,64})$/, async (ctx) => {
  try {
    const serviceId = Number(ctx.match?.[1]);
    const buttonChatId = Number(ctx.match?.[2]);
    const ts = Number(ctx.match?.[3]);
    const sig = String(ctx.match?.[4] || "");

    // 🛡 sanity serviceId
    if (!Number.isFinite(serviceId) || serviceId <= 0) {
      await ctx.answerCbQuery("⚠️ Некорректная кнопка", { show_alert: true });
      return;
    }
    
    // 🛡 sanity buttonChatId
    if (!Number.isFinite(buttonChatId) || buttonChatId <= 0) {
      await ctx.answerCbQuery("⚠️ Некорректная кнопка", { show_alert: true });
      return;
    }
    
    // 🔒 кнопку может нажать только тот пользователь
    if (buttonChatId !== Number(ctx.from?.id)) {
      await ctx.answerCbQuery("⛔️ Эта кнопка не для вас", { show_alert: true });
      return;
    }

    const v = verifyUnlockCbData({
      chatId: buttonChatId,
      serviceId,
      ts,
      sig,
    });

    if (!v.ok) {
      await ctx.answerCbQuery(
        "⛔️ Кнопка устарела. Откройте карточку заново.",
        { show_alert: true }
      );
      return;
    }

    await doUnlockFlow(ctx, serviceId);
  } catch (e) {
    console.error("[tg-bot] unlock action error:", e?.message || e);
    try {
      await ctx.answerCbQuery("⚠️ Ошибка. Попробуйте позже.", { show_alert: true });
    } catch {}
  }
});

/* ===================== OFFER ACCEPT (BANK++) ===================== */

/* ===================== OFFER ACCEPT (oa:<serviceId>:<ts>:<sig12>) ===================== */

bot.action(/^oa:(\d+):(\d+):([a-f0-9]+)$/, async (ctx) => {
  try {
    const serviceId = Number(ctx.match?.[1]);
    const ts = Number(ctx.match?.[2]);
    const sig = String(ctx.match?.[3] || "");
    const chatId = ctx.from?.id;

    if (!chatId) {
      try { await ctx.answerCbQuery("Ошибка пользователя", { show_alert: true }); } catch {}
      return;
    }

    const v = verifyOfferAcceptCbData({ chatId, serviceId, ts, sig });
    if (!v.ok) {
      try {
        await ctx.answerCbQuery("⛔️ Кнопка устарела. Откройте карточку заново.", { show_alert: true });
      } catch {}
      return;
    }

    // ✅ КРИТИЧНО: оферту пишем по clientRow.id (ID клиента в БД), а не по chatId
    const clientRow = await getClientRowByChatId(pool, chatId);
    if (!clientRow?.id) {
      try { await ctx.answerCbQuery("👋 Сначала привяжите аккаунт через /start", { show_alert: true }); } catch {}
      return;
    }

    await pool.query(
      `INSERT INTO user_offer_accepts
       (user_role, user_id, offer_version, source)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT DO NOTHING`,
      ["client", clientRow.id, OFFER_VERSION || "v1.0", "telegram_unlock"]
    );

    try {
      await ctx.answerCbQuery("✅ Условия приняты", { show_alert: false });
    } catch {}

    // 🚀 AUTO-UNLOCK
    try {
      await doUnlockFlow(ctx, serviceId);
    } catch (e) {
      console.error("[tg-bot] auto unlock after offer failed:", e?.message || e);
    }
  } catch (e) {
    console.error("[tg-bot] offer_accept error:", e?.message || e);
    try {
      await ctx.answerCbQuery("Ошибка. Попробуйте позже", { show_alert: true });
    } catch {}
  }
});

bot.action("balance:check", async (ctx) => {
  try {
    await safeCb(ctx);

    const chatId = ctx.from?.id;
    if (!chatId) {
      await safeReply(ctx, "⚠️ Не удалось определить пользователя.");
      return;
    }

    const clientRow = await getClientRowByChatId(pool, chatId);
    if (!clientRow?.id) {
      await safeReply(ctx, "👋 Сначала привяжите аккаунт через /start");
      return;
    }

    // ✅ unified balance
    const balNum = await getClientBalanceUnified(pool, clientRow.id);
    const bal = Number(balNum || 0).toLocaleString("ru-RU");
    const unlockSettings = await getContactUnlockSettings(pool);
    const need = tiyinToSum(unlockSettings.effective_price || 0).toLocaleString("ru-RU");
    const topupUrl = `${SITE_URL}/client/balance`;

    const hasLast = !!ctx.session?.lastUnlockServiceId;

    // ✅ last ops
    const ops = await getLastBalanceOpsUnified(pool, clientRow.id, 5);
    const lines = [];

    for (const it of ops) {
      const amt = Number(it?.amount || 0);
      const sign = amt >= 0 ? "+" : "−";
      const abs = Math.abs(Math.trunc(amt)).toLocaleString("ru-RU");

      const reason = String(it?.reason || it?.source || "").trim();
      const sid = Number(it?.service_id || 0);
      const hint = sid ? ` • #${sid}` : "";

      const dt = it?.created_at ? new Date(it.created_at) : null;
      const dts =
        dt && !isNaN(dt.getTime())
          ? dt.toLocaleString("ru-RU", {
              timeZone: "Asia/Tashkent",
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
              hour: "2-digit",
              minute: "2-digit",
            })
          : "";

      lines.push(`• ${dts} — <b>${sign}${abs}</b> сум${hint}${reason ? ` (${escapeHtml(reason)})` : ""}`);
    }

    const opsBlock = lines.length
      ? `\n\n<b>Последние операции</b>\n${lines.join("\n")}`
      : `\n\n<i>Операций пока нет.</i>`;

    await safeReply(
      ctx,
      "💰 <b>Баланс контактов</b>\n\n" +
        `Баланс: <b>${bal}</b> сум\n` +
        `Открытие контактов: <b>${need}</b> сум` +
        opsBlock,
      {
        parse_mode: "HTML",
        disable_web_page_preview: true,
        reply_markup: {
          inline_keyboard: [
            [
              PAYMENTS_PROVIDER_TOKEN
                ? { text: "💳 Пополнить баланс", callback_data: "balance:topup" }
                : { text: "💳 Пополнить баланс", url: topupUrl },
            ],
            ...(hasLast ? [[{ text: "🔓 Повторить открытие", callback_data: "balance:retry" }]] : []),
          ],
        },
      }
    );
  } catch (e) {
    console.error("[tg-bot] balance:check error:", e?.message || e);
    try {
      await safeReply(ctx, "⚠️ Не удалось проверить баланс. Попробуйте позже.");
    } catch {}
  }
});

// ===================== TOP-UP INSIDE BOT (Telegram Payments) =====================

bot.action("balance:topup", async (ctx) => {
  try {
    await safeCb(ctx);

    if (!PAYMENTS_PROVIDER_TOKEN) {
      await safeReply(
        ctx,
        `💳 Пополнение через сайт:\n${SITE_URL}/client/balance`,
        {
          disable_web_page_preview: true,
          reply_markup: {
            inline_keyboard: [[{ text: "Открыть страницу пополнения", url: `${SITE_URL}/client/balance` }]],
          },
        }
      );
      return;
    }

    const chatId = ctx.from?.id;
    if (!chatId) {
      await safeReply(ctx, "⚠️ Не удалось определить пользователя.");
      return;
    }

    const clientRow = await getClientRowByChatId(pool, chatId);
    if (!clientRow?.id) {
      await safeReply(ctx, "👋 Сначала привяжите аккаунт через /start");
      return;
    }

    const balNum = await getClientBalanceUnified(pool, clientRow.id);
    const bal = Number(balNum || 0).toLocaleString("ru-RU");

    const rows = TOPUP_AMOUNTS.map((a) => [
      { text: `+${a.toLocaleString("ru-RU")} сум`, callback_data: `balance:topup:${a}` },
    ]);
    rows.push([{ text: "⬅️ Назад", callback_data: "balance:check" }]);

    await safeReply(
      ctx,
      `💳 <b>Пополнение баланса</b>\n\nТекущий баланс: <b>${bal}</b> сум\n\nВыберите сумму пополнения:`,
      { parse_mode: "HTML", reply_markup: { inline_keyboard: rows } }
    );
  } catch (e) {
    console.error("[tg-bot] balance:topup error:", e?.message || e);
    try { await safeReply(ctx, "⚠️ Не удалось открыть пополнение. Попробуйте позже."); } catch {}
  }
});

bot.action(/^balance:topup:(\d+)$/, async (ctx) => {
  try {
    const amountSum = Number(ctx.match?.[1] || 0);
    if (!Number.isFinite(amountSum) || amountSum <= 0) {
      await safeCb(ctx, "⚠️ Некорректная сумма", true);
      return;
    }

    const MERCHANT_ID = process.env.PAYME_MERCHANT_ID || "";
    const CHECKOUT_URL = process.env.PAYME_CHECKOUT_URL || "https://checkout.paycom.uz";
    const SITE_PUBLIC = process.env.SITE_PUBLIC_URL || process.env.SITE_PUBLIC_URL || process.env.SITE_URL || "";
    const lang = "ru";

    if (!MERCHANT_ID || !SITE_PUBLIC) {
      await safeReply(ctx, "⚠️ Payme не настроен на сервере (нет PAYME_MERCHANT_ID / SITE_PUBLIC_URL).");
      return;
    }

    // создаём order в БД
    const amountTiyin = Math.trunc(amountSum * 100); // сум -> тийин (UZS) :contentReference[oaicite:6]{index=6}
    const chatId = ctx.from?.id;
    const clientRow = await getClientRowByChatId(pool, chatId);
    if (!clientRow?.id) {
      await safeReply(ctx, "👋 Сначала привяжите аккаунт через /start");
      return;
    }
    const clientId = Number(clientRow.id);

    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const redirectUrl = `${SITE_PUBLIC.replace(/\/+$/, "")}/client/balance?source=telegram`;

    const r = await pool.query(
      `INSERT INTO topup_orders (
         client_id,
         amount,
         amount_tiyin,
         provider,
         status,
         purpose,
         order_type,
         redirect_url,
         expires_at,
         meta
       )
       VALUES (
         $1,
         $2,
         $2,
         'payme',
         'created',
         'client_topup',
         'balance_topup',
         $3,
         $4,
         $5::jsonb
       )
       RETURNING id`,
      [
        clientId,
        amountTiyin,
        redirectUrl,
        expiresAt,
        JSON.stringify({ source: "telegram_bot", chat_id: chatId }),
      ]
    );
    const orderId = Number(r.rows?.[0]?.id);

    const callbackUrl = `${SITE_PUBLIC.replace(/\/+$/, "")}/client/balance?order_id=${orderId}&source=telegram`;
    const payUrl = buildPaymeCheckoutUrl({
      merchantId: MERCHANT_ID,
      checkoutBase: CHECKOUT_URL,
      orderId,
      amountTiyin,
      lang,
      callbackUrl,
    });

    await pool.query(
      `UPDATE topup_orders SET pay_url = $2, redirect_url = $3 WHERE id = $1`,
      [orderId, payUrl, callbackUrl]
    );

    const guideUrl = buildPaymeGuideUrlForTelegram(payUrl, {
      purpose: "balance_topup",
      amount: amountSum,
      orderId,
    });

    await safeReply(
      ctx,
      `${PAYME_CARD_ONLY_HINT}

💳 <b>Сумма:</b> ${amountSum.toLocaleString("ru-RU")} сум
<b>Заказ:</b> #${orderId}

После оплаты нажмите «Проверить баланс».`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: "✅ Понятно, перейти к оплате", url: guideUrl || payUrl }],
            [{ text: "🔄 Проверить баланс", callback_data: "balance:check" }],
            [{ text: "⬅️ Назад", callback_data: "balance:topup" }],
          ],
        },
      }
    );
  } catch (e) {
    console.error("[tg-bot] balance:topup:amount error:", e?.message || e);
    await safeReply(ctx, "⚠️ Не удалось создать ссылку. Попробуйте позже.");
  }
});


const PROVIDER_SUPPORT_PROMPT_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const PROVIDER_SUPPORT_CARD_NUMBER = (
  process.env.PROVIDER_SUPPORT_CARD_NUMBER || "9860 0966 0175 9945"
).trim();
const PROVIDER_SUPPORT_CARD_OWNER = (
  process.env.PROVIDER_SUPPORT_CARD_OWNER || "KOMIL AKHMEDOV"
).trim();
const PROVIDER_SUPPORT_CARD_BANK = (
  process.env.PROVIDER_SUPPORT_CARD_BANK || "ASIA ALLIANCE BANK"
).trim();
const PROVIDER_SUPPORT_CARD_NOTE = (
  process.env.PROVIDER_SUPPORT_CARD_NOTE || "После перевода отправьте чек в этот чат."
).trim();
const PROVIDER_SUPPORT_FIXED_AMOUNT_SUM = Math.max(
  1,
  Math.trunc(Number(process.env.PROVIDER_SUPPORT_FIXED_AMOUNT_SUM || 25000) || 25000)
);
const PROVIDER_SUPPORT_PAYMENT_MODE_CARD = "card";
const PROVIDER_SUPPORT_PAYMENT_MODE_PAYME_CLICK = "payme_click";

function getProviderSupportContext(ctx) {
  const data = String(ctx?.callbackQuery?.data || "");
  if (data.startsWith("svc_archive") || data.startsWith("archive:")) return "after_archive";
  if (data.startsWith("svc_unpublish")) return "after_unpublish";
  if (data.includes("proof")) return "after_proof";
  return "manual";
}

async function recentlySupportedProject(providerId) {
  try {
    if (!pool || !providerId) return false;
    const r = await pool.query(
      `
      SELECT 1
        FROM provider_support_donations
       WHERE provider_id = $1
         AND status IN ('paid','succeeded')
         AND paid_at >= NOW() - INTERVAL '24 hours'
       LIMIT 1
      `,
      [Number(providerId)]
    );
    return !!r.rowCount;
  } catch {
    return false;
  }
}

const publicationReceiptStore = require("./handlers/publicationReceiptFlow").createReceiptStore(pool);

async function replyUnpaidPublicationReminder(ctx, serviceId) {
  try {
    if (!pool || ctx.chat?.type !== "private") return;
    const settings = await getProviderSupportSettings(pool);
    if (!settings?.enabled) return;

    const providerId = await resolveProviderIdByTelegramChatId(getActorId(ctx));
    if (!providerId) return;

    await publicationReceiptStore.initialize();
    const { rows } = await pool.query(
      `SELECT
         EXISTS (
           SELECT 1 FROM provider_support_donations
           WHERE provider_id = $1 AND service_id = $2 AND status IN ('paid', 'succeeded')
         ) AS paid,
         EXISTS (
           SELECT 1 FROM telegram_publication_receipts
           WHERE provider_id = $1 AND service_id = $2 AND status = 'pending'
         ) AS pending`,
      [providerId, serviceId]
    );
    if (rows[0].paid || rows[0].pending) return;

    const intro = `🤝 <b>Закроем взнос за объявление #${serviceId}</b>

Travella помогла показать ваше предложение тем, кто ищет тур. Если мы договорились, что вы оплатите взнос после снятия объявления, пожалуйста, сдержите слово. Для одного объявления это небольшой взнос. Из таких взносов складывается работа сервиса: мы проверяем предложения, поддерживаем базу и помогаем поставщикам находить покупателей.`;

    if (getProviderSupportPaymentMode(settings) === PROVIDER_SUPPORT_PAYMENT_MODE_PAYME_CLICK) {
      await replyProviderSupportPaymeClickPrompt(ctx, settings, serviceId, intro);
      return;
    }

    await replyProviderSupportCardDetails(ctx, settings, serviceId, intro);
  } catch (e) {
    console.error("[tg-bot] unpaid publication reminder error:", e?.message || e);
  }
}

async function replyProviderSupportPrompt(ctx, serviceId = null) {
  try {
    if (!pool) return;
    const settings = await getProviderSupportSettings(pool);
    if (!settings?.enabled) return;

    if (!ctx.session) ctx.session = {};
    const now = Date.now();
    const lastPromptAt = Number(ctx.session.__providerSupportPromptAt || 0);
    if (lastPromptAt && now - lastPromptAt < PROVIDER_SUPPORT_PROMPT_COOLDOWN_MS) return;

    const telegramChatId = getActorId(ctx) || ctx.from?.id || null;
    const providerId = await resolveProviderIdByTelegramChatId(telegramChatId).catch(() => null);
    if (providerId && await recentlySupportedProject(providerId)) return;

    ctx.session.__providerSupportPromptAt = now;

    if (getProviderSupportPaymentMode(settings) === PROVIDER_SUPPORT_PAYMENT_MODE_PAYME_CLICK) {
      await replyProviderSupportPaymeClickPrompt(ctx, settings, serviceId);
      return;
    }

    await replyProviderSupportCardDetails(ctx, settings, serviceId);
  } catch (e) {
    console.error("[tg-bot] provider support prompt error:", e?.message || e);
  }
}

function getProviderSupportPaymentMode(settings = null) {
  return String(settings?.payment_mode || PROVIDER_SUPPORT_PAYMENT_MODE_CARD).trim() === PROVIDER_SUPPORT_PAYMENT_MODE_PAYME_CLICK
    ? PROVIDER_SUPPORT_PAYMENT_MODE_PAYME_CLICK
    : PROVIDER_SUPPORT_PAYMENT_MODE_CARD;
}

async function getProviderSupportPaymentModeFromDb() {
  try {
    if (!pool) return PROVIDER_SUPPORT_PAYMENT_MODE_CARD;
    const settings = await getProviderSupportSettings(pool);
    return getProviderSupportPaymentMode(settings);
  } catch {
    return PROVIDER_SUPPORT_PAYMENT_MODE_CARD;
  }
}

async function replyProviderSupportPaymeClickPrompt(ctx, settings, serviceId = null, intro = null) {
  const amounts = [PROVIDER_SUPPORT_FIXED_AMOUNT_SUM];

  const rows = amounts
    .map((x) => Math.trunc(Number(x)))
    .filter((x) => Number.isFinite(x) && x > 0)
    .slice(0, 4)
    .map((x) => {
      const amountLabel = x.toLocaleString("ru-RU");
      return [
        {
          text: `💳 Payme · ${amountLabel} сум`,
          callback_data: `support_project:pay_payme:${x}:${Number(serviceId || 0)}`,
        },
        {
          text: `🟣 Click · ${amountLabel} сум`,
          callback_data: `support_project:pay_click:${x}:${Number(serviceId || 0)}`,
        },
      ];
    });

  if (!rows.length) {
    await replyProviderSupportCardDetails(ctx);
    return;
  }

  rows.push([
    { text: "📋 Мои услуги", callback_data: "prov_services:list" },
    { text: "🗄 Архив", callback_data: "archive:open" },
  ]);
  rows.push([{ text: "📈 Спрос и клиенты", url: `${SITE_URL}/dashboard/finance` }]);

  const amountLabel = Math.trunc(Number(amounts?.[0] || PROVIDER_SUPPORT_FIXED_AMOUNT_SUM)).toLocaleString("ru-RU");
  const text = `${intro || `💳 <b>Сервисный взнос Travella</b>

Чтобы мы обработали объявление и держали базу актуальной, оплатите фиксированный сервисный взнос:`}

<b>${amountLabel} сум за объявление</b>

Выберите удобный способ оплаты ниже. После оплаты можно вернуться в бот и продолжить работу с услугами.`;

  await safeReply(ctx, text, {
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: rows },
  });
}

function buildProviderSupportCardKeyboard(serviceId=null, afterUnpublish = false) {
  return {
    inline_keyboard: [
      [{ text: afterUnpublish ? "📎 Отправить чек" : "✅ Оплатил / отправлю чек", callback_data: `support_project:receipt_hint:${Number(serviceId||0)}` }],
      [
        { text: "📋 Мои услуги", callback_data: "prov_services:list" },
        { text: "🗄 Архив", callback_data: "archive:open" },
      ],
      [{ text: "📈 Спрос и клиенты", url: `${SITE_URL}/dashboard/finance` }],
    ],
  };
}

function buildProviderSupportCardText(intro = null) {
  const cardNumber = escapeHtml(PROVIDER_SUPPORT_CARD_NUMBER);
  const cardOwner = escapeHtml(PROVIDER_SUPPORT_CARD_OWNER);
  const cardBank = escapeHtml(PROVIDER_SUPPORT_CARD_BANK);
  const cardNote = escapeHtml(PROVIDER_SUPPORT_CARD_NOTE);
  const amount = PROVIDER_SUPPORT_FIXED_AMOUNT_SUM;
  const amountLabel = escapeHtml(amount.toLocaleString("ru-RU"));

  return `${intro || `💳 <b>Сервисный взнос Travella</b>

Чтобы мы обработали объявление и держали базу отказных предложений актуальной, оплатите фиксированный сервисный взнос:`}

<b>${amountLabel} сум за 1 объявление</b>

Переведите сумму на карту:

<code>${cardNumber}</code>
${cardOwner ? `👤 Получатель: <b>${cardOwner}</b>\n` : ""}${cardBank ? `🏦 Банк: <b>${cardBank}</b>\n` : ""}
${intro ? "📎 Уже перевели? Нажмите «Отправить чек» и прикрепите фото или PDF. Администратор проверит поступление и подтвердит оплату здесь, в боте." : cardNote}`;
}

async function replyProviderSupportCardDetails(ctx, settings = null, serviceId=null, intro = null) {
  await safeReply(ctx, buildProviderSupportCardText(intro), {
    parse_mode: "HTML",
    reply_markup: buildProviderSupportCardKeyboard(serviceId, Boolean(intro)),
  });
}

bot.action("support_project:receipt_hint", async (ctx) => {
  try {
    await safeCb(ctx, "Отправьте чек сообщением в этот чат");
    await safeReply(
      ctx,
      "📎 Прикрепите сюда скриншот или фото чека. После проверки мы продолжим обработку объявления.",
      {
        reply_markup: {
          inline_keyboard: [
            [{ text: "📋 Мои услуги", callback_data: "prov_services:list" }],
            [{ text: "➕ Создать услугу", callback_data: "prov_services:create" }],
          ],
        },
      }
    );
  } catch (e) {
    console.error("[tg-bot] support_project:receipt_hint error:", e?.message || e);
  }
});

bot.action("support_project:skip", async (ctx) => {
  try {
    await safeCb(ctx, "Продолжаем работу с услугами");
    await safeReply(ctx, "Хорошо, продолжаем без поддержки проекта.", {
      reply_markup: {
        inline_keyboard: [
          [{ text: "📋 Мои услуги", callback_data: "prov_services:list" }],
          [{ text: "➕ Создать услугу", callback_data: "prov_services:create" }],
        ],
      },
    });
  } catch (e) {
    console.error("[tg-bot] support_project:skip error:", e?.message || e);
  }
});


async function getProviderClickPhone(providerId) {
  try {
    const pid = Number(providerId || 0);
    if (!pid || !pool) return "";
    await pool.query(`ALTER TABLE providers ADD COLUMN IF NOT EXISTS click_phone TEXT`).catch(() => {});
    const { rows } = await pool.query(
      `SELECT click_phone, phone, contact, telegram_phone FROM providers WHERE id=$1 LIMIT 1`,
      [pid]
    ).catch(async () => {
      return pool.query(`SELECT phone, contact FROM providers WHERE id=$1 LIMIT 1`, [pid]);
    });
    const row = rows?.[0] || {};
    return normalizeClickPhone(row.click_phone || row.phone || row.telegram_phone || row.contact || "");
  } catch {
    return "";
  }
}

async function getClientClickPhone(clientId) {
  try {
    const cid = Number(clientId || 0);
    if (!cid || !pool) return "";

    // click_phone хранит номер, который клиент сам указал именно для Click invoice.
    // Если колонки ещё нет — fallback сохранит старое поведение без падения.
    const { rows } = await pool.query(
      `SELECT click_phone, phone, phone_number, telegram_phone FROM clients WHERE id=$1 LIMIT 1`,
      [cid]
    ).catch(async () => {
      return pool.query(`SELECT phone, phone_number, telegram_phone FROM clients WHERE id=$1 LIMIT 1`, [cid]);
    }).catch(async () => {
      return pool.query(`SELECT phone FROM clients WHERE id=$1 LIMIT 1`, [cid]);
    });

    const row = rows?.[0] || {};
    return normalizeClickPhone(row.click_phone || row.phone || row.phone_number || row.telegram_phone || "");
  } catch {
    return "";
  }
}

async function saveClientClickPhone(clientId, phoneNumber) {
  try {
    const cid = Number(clientId || 0);
    const phone = normalizeClickPhone(phoneNumber);
    if (!cid || !/^998\d{9}$/.test(phone) || !pool) return false;

    await pool.query(`ALTER TABLE clients ADD COLUMN IF NOT EXISTS click_phone TEXT`);
    await pool.query(
      `UPDATE clients
          SET click_phone = $2
        WHERE id = $1`,
      [cid, phone]
    );
    return true;
  } catch (e) {
    console.error("[tg-bot] saveClientClickPhone error:", e?.message || e);
    return false;
  }
}


function isClickClientNotFoundError(err) {
  const msg = String(err?.message || err?.click?.error_note || "").toLowerCase();
  const code = Number(err?.click?.error_code ?? err?.click?.error ?? 0);
  return (
    code === -15 ||
    msg.includes("не является пользователем click") ||
    msg.includes("not click") ||
    msg.includes("client") && msg.includes("click") ||
    msg.includes("пользовател") && msg.includes("click")
  );
}

function buildClickPhoneKeyboard() {
  return {
    keyboard: [[{ text: "📲 Отправить мой Telegram-номер", request_contact: true }]],
    resize_keyboard: true,
    one_time_keyboard: true,
  };
}

async function askClickUnlockPhone(ctx, { clientId, serviceId, amountSum, badPhone = "", reason = "no_phone" } = {}) {
  const cid = Number(clientId || 0);
  const sid = Number(serviceId || 0);
  const amount = Math.trunc(Number(amountSum || 0));

  if (!ctx.session) ctx.session = {};
  ctx.session.pendingClickUnlock = {
    clientId: cid,
    serviceId: sid,
    amountSum: amount,
    badPhone: badPhone ? normalizeClickPhone(badPhone) : "",
    createdAt: Date.now(),
  };
  touchSessionState(ctx, "awaiting_click_unlock_phone");

  const prefix = reason === "not_click_user"
    ? "⚠️ <b>Этот номер не найден среди пользователей Click.</b>"
    : "🟣 <b>Для Click нужен номер, привязанный к Click Up.</b>";

  await safeReply(
    ctx,
    `${prefix}\n\nОтправьте номер в формате:\n<code>998901234567</code>\n\nКнопка ниже отправит ваш Telegram-номер. Нажимайте её только если именно этот номер зарегистрирован в Click Up.`,
    {
      parse_mode: "HTML",
      reply_markup: buildClickPhoneKeyboard(),
    }
  );

  return { ok: false, reason };
}

async function handleClickUnlockPhoneInput(ctx, rawPhone) {
  const pending = ctx.session?.pendingClickUnlock || null;
  if (!pending) return false;

  const phone = normalizeClickPhone(rawPhone);
  if (!/^998\d{9}$/.test(phone)) {
    await safeReply(
      ctx,
      "⚠️ Номер Click должен быть в формате 998901234567. Отправьте номер ещё раз.",
      { reply_markup: buildClickPhoneKeyboard() }
    );
    return true;
  }

  const cid = Number(pending.clientId || 0);
  const sid = Number(pending.serviceId || 0);
  const amount = Math.trunc(Number(pending.amountSum || 0));

  if (!Number.isFinite(cid) || cid <= 0 || !Number.isFinite(sid) || sid <= 0 || !amount) {
    ctx.session.pendingClickUnlock = null;
    ctx.session.state = null;
    await safeReply(ctx, "⚠️ Данные оплаты устарели. Откройте карточку услуги заново.", {
      reply_markup: getClientHomeKeyboard(),
    });
    return true;
  }

  try {
    const result = await sendClickUnlockContactInvoice(ctx, {
      clientId: cid,
      serviceId: sid,
      amountSum: amount,
      phoneNumber: phone,
      fromPhonePrompt: true,
    });

    if (!result?.ok) {
      return true;
    }

    await saveClientClickPhone(cid, phone);
    ctx.session.pendingClickUnlock = null;
    ctx.session.state = null;
  } catch (e) {
    console.error("[tg-bot] click phone invoice error:", e?.message || e);
    if (isClickClientNotFoundError(e)) {
      await askClickUnlockPhone(ctx, {
        clientId: cid,
        serviceId: sid,
        amountSum: amount,
        badPhone: phone,
        reason: "not_click_user",
      });
      return true;
    }
    await safeReply(ctx, "⚠️ Не удалось создать Click-счёт. Проверьте номер Click или попробуйте позже.", {
      reply_markup: getClientHomeKeyboard(),
    });
  }
  return true;
}


async function saveProviderClickPhone(providerId, phone) {
  try {
    const pid = Number(providerId || 0);
    const normalized = normalizeClickPhone(phone);
    if (!pid || !normalized || !pool) return false;
    await pool.query(`ALTER TABLE providers ADD COLUMN IF NOT EXISTS click_phone TEXT`).catch(() => {});
    await pool.query(`UPDATE providers SET click_phone=$2 WHERE id=$1`, [pid, normalized]);
    return true;
  } catch (e) {
    console.error("[tg-bot] saveProviderClickPhone error:", e?.message || e);
    return false;
  }
}

async function askProviderSupportClickPhone(ctx, { providerId, serviceId = null, amountSum, note = "" }) {
  if (!ctx.session) ctx.session = {};
  ctx.session.state = "awaiting_provider_support_click_phone";
  ctx.session.pendingProviderSupportClick = {
    providerId: Number(providerId || 0),
    serviceId: Number(serviceId || 0) || null,
    amountSum: Math.trunc(Number(amountSum || 0)),
  };
  ctx.session._state_ts = Date.now();

  const prefix = note ? `⚠️ <b>${escapeHtml(note)}</b>\n\n` : "";
  await safeReply(
    ctx,
    prefix +
      "🟣 <b>Для Click нужен номер, привязанный к Click Up.</b>\n\n" +
      "Отправьте номер в формате:\n" +
      "<code>998901234567</code>\n\n" +
      "Кнопка ниже отправит ваш Telegram-номер. Нажимайте её только если именно этот номер зарегистрирован в Click Up.",
    {
      parse_mode: "HTML",
      reply_markup: {
        keyboard: [[{ text: "📲 Отправить мой Click-номер", request_contact: true }]],
        resize_keyboard: true,
        one_time_keyboard: true,
      },
    }
  );
}

async function handleProviderSupportClickPhoneInput(ctx, phoneRaw) {
  const pending = ctx.session?.pendingProviderSupportClick || null;
  if (!pending?.providerId || !pending?.amountSum) {
    if (ctx.session) {
      ctx.session.state = null;
      ctx.session.pendingProviderSupportClick = null;
      ctx.session._state_ts = null;
    }
    await safeReply(ctx, "⚠️ Данные платежа устарели. Выберите сумму поддержки заново.", {
      reply_markup: { remove_keyboard: true },
    });
    return true;
  }

  const phone = normalizeClickPhone(phoneRaw);
  if (!phone) {
    await askProviderSupportClickPhone(ctx, {
      providerId: pending.providerId,
      serviceId: pending.serviceId,
      amountSum: pending.amountSum,
      note: "Номер не распознан.",
    });
    return true;
  }

  try {
    const result = await sendClickProviderSupportInvoice(ctx, {
      providerId: pending.providerId,
      serviceId: pending.serviceId,
      amountSum: pending.amountSum,
      phoneOverride: phone,
      promptOnPhoneError: true,
    });

    if (result?.ok) {
      await saveProviderClickPhone(pending.providerId, phone);
      ctx.session.state = null;
      ctx.session.pendingProviderSupportClick = null;
      ctx.session._state_ts = null;
      await safeReply(ctx, "✅ Номер Click сохранён для следующих оплат.", {
        reply_markup: { remove_keyboard: true },
      });
    }
  } catch (e) {
    const msg = e?.click?.error_note || e?.message || "";
    console.error("[tg-bot] provider support click phone input error:", msg);
    await askProviderSupportClickPhone(ctx, {
      providerId: pending.providerId,
      serviceId: pending.serviceId,
      amountSum: pending.amountSum,
      note: "Этот номер не найден среди пользователей Click.",
    });
  }

  return true;
}

async function sendClickProviderSupportInvoice(ctx, { providerId, serviceId = null, amountSum, phoneOverride = "", promptOnPhoneError = true }) {
  const pid = Number(providerId || 0);
  const sid = Number(serviceId || 0) || 0;
  const amount = Math.trunc(Number(amountSum || 0));

  if (!Number.isFinite(pid) || pid <= 0) {
    await safeReply(ctx, "⚠️ Не удалось определить поставщика. Откройте бота через /start.");
    return { ok: false, reason: "bad_provider" };
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    await safeReply(ctx, "⚠️ Некорректная сумма поддержки проекта.");
    return { ok: false, reason: "bad_amount" };
  }

  const phone = normalizeClickPhone(phoneOverride) || await getProviderClickPhone(pid);
  if (!phone) {
    if (promptOnPhoneError) {
      await askProviderSupportClickPhone(ctx, {
        providerId: pid,
        serviceId: sid || null,
        amountSum: amount,
      });
    } else {
      await safeReply(ctx, "⚠️ Для оплаты через Click нужен номер телефона, привязанный к Click.");
    }
    return { ok: false, reason: "no_phone" };
  }

  await ensureTelegramPaymentsTables(pool);
  const supportContext = getProviderSupportContext(ctx);
  const amountMinor = amount * currencyMinorFactor(PAYMENTS_CURRENCY);

  const donationQ = await pool.query(
    `
    INSERT INTO provider_support_donations (
      provider_id, telegram_chat_id, service_id, amount_tiyin,
      status, source, note, expires_at
    )
    VALUES ($1, $2, $3, $4, 'created', 'click_invoice', $5, NOW() + INTERVAL '45 minutes')
    RETURNING id
    `,
    [pid, Number(ctx.from?.id || ctx.chat?.id || 0) || null, sid || null, amountMinor, supportContext]
  );

  const donationId = Number(donationQ.rows?.[0]?.id || 0) || 0;
  const merchantTransId = `tg-support-${pid}-${donationId || Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  let result;
  try {
    result = await createClickOrderAndInvoice(pool, {
      merchantTransId,
      orderType: "support_project",
      actorRole: "provider",
      actorId: pid,
      telegramChatId: Number(ctx.from?.id || ctx.chat?.id || 0) || null,
      serviceId: sid || null,
      donationId: donationId || null,
      amountSum: amount,
      phoneNumber: phone,
      meta: { support_context: supportContext, source: "telegram_bot" },
    });
  } catch (e) {
    const clickNote = e?.click?.error_note || e?.message || "";
    console.error("[tg-bot] provider support click invoice error:", clickNote);
    if (promptOnPhoneError && /клиент|пользовател|phone|номер|CLICK_PHONE/i.test(String(clickNote))) {
      await askProviderSupportClickPhone(ctx, {
        providerId: pid,
        serviceId: sid || null,
        amountSum: amount,
        note: "Этот номер не найден среди пользователей Click.",
      });
      return { ok: false, reason: "click_phone_not_found" };
    }
    throw e;
  }

  await safeReply(
    ctx,
    `🟣 <b>Счёт Click успешно выставлен</b>\n\n📱 Откройте приложение <b>Click Up</b>.\nВ разделе уведомлений уже появился счёт на оплату.\n\n💰 Сумма: <b>${amount.toLocaleString("ru-RU")} сум</b>\n\nПосле оплаты поддержка проекта будет зафиксирована автоматически.`,
    { parse_mode: "HTML" }
  );

  return { ok: true, click: true, invoice: result.invoice };
}

async function sendClickUnlockContactInvoice(ctx, { clientId, serviceId, amountSum, phoneNumber = "", fromPhonePrompt = false }) {
  const cid = Number(clientId || 0);
  const sid = Number(serviceId || 0);
  const amount = Math.trunc(Number(amountSum || 0));

  if (!Number.isFinite(cid) || cid <= 0 || !Number.isFinite(sid) || sid <= 0) {
    await safeReply(ctx, "⚠️ Не удалось подготовить оплату. Откройте карточку услуги заново.");
    return { ok: false, reason: "bad_payload" };
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    await safeReply(ctx, "⚠️ Некорректная сумма открытия контактов.");
    return { ok: false, reason: "bad_amount" };
  }

  const serviceCheck = await validateServiceForTelegramUnlock(pool, sid);
  if (!serviceCheck.ok) {
    await trackTelegramBotEvent('tg_click_unlock_invoice_blocked', {
      clientId: cid,
      serviceId: sid,
      chatId: ctx.from?.id,
      meta: { reason: serviceCheck.reason },
    });
    await safeReply(ctx, "⚠️ Эта услуга уже недоступна для открытия контактов.");
    return { ok: false, reason: serviceCheck.reason };
  }

  const phone = normalizeClickPhone(phoneNumber) || await getClientClickPhone(cid);
  if (!phone) {
    return askClickUnlockPhone(ctx, { clientId: cid, serviceId: sid, amountSum: amount, reason: "no_phone" });
  }

  const settings = await getContactUnlockSettings(pool).catch(() => null);
  const currentPrice = tiyinToSum(settings?.effective_price || 0) || CONTACT_UNLOCK_PRICE || 10000;
  if (currentPrice > 0 && amount !== currentPrice) {
    await safeReply(ctx, "⚠️ Цена открытия изменилась. Откройте карточку услуги заново.");
    return { ok: false, reason: "stale_price" };
  }

  const merchantTransId = `tg-unlock-${cid}-${sid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  let result;
  try {
    result = await createClickOrderAndInvoice(pool, {
      merchantTransId,
      orderType: "unlock_contact",
      actorRole: "client",
      actorId: cid,
      telegramChatId: Number(ctx.from?.id || ctx.chat?.id || 0) || null,
      serviceId: sid,
      amountSum: amount,
      phoneNumber: phone,
      meta: { source: "telegram_bot", provider_id: serviceCheck.service?.provider_id || null },
    });
  } catch (e) {
    if (isClickClientNotFoundError(e)) {
      return askClickUnlockPhone(ctx, {
        clientId: cid,
        serviceId: sid,
        amountSum: amount,
        badPhone: phone,
        reason: "not_click_user",
      });
    }
    throw e;
  }

  await trackTelegramBotEvent('tg_click_unlock_invoice_open', {
    clientId: cid,
    serviceId: sid,
    providerId: serviceCheck.service?.provider_id || null,
    chatId: ctx.from?.id,
    meta: { amount_sum: amount, currency: "UZS", invoice_id: result.invoice?.invoice_id || null },
  });

  await safeReply(
    ctx,
    `🟣 <b>Счёт Click успешно выставлен</b>\n\n📱 Откройте приложение <b>Click Up</b>.\nВ разделе уведомлений уже появился счёт на оплату.\n\n💰 Сумма: <b>${amount.toLocaleString("ru-RU")} сум</b>\n\nПосле успешной оплаты контакты откроются автоматически.`,
    { parse_mode: "HTML", reply_markup: { remove_keyboard: true } }
  );

  return { ok: true, click: true, invoice: result.invoice };
}

async function sendProviderSupportInvoice(ctx, { providerId, serviceId = null, amountSum }) {
  const pid = Number(providerId || 0);
  const sid = Number(serviceId || 0) || 0;
  const amount = Math.trunc(Number(amountSum || 0));

  if (!PAYMENTS_PROVIDER_TOKEN) {
    await safeReply(ctx, "⚠️ Telegram Payme не настроен на сервере.");
    return { ok: false, reason: "no_provider_token" };
  }

  if (ctx.chat?.type !== "private") {
    await safeReply(ctx, "🔒 Поддержать проект через Telegram Payme можно только в личном чате с ботом.");
    return { ok: false, reason: "not_private" };
  }

  if (!Number.isFinite(pid) || pid <= 0) {
    await safeReply(ctx, "⚠️ Не удалось определить поставщика. Откройте бота через /start.");
    return { ok: false, reason: "bad_provider" };
  }

  if (!Number.isFinite(amount) || amount <= 0) {
    await safeReply(ctx, "⚠️ Некорректная сумма поддержки проекта.");
    return { ok: false, reason: "bad_amount" };
  }

  const supportContext = getProviderSupportContext(ctx);
  const amountMinor = amount * currencyMinorFactor(PAYMENTS_CURRENCY);

  await ensureTelegramPaymentsTables(pool);

  const donationQ = await pool.query(
    `
    INSERT INTO provider_support_donations (
      provider_id,
      telegram_chat_id,
      service_id,
      amount_tiyin,
      status,
      source,
      note,
      expires_at
    )
    VALUES ($1, $2, $3, $4, 'created', 'telegram_invoice', $5, NOW() + INTERVAL '30 minutes')
    RETURNING id
    `,
    [
      pid,
      Number(ctx.from?.id || ctx.chat?.id || 0) || null,
      sid || null,
      amountMinor,
      supportContext,
    ]
  );

  const donationId = Number(donationQ.rows?.[0]?.id || 0) || 0;
  const payload = `support_project:${pid}:${sid}:${amount}:${donationId}:${Date.now()}`;

  await pool.query(
    `
    INSERT INTO telegram_payments (
      status, payment_type, service_id, invoice_payload,
      amount_minor, amount_sum, currency, source, meta
    )
    VALUES ('created', 'provider_support', $1, $2, $3, $4, $5, 'telegram_bot', $6::jsonb)
    `,
    [
      sid || null,
      payload,
      amountMinor,
      amount,
      String(PAYMENTS_CURRENCY || "UZS"),
      JSON.stringify({
        provider_id: pid,
        service_id: sid || null,
        donation_id: donationId || null,
        support_context: supportContext,
        source: "telegram_invoice",
        stage: "invoice_created",
      }),
    ]
  );

  await safeReply(ctx, PAYME_CARD_ONLY_HINT, { parse_mode: "HTML" });

  await ctx.telegram.sendInvoice(ctx.chat.id, {
    title: "❤️ Поддержка проекта",
    description: "Добровольный вклад в развитие Bot Otkaznyx Turov",
    payload,
    provider_token: PAYMENTS_PROVIDER_TOKEN,
    currency: PAYMENTS_CURRENCY,
    prices: [
      {
        label: "Развитие Bot Otkaznyx Turov",
        amount: amountMinor,
      },
    ],
    start_parameter: "provider_support",
  });

  return { ok: true };
}

async function resolveProviderForSupportAction(ctx) {
  const telegramChatId = getActorId(ctx) || ctx.from?.id || null;
  const providerId = await resolveProviderIdByTelegramChatId(telegramChatId);
  if (!providerId) {
    await safeReply(ctx, "⚠️ Не удалось определить ваш аккаунт поставщика. Откройте бота через /start.");
    return null;
  }
  return providerId;
}

bot.action(/^support_project:pay_payme:(\d+):(\d+)$/, async (ctx) => {
  try {
    await safeCb(ctx);
    if (await getProviderSupportPaymentModeFromDb() !== PROVIDER_SUPPORT_PAYMENT_MODE_PAYME_CLICK) {
      await replyProviderSupportCardDetails(ctx);
      return;
    }

    const amountSum = Number(ctx.match?.[1] || 0);
    const serviceId = Number(ctx.match?.[2] || 0) || null;
    const providerId = await resolveProviderForSupportAction(ctx);
    if (!providerId) return;

    await sendProviderSupportInvoice(ctx, { providerId, serviceId, amountSum });
  } catch (e) {
    console.error("[tg-bot] support_project:pay_payme error:", e?.message || e);
    await safeReply(ctx, "⚠️ Не удалось обработать поддержку проекта. Попробуйте позже.");
  }
});

bot.action(/^support_project:pay_click:(\d+):(\d+)$/, async (ctx) => {
  try {
    await safeCb(ctx);
    if (await getProviderSupportPaymentModeFromDb() !== PROVIDER_SUPPORT_PAYMENT_MODE_PAYME_CLICK) {
      await replyProviderSupportCardDetails(ctx);
      return;
    }

    const amountSum = Number(ctx.match?.[1] || 0);
    const serviceId = Number(ctx.match?.[2] || 0) || null;
    const providerId = await resolveProviderForSupportAction(ctx);
    if (!providerId) return;

    await sendClickProviderSupportInvoice(ctx, { providerId, serviceId, amountSum });
  } catch (e) {
    console.error("[tg-bot] support_project:pay_click error:", e?.click?.error_note || e?.message || e);
    await safeReply(ctx, "⚠️ Не удалось обработать поддержку проекта. Попробуйте позже.");
  }
});

// Backward compatibility for old buttons already sent before this update.
bot.action(/^support_project:pay:(\d+):(\d+)$/, async (ctx) => {
  try {
    await safeCb(ctx);
    if (await getProviderSupportPaymentModeFromDb() !== PROVIDER_SUPPORT_PAYMENT_MODE_PAYME_CLICK) {
      await replyProviderSupportCardDetails(ctx);
      return;
    }

    const amountSum = Number(ctx.match?.[1] || 0);
    const serviceId = Number(ctx.match?.[2] || 0) || null;
    const providerId = await resolveProviderForSupportAction(ctx);
    if (!providerId) return;

    await sendProviderSupportInvoice(ctx, { providerId, serviceId, amountSum });
  } catch (e) {
    console.error("[tg-bot] support_project:pay legacy error:", e?.message || e);
    await safeReply(ctx, "⚠️ Не удалось обработать поддержку проекта. Попробуйте позже.");
  }
});

async function sendUnlockedServiceCard(ctx, serviceId) {
  try {
    const { data } = await axios.get(`/api/telegram/service/${serviceId}`, {
      params: { role: "client", chatId: ctx.from?.id },
    });

    if (!data?.success || !data?.service) {
      await safeReply(ctx, "✅ Контакты открыты. Откройте карточку услуги повторно, чтобы увидеть контакты.");
      return;
    }

    const svc = data.service;
    const category = String(svc.category || svc.type || "refused_tour").trim().toLowerCase();
    const { text, photoUrl, serviceUrl, kbExtra } = buildServiceMessage(svc, category, "client", {
      additionalContact: ctx.chat?.type === "private" ? await getPublishedAdditionalContact(serviceId) : "",
      unlocked: true,
      isInline: false,
      forceRefused: String(category || "").startsWith("refused_") || category === "author_tour",
    });

    const kb = kbExtra?.replaceDefault && kbExtra?.inline_keyboard?.length
      ? { inline_keyboard: kbExtra.inline_keyboard }
      : {
          inline_keyboard: [
            ...(kbExtra?.inline_keyboard?.length ? kbExtra.inline_keyboard : []),
            [{ text: "🌐 Подробнее на сайте", url: serviceUrl }],
            [{ text: "💬 Быстрый запрос", callback_data: `quick:${serviceId}` }],
          ],
        };

    if (photoUrl) {
      await safeReplyWithPhoto(ctx, photoUrl, text, {
        parse_mode: "HTML",
        reply_markup: kb,
      });
    } else {
      await safeReply(ctx, text, {
        parse_mode: "HTML",
        reply_markup: kb,
        disable_web_page_preview: true,
      });
    }
  } catch (e) {
    console.error("[tg-bot] sendUnlockedServiceCard error:", e?.message || e);
    await safeReply(ctx, "✅ Контакты открыты. Откройте карточку услуги повторно, чтобы увидеть контакты.");
  }
}


async function ensureTelegramPaymentsTables(poolArg = pool) {
  if (!poolArg) return false;

  await poolArg.query(`
    CREATE TABLE IF NOT EXISTS telegram_payments (
      id BIGSERIAL PRIMARY KEY,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      processed_at TIMESTAMPTZ,
      status TEXT NOT NULL DEFAULT 'created',
      payment_type TEXT NOT NULL,
      client_id BIGINT,
      service_id BIGINT,
      invoice_payload TEXT,
      telegram_payment_charge_id TEXT,
      provider_payment_charge_id TEXT,
      amount_minor BIGINT NOT NULL DEFAULT 0,
      amount_sum BIGINT NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'UZS',
      source TEXT NOT NULL DEFAULT 'telegram_bot',
      error TEXT,
      meta JSONB NOT NULL DEFAULT '{}'::jsonb
    )
  `);

  await poolArg.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS ux_telegram_payments_tg_charge
    ON telegram_payments (telegram_payment_charge_id)
    WHERE telegram_payment_charge_id IS NOT NULL AND telegram_payment_charge_id <> ''
  `);

  await poolArg.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS ux_telegram_payments_provider_charge
    ON telegram_payments (provider_payment_charge_id)
    WHERE provider_payment_charge_id IS NOT NULL AND provider_payment_charge_id <> ''
  `);

  await poolArg.query(`CREATE INDEX IF NOT EXISTS idx_telegram_payments_client ON telegram_payments (client_id, created_at DESC)`);
  await poolArg.query(`CREATE INDEX IF NOT EXISTS idx_telegram_payments_service ON telegram_payments (service_id, created_at DESC)`);
  await poolArg.query(`CREATE INDEX IF NOT EXISTS idx_telegram_payments_status ON telegram_payments (status, created_at DESC)`);

  return true;
}

function parseTelegramPaymentPayload(payload) {
  const raw = String(payload || '').trim();
  const parts = raw.split(':');
  const paymentType = String(parts[0] || '').trim();

  if (paymentType === 'contact_topup') {
    return {
      ok: true,
      raw,
      paymentType,
      clientId: Number(parts[1] || 0),
      amountSum: Number(parts[2] || 0),
      serviceId: null,
      ts: Number(parts[3] || 0),
    };
  }

  if (paymentType === 'unlock_contact') {
    return {
      ok: true,
      raw,
      paymentType,
      clientId: Number(parts[1] || 0),
      serviceId: Number(parts[2] || 0),
      amountSum: Number(parts[3] || 0),
      ts: Number(parts[4] || 0),
    };
  }

  if (paymentType === 'support_project') {
    const hasDonationId = parts.length >= 6;
    return {
      ok: true,
      raw,
      paymentType,
      providerId: Number(parts[1] || 0),
      serviceId: Number(parts[2] || 0) || null,
      amountSum: Number(parts[3] || 0),
      donationId: hasDonationId ? Number(parts[4] || 0) || null : null,
      ts: Number(parts[hasDonationId ? 5 : 4] || 0),
    };
  }

  return { ok: false, raw, paymentType, reason: 'unsupported_payload' };
}

function validateTelegramPaymentAmount({ parsed, totalAmountMinor, currency }) {
  const expectedSum = Math.trunc(Number(parsed?.amountSum || 0));
  const actualMinor = Math.trunc(Number(totalAmountMinor || 0));
  const expectedCurrency = String(PAYMENTS_CURRENCY || "UZS").toUpperCase();
  const actualCurrency = String(currency || "").toUpperCase();
  const factor = currencyMinorFactor(expectedCurrency);
  const expectedMinor = expectedSum * factor;

  if (!Number.isFinite(expectedSum) || expectedSum <= 0) {
    return {
      ok: false,
      reason: "bad_payload_amount",
      expectedSum,
      expectedMinor,
      actualMinor,
      actualCurrency,
      expectedCurrency,
    };
  }

  if (actualCurrency !== expectedCurrency) {
    return {
      ok: false,
      reason: "currency_mismatch",
      expectedSum,
      expectedMinor,
      actualMinor,
      actualCurrency,
      expectedCurrency,
    };
  }

  if (!Number.isFinite(actualMinor) || actualMinor !== expectedMinor) {
    return {
      ok: false,
      reason: "amount_mismatch",
      expectedSum,
      expectedMinor,
      actualMinor,
      actualCurrency,
      expectedCurrency,
    };
  }

  return {
    ok: true,
    expectedSum,
    expectedMinor,
    actualMinor,
    actualCurrency,
    expectedCurrency,
  };
}

async function trackTelegramBotEvent(eventName, {
  clientId = null,
  serviceId = null,
  providerId = null,
  chatId = null,
  source = 'telegram_bot',
  meta = {},
} = {}) {
  try {
    if (!pool) return false;

    await pool.query(`
      CREATE TABLE IF NOT EXISTS activity_events (
        id BIGSERIAL PRIMARY KEY,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        actor_role TEXT,
        actor_id BIGINT,
        actor_name TEXT,
        actor_phone TEXT,
        session_id TEXT,
        event_type TEXT NOT NULL,
        event_name TEXT NOT NULL,
        page_path TEXT,
        page_title TEXT,
        element_text TEXT,
        element_tag TEXT,
        element_role TEXT,
        element_href TEXT,
        service_id BIGINT,
        provider_id BIGINT,
        client_id BIGINT,
        source TEXT,
        user_agent TEXT,
        ip INET,
        meta JSONB NOT NULL DEFAULT '{}'::jsonb
      )
    `);

    await pool.query(
      `
      INSERT INTO activity_events (
        actor_role, actor_id, event_type, event_name,
        service_id, provider_id, client_id, source, meta
      )
      VALUES ('client', $1, 'telegram_payment', $2, $3, $4, $5, $6, $7::jsonb)
      `,
      [
        clientId || chatId || null,
        String(eventName || 'telegram_event'),
        serviceId || null,
        providerId || null,
        clientId || null,
        source,
        JSON.stringify({ chat_id: chatId || null, ...meta }),
      ]
    );

    return true;
  } catch (e) {
    console.error('[tg-bot] trackTelegramBotEvent error:', e?.message || e);
    return false;
  }
}

async function sendRefusedTourColleaguePrice(ctx, serviceId) {
  if (ctx.chat?.type !== "private" || !ctx.from?.id || ctx.chat.id !== ctx.from.id) {
    return;
  }

  const providerId = await resolveProviderIdByTelegramChatId(ctx.from.id, {
    action: "view_refused_tour_colleague_price",
  });
  if (!providerId) {
    await ctx.reply("Цена для коллег доступна только поставщикам с привязанным аккаунтом Travella.");
    return;
  }

  const { service } = await validateServiceForTelegramUnlock(pool, serviceId);
  if (service?.category !== "refused_tour" || !isServiceActual(service.details, service)) {
    await ctx.reply("Отказной тур недоступен или снят с публикации.");
    return;
  }

  const details = parseDetailsAny(service.details);
  const price = firstNonEmptyValue(details.netPrice, details.price, service.price);
  const amount = Number(price.replace(/\s/g, "").replace(",", "."));
  if (!Number.isFinite(amount) || amount <= 0) {
    await ctx.reply(`Цена для коллег по туру #R${service.id} не указана.`);
    return;
  }

  const basis = { person: " за 1 человека", total: " за пакет", room: " за номер" }[details.priceBasis] || "";
  await ctx.reply(
    `🤝 Цена для коллег · отказной тур #R${service.id}\n${formatPriceWithCurrency(price)}${basis}`,
    { protect_content: true }
  );
}

async function validateServiceForTelegramUnlock(poolArg, serviceId) {
  const sid = Number(serviceId);
  if (!poolArg || !Number.isFinite(sid) || sid <= 0) {
    return { ok: false, reason: 'bad_service_id' };
  }

  const { rows } = await poolArg.query(
    `
    SELECT
      s.id,
      s.provider_id,
      s.status,
      s.expiration_at,
      s.deleted_at,
      s.title,
      s.category,
      s.price,
      s.details
    FROM services s
    JOIN providers p ON p.id = s.provider_id
    WHERE s.id = $1
      AND s.deleted_at IS NULL
      AND s.status IN ('published', 'approved', 'active')
      AND COALESCE(LOWER(s.moderation_status), 'approved') IN ('approved', 'published', 'active')
      AND (s.expiration_at IS NULL OR s.expiration_at > NOW())
      AND COALESCE(NULLIF(LOWER(s.details->>'isActive'), ''), 'true') <> 'false'
    LIMIT 1
    `,
    [sid]
  );

  const service = rows?.[0] || null;
  if (!service) return { ok: false, reason: 'service_not_available' };
  return { ok: true, service };
}

async function markTelegramPaymentFailed({ parsed, sp = {}, error }) {
  try {
    if (!pool) return false;
    await ensureTelegramPaymentsTables(pool);
    await pool.query(
      `
      INSERT INTO telegram_payments (
        status, payment_type, client_id, service_id, invoice_payload,
        telegram_payment_charge_id, provider_payment_charge_id,
        amount_minor, amount_sum, currency, error, meta
      )
      VALUES ('failed', $1, $2, $3, $4, NULLIF($5,''), NULLIF($6,''), $7, $8, $9, $10, $11::jsonb)
      ON CONFLICT (telegram_payment_charge_id)
      WHERE telegram_payment_charge_id IS NOT NULL AND telegram_payment_charge_id <> ''
      DO UPDATE SET status='failed', error=EXCLUDED.error, meta=telegram_payments.meta || EXCLUDED.meta, processed_at=NOW()
      `,
      [
        parsed?.paymentType || 'unknown',
        parsed?.clientId || null,
        parsed?.serviceId || null,
        parsed?.raw || sp?.invoice_payload || null,
        String(sp?.telegram_payment_charge_id || ''),
        String(sp?.provider_payment_charge_id || ''),
        Number(sp?.total_amount || 0),
        parsed?.amountSum || 0,
        String(sp?.currency || PAYMENTS_CURRENCY || 'UZS'),
        String(error?.message || error || 'unknown_error').slice(0, 500),
        JSON.stringify({ error_stack: String(error?.stack || '').slice(0, 2000) }),
      ]
    );
    return true;
  } catch (e) {
    console.error('[tg-bot] markTelegramPaymentFailed error:', e?.message || e);
    return false;
  }
}

async function getUnlockPaymentPreview(ctx, serviceId) {
  const sid = Number(serviceId);
  const out = { title: "Контакты поставщика", photoUrl: null, service: null };

  try {
    const { data } = await axios.get(`/api/telegram/service/${sid}`, {
      params: { role: "client", chatId: ctx.from?.id },
    });

    if (data?.success && data?.service) {
      const svc = data.service;
      const category = String(svc.category || "").toLowerCase();
      const d = parseDetailsAny(svc.details);
      const pickedTitle =
        svc.title ||
        d.title ||
        d.hotelName ||
        d.hotel ||
        d.directionCountry ||
        "Контакты поставщика";

      out.title = String(pickedTitle || out.title).trim() || out.title;
      out.service = svc;

      try {
        const built = buildServiceMessage(svc, category, "client", {
          unlocked: false,
          isInline: false,
          forceRefused: String(category || "").startsWith("refused_") || category === "author_tour",
        });
        if (built?.photoUrl) out.photoUrl = built.photoUrl;
      } catch {}

      return out;
    }
  } catch (e) {
    console.error("[tg-bot] getUnlockPaymentPreview service error:", e?.message || e);
  }

  try {
    const brief = await fetchServiceBrief(sid);
    if (brief?.title) out.title = String(brief.title).trim() || out.title;
  } catch {}

  return out;
}

function buildUnlockPaywallText({ title, balanceSum, priceSum }) {
  const bal = Number(balanceSum || 0).toLocaleString("ru-RU");
  const price = Number(priceSum || 0).toLocaleString("ru-RU");
  const safeTitle = escapeHtml(truncate(title || "Контакты поставщика", 90));

  return (
    `🔓 <b>Открытие контактов поставщика</b>\n\n` +
    `📌 <b>${safeTitle}</b>\n\n` +
    `<b>После оплаты вы сразу получите:</b>\n` +
    `📞 телефон поставщика\n` +
    `💬 Telegram / прямую связь\n` +
    `⚡ возможность быстро забронировать вариант без ожидания\n\n` +
    `🔥 Отказные предложения часто уходят быстро — лучше связаться сразу после открытия контактов.\n\n` +
    `💰 Ваш баланс: <b>${bal}</b> сум\n` +
    `🔐 Стоимость открытия: <b>${price}</b> сум\n\n` +
    `💳 <b>Выберите удобный способ оплаты:</b>\n` +
    `Payme — мгновенная оплата картой\n` +
    `Click — счёт придёт в приложение Click Up\n\n` +
    `✅ Контакты откроются автоматически после успешной оплаты.`
  );
}

async function sendUnlockPaywallCard(ctx, { serviceId, balanceSum, priceSum }) {
  const preview = await getUnlockPaymentPreview(ctx, serviceId);
  const price = Number(priceSum || 0).toLocaleString("ru-RU");
  const text = buildUnlockPaywallText({
    title: preview.title,
    balanceSum,
    priceSum,
  });

  const paymentRows = [];
  if (PAYMENTS_PROVIDER_TOKEN) {
    paymentRows.push([{ text: `💳 Payme · оплатить картой (${price} сум)`, callback_data: `unlock:pay:${serviceId}` }]);
  } else {
    paymentRows.push([{ text: "💳 Пополнить баланс", url: `${SITE_URL}/client/balance` }]);
  }
  if (isClickConfigured()) {
    paymentRows.push([{ text: `🟣 Click · выставить счёт (${price} сум)`, callback_data: `unlock:click:${serviceId}` }]);
  }

  const replyMarkup = {
    inline_keyboard: [
      ...paymentRows,
      [{ text: "🔄 Повторить открытие", callback_data: "balance:retry" }],
    ],
  };

  if (preview.photoUrl) {
    await safeReplyWithPhoto(ctx, preview.photoUrl, text, {
      parse_mode: "HTML",
      reply_markup: replyMarkup,
    });
    return;
  }

  await safeReply(ctx, text, {
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: replyMarkup,
  });
}

async function sendUnlockContactInvoice(ctx, { clientId, serviceId, amountSum }) {
  const cid = Number(clientId);
  const sid = Number(serviceId);
  const amount = Math.trunc(Number(amountSum || 0));

  if (!PAYMENTS_PROVIDER_TOKEN) {
    await safeReply(ctx, "⚠️ Telegram Payme не настроен на сервере.");
    return { ok: false, reason: "no_provider_token" };
  }
  if (!Number.isFinite(cid) || cid <= 0 || !Number.isFinite(sid) || sid <= 0) {
    await safeReply(ctx, "⚠️ Не удалось подготовить оплату. Откройте карточку услуги заново.");
    return { ok: false, reason: "bad_payload" };
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    await safeReply(ctx, "⚠️ Некорректная сумма открытия контактов.");
    return { ok: false, reason: "bad_amount" };
  }

  const serviceCheck = await validateServiceForTelegramUnlock(pool, sid);
  if (!serviceCheck.ok) {
    await trackTelegramBotEvent('tg_unlock_invoice_blocked', {
      clientId: cid,
      serviceId: sid,
      chatId: ctx.from?.id,
      meta: { reason: serviceCheck.reason },
    });
    await safeReply(ctx, "⚠️ Эта услуга уже недоступна для открытия контактов.");
    return { ok: false, reason: serviceCheck.reason };
  }

  const preview = await getUnlockPaymentPreview(ctx, sid);
  const invoiceTitle = "🔥 Контакты поставщика";
  const invoiceDescription = truncate(
    `${preview.title || "Услуга"} · телефон и Telegram поставщика откроются сразу после оплаты`,
    255
  );

  const payload = `unlock_contact:${cid}:${sid}:${amount}:${Date.now()}`;

  await ctx.telegram.sendInvoice(ctx.chat.id, {
    title: invoiceTitle,
    description: invoiceDescription,
    payload,
    provider_token: PAYMENTS_PROVIDER_TOKEN,
    currency: PAYMENTS_CURRENCY,
    prices: [
      {
        label: "Доступ к телефону и Telegram поставщика",
        amount: amount * currencyMinorFactor(PAYMENTS_CURRENCY),
      },
    ],
    start_parameter: `unlock_${sid}`,
  });

  await trackTelegramBotEvent('tg_unlock_invoice_open', {
    clientId: cid,
    serviceId: sid,
    providerId: serviceCheck.service?.provider_id || null,
    chatId: ctx.from?.id,
    meta: { amount_sum: amount, currency: PAYMENTS_CURRENCY, payload_type: 'unlock_contact' },
  });

  return { ok: true };
}


async function notifyProviderAboutContactUnlock({ serviceId, clientId, paidAmount, source = "telegram_payment" }) {
  try {
    if (!pool) return false;
    const sid = Number(serviceId);
    const cid = Number(clientId);
    if (!Number.isFinite(sid) || sid <= 0 || !Number.isFinite(cid) || cid <= 0) return false;

    const serviceQ = await pool.query(
      `
      SELECT
        s.id,
        s.title,
        s.category,
        p.id AS provider_id,
        p.telegram_refused_chat_id, p.telegram_web_chat_id, p.telegram_chat_id, p.tg_chat_id
      FROM services s
      JOIN providers p ON p.id = s.provider_id
      WHERE s.id = $1
      LIMIT 1
      `,
      [sid]
    );

    const service = serviceQ.rows?.[0];
    const { notificationChat, notificationToken } = require("../utils/notificationBot");
    const providerChatId = notificationChat(service || {}, service?.category);
    if (!providerChatId) return false;

    const clientQ = await pool.query(`SELECT to_jsonb(c) AS data FROM clients c WHERE c.id=$1 LIMIT 1`, [cid]);
    const c = clientQ.rows?.[0]?.data || {};
    const clientName =
      c.name ||
      c.full_name ||
      [c.first_name, c.last_name].filter(Boolean).join(" ").trim() ||
      c.phone ||
      `Client #${cid}`;
    const clientPhone = c.phone || c.phone_number || "";
    const clientTelegram = c.telegram || c.telegram_username || c.username || "";
    const title = service?.title || `Услуга #${sid}`;
    const serviceUrl = `${SITE_URL}/dashboard/finance?from=tg&service_id=${sid}`;

    const lines = [
      `🔥 <b>Клиент открыл контакты</b>`,
      ``,
      `📦 <b>Услуга:</b> #${sid} · ${escapeHtml(title)}`,
      `👤 <b>Клиент:</b> ${escapeHtml(clientName)}`,
    ];

    if (clientPhone) lines.push(`☎️ <b>Телефон:</b> <code>${escapeHtml(clientPhone)}</code>`);
    if (clientTelegram) lines.push(`💬 <b>Telegram:</b> ${escapeHtml(String(clientTelegram).startsWith("@") ? clientTelegram : `@${clientTelegram}`)}`);
    if (paidAmount) lines.push(`💳 <b>Оплачено за открытие:</b> ${Number(paidAmount || 0).toLocaleString("ru-RU")} сум`);

    lines.push(``, `⚡ Ответьте быстрее — клиент уже проявил прямой интерес.`);

    await require("../utils/telegram").tgSend(providerChatId, lines.join("\n"), {
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: {
        inline_keyboard: [
          [{ text: "📈 Открыть CRM", url: serviceUrl }],
        ],
      },
    }, notificationToken(service.category), true);

    await trackTelegramBotEvent('tg_provider_unlock_notified', {
      clientId: cid,
      serviceId: sid,
      providerId: Number(service?.provider_id || 0) || null,
      chatId: providerChatId,
      meta: { source },
    });
    return true;
  } catch (e) {
    console.error("[tg-bot] notifyProviderAboutContactUnlock error:", e?.message || e);
    return false;
  }
}

// Telegram Payments: acknowledge checkout
bot.on("pre_checkout_query", async (ctx) => {
  try {
    const q = ctx.preCheckoutQuery;
    const parsed = parseTelegramPaymentPayload(q?.invoice_payload || "");

    if (!parsed.ok) {
      await ctx.answerPreCheckoutQuery(false, "Некорректный платеж. Откройте оплату заново.");
      return;
    }

    if (parsed.paymentType === "support_project") {
      const amountCheck = validateTelegramPaymentAmount({
        parsed,
        totalAmountMinor: q?.total_amount,
        currency: q?.currency,
      });

      if (!amountCheck.ok) {
        console.warn("[tg-bot] provider support pre_checkout amount rejected", {
          reason: amountCheck.reason,
          payload: parsed.raw,
          expectedMinor: amountCheck.expectedMinor,
          actualMinor: amountCheck.actualMinor,
          expectedCurrency: amountCheck.expectedCurrency,
          actualCurrency: amountCheck.actualCurrency,
        });
        await ctx.answerPreCheckoutQuery(false, "Сумма платежа изменилась. Выберите сумму заново.");
        return;
      }

      const providerId = await resolveProviderIdByTelegramChatId(ctx.from?.id);
      if (!providerId || Number(providerId) !== Number(parsed.providerId)) {
        await ctx.answerPreCheckoutQuery(false, "Поставщик не найден. Откройте бот через /start.");
        return;
      }
    }

    if (parsed.paymentType === "unlock_contact") {
      const clientRow = await getClientRowByChatId(pool, ctx.from?.id);
      if (!clientRow?.id || Number(clientRow.id) !== Number(parsed.clientId)) {
        await ctx.answerPreCheckoutQuery(false, "Клиент не найден. Откройте бот через /start.");
        return;
      }

      const amountCheck = validateTelegramPaymentAmount({
        parsed,
        totalAmountMinor: q?.total_amount,
        currency: q?.currency,
      });
      if (!amountCheck.ok) {
        console.warn("[tg-bot] pre_checkout amount rejected", {
          reason: amountCheck.reason,
          payload: parsed.raw,
          expectedMinor: amountCheck.expectedMinor,
          actualMinor: amountCheck.actualMinor,
          expectedCurrency: amountCheck.expectedCurrency,
          actualCurrency: amountCheck.actualCurrency,
        });
        await ctx.answerPreCheckoutQuery(false, "Сумма платежа изменилась. Откройте оплату заново.");
        return;
      }

      const serviceCheck = await validateServiceForTelegramUnlock(pool, parsed.serviceId);
      if (!serviceCheck.ok) {
        await ctx.answerPreCheckoutQuery(false, "Эта услуга уже недоступна.");
        return;
      }

      const settings = await getContactUnlockSettings(pool).catch(() => null);
      const currentPrice = Math.trunc(Number(settings?.effective_price ?? CONTACT_UNLOCK_PRICE ?? 0));
      if (currentPrice > 0 && Number(parsed.amountSum) !== currentPrice) {
        console.warn("[tg-bot] pre_checkout stale invoice rejected", {
          payloadAmount: parsed.amountSum,
          currentPrice,
          serviceId: parsed.serviceId,
          clientId: parsed.clientId,
        });
        await ctx.answerPreCheckoutQuery(false, "Цена открытия изменилась. Откройте оплату заново.");
        return;
      }
    }

    await ctx.answerPreCheckoutQuery(true);
  } catch (e) {
    console.error("[tg-bot] pre_checkout_query error:", e?.message || e);
    try { await ctx.answerPreCheckoutQuery(false, "Ошибка оплаты. Попробуйте позже."); } catch {}
  }
});

// Telegram Payments: credit balance or unlock contacts on successful payment
bot.on("successful_payment", async (ctx) => {
  const sp = ctx.message?.successful_payment;
  let parsed = null;

  try {
    if (!sp) return;

    const chatId = ctx.from?.id;
    if (!chatId) return;

    parsed = parseTelegramPaymentPayload(sp.invoice_payload || "");
    if (!parsed.ok) return;

    if (parsed.paymentType !== "contact_topup" && parsed.paymentType !== "unlock_contact" && parsed.paymentType !== "support_project") return;

    const factor = currencyMinorFactor(sp.currency || PAYMENTS_CURRENCY);
    const paidMinor = Number(sp.total_amount || 0);
    const paidMajor = factor > 0 ? Math.trunc(paidMinor / factor) : Math.trunc(paidMinor);

    await ensureTelegramPaymentsTables(pool);

    if (parsed.paymentType === "support_project") {
      const amountCheck = validateTelegramPaymentAmount({
        parsed,
        totalAmountMinor: sp.total_amount,
        currency: sp.currency,
      });

      const providerId = await resolveProviderIdByTelegramChatId(chatId);
      if (!providerId || Number(providerId) !== Number(parsed.providerId)) {
        await trackTelegramBotEvent("tg_provider_support_payment_failed", {
          providerId: Number(parsed.providerId || 0) || null,
          serviceId: Number(parsed.serviceId || 0) || null,
          chatId,
          meta: { reason: "provider_mismatch", payload: parsed.raw },
        });
        await safeReply(ctx, "⚠️ Оплата получена, но аккаунт поставщика не совпал. Мы видим платеж и проверим его вручную.");
        return;
      }

      if (!amountCheck.ok) {
        await trackTelegramBotEvent("tg_provider_support_payment_failed", {
          providerId,
          serviceId: Number(parsed.serviceId || 0) || null,
          chatId,
          meta: {
            reason: amountCheck.reason,
            expected_amount_sum: amountCheck.expectedSum,
            expected_amount_minor: amountCheck.expectedMinor,
            paid_amount_minor: amountCheck.actualMinor,
            expected_currency: amountCheck.expectedCurrency,
            paid_currency: amountCheck.actualCurrency,
          },
        });
        await safeReply(ctx, "⚠️ Оплата получена, но сумма не совпала с ожидаемой. Мы видим платеж и проверим его вручную.");
        return;
      }

      const amountSum = Math.trunc(Number(parsed.amountSum || paidMajor || 0));
      const serviceId = Number(parsed.serviceId || 0) || null;
      const chargeId = String(sp.telegram_payment_charge_id || "");
      const providerChargeId = String(sp.provider_payment_charge_id || "");
      const lockKey = chargeId || providerChargeId || parsed.raw || `tg_support:${providerId}:${Date.now()}`;

      const tx = await pool.connect();
      try {
        await tx.query("BEGIN");
        await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`telegram_payment:${lockKey}`]);

        const duplicate = await tx.query(
          `
          SELECT id, status
            FROM telegram_payments
           WHERE ($1 <> '' AND telegram_payment_charge_id = $1)
              OR ($2 <> '' AND provider_payment_charge_id = $2)
           LIMIT 1
          `,
          [chargeId, providerChargeId]
        );

        if (duplicate.rowCount && String(duplicate.rows[0].status || "") === "succeeded") {
          await tx.query("COMMIT");
          await safeReply(ctx, "ℹ️ Этот платеж поддержки уже был обработан. Спасибо!");
          return;
        }

        await tx.query(
          `
          INSERT INTO telegram_payments (
            status, payment_type, service_id, invoice_payload,
            telegram_payment_charge_id, provider_payment_charge_id,
            amount_minor, amount_sum, currency, source, meta
          )
          VALUES ('succeeded', 'provider_support', $1, $2, NULLIF($3,''), NULLIF($4,''), $5, $6, $7, 'telegram_bot', $8::jsonb)
          ON CONFLICT (telegram_payment_charge_id)
          WHERE telegram_payment_charge_id IS NOT NULL AND telegram_payment_charge_id <> ''
          DO UPDATE SET
            status='succeeded',
            processed_at=NOW(),
            error=NULL,
            meta=telegram_payments.meta || EXCLUDED.meta
          `,
          [
            serviceId,
            parsed.raw,
            chargeId,
            providerChargeId,
            paidMinor,
            amountSum,
            String(sp.currency || PAYMENTS_CURRENCY || "UZS"),
            JSON.stringify({
              provider_id: providerId,
              service_id: serviceId,
              donation_id: Number(parsed.donationId || 0) || null,
              source: "telegram_invoice",
              successful_payment: sp,
            }),
          ]
        );

        await tx.query(
          `
          UPDATE telegram_payments
             SET status='succeeded', processed_at=NOW(), error=NULL
           WHERE invoice_payload = $1
          `,
          [parsed.raw]
        );

        if (Number(parsed.donationId || 0) > 0) {
          await tx.query(
            `
            UPDATE provider_support_donations
               SET status='paid',
                   paid_at=COALESCE(paid_at, NOW()),
                   updated_at=NOW(),
                   payme_id=COALESCE(NULLIF(payme_id,''), NULLIF($2,'')),
                   source='telegram_invoice',
                   note=COALESCE(NULLIF(note,''), 'telegram_invoice')
             WHERE id=$1
            `,
            [Number(parsed.donationId), chargeId || providerChargeId || null]
          );
        } else {
          await tx.query(
            `
            INSERT INTO provider_support_donations (
              provider_id,
              telegram_chat_id,
              service_id,
              amount_tiyin,
              payme_id,
              status,
              source,
              note,
              paid_at,
              updated_at
            )
            VALUES ($1,$2,$3,$4,NULLIF($5,''),'paid','telegram_invoice','legacy_telegram_invoice',NOW(),NOW())
            `,
            [
              providerId,
              chatId,
              serviceId,
              paidMinor,
              chargeId || providerChargeId || "",
            ]
          );
        }

        await tx.query("COMMIT");
      } catch (e) {
        try { await tx.query("ROLLBACK"); } catch {}
        throw e;
      } finally {
        tx.release();
      }

      await trackTelegramBotEvent("tg_provider_support_paid", {
        providerId,
        serviceId,
        chatId,
        meta: {
          amount_sum: amountSum,
          donation_id: Number(parsed.donationId || 0) || null,
          source: "telegram_invoice",
          currency: sp.currency,
          telegram_payment_charge_id: sp.telegram_payment_charge_id,
          provider_payment_charge_id: sp.provider_payment_charge_id,
        },
      });

      await safeReply(
        ctx,
        `❤️ <b>Спасибо за поддержку проекта.</b>

` +
          `Ваш вклад помогает развивать <b>Bot Otkaznyx Turov</b>.

` +
          `🧾 <b>Мини-чек</b>
` +
          `Сумма: <b>${Number(amountSum || 0).toLocaleString("ru-RU")} сум</b>
` +
          `Статус: <b>оплачено</b>
` +
          `Назначение: развитие Bot Otkaznyx Turov

` +
          `💛 В карточках ваших услуг будет отображаться знак доверия: <b>Поддерживает проект</b>.`,
        {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [
              [{ text: "📋 Вернуться к моим услугам", callback_data: "prov_services:list" }],
              [
                { text: "➕ Создать новый отказ", callback_data: "prov_services:create" },
                { text: "📈 Спрос и клиенты", url: `${SITE_URL}/dashboard/finance` },
              ],
            ],
          },
        }
      );
      return;
    }

    const clientRow = await getClientRowByChatId(pool, chatId);
    if (!clientRow?.id) return;

    if (Number(parsed.clientId) !== Number(clientRow.id)) {
      console.warn("[tg-bot] payment payload client mismatch", {
        paymentType: parsed.paymentType,
        payloadClientId: parsed.clientId,
        clientId: clientRow.id,
      });
      return;
    }

    if (parsed.paymentType === "unlock_contact") {
      const serviceId = Number(parsed.serviceId || 0);
      const paidAmount = Number.isFinite(parsed.amountSum) && parsed.amountSum > 0
        ? Math.trunc(parsed.amountSum)
        : paidMajor;

      if (!Number.isFinite(serviceId) || serviceId <= 0) {
        await trackTelegramBotEvent('tg_unlock_payment_failed', {
          clientId: Number(clientRow.id),
          chatId,
          meta: { reason: 'bad_service_id', payload: parsed.raw },
        });
        await safeReply(ctx, "⚠️ Оплата прошла, но ID услуги некорректный. Напишите администратору.");
        return;
      }

      const amountCheck = validateTelegramPaymentAmount({
        parsed,
        totalAmountMinor: sp.total_amount,
        currency: sp.currency,
      });

      if (!amountCheck.ok) {
        await markTelegramPaymentFailed({
          parsed,
          sp,
          error: new Error(`telegram_unlock_${amountCheck.reason}`),
        });

        await trackTelegramBotEvent('tg_unlock_payment_needs_manual_review', {
          clientId: Number(clientRow.id),
          serviceId,
          chatId,
          meta: {
            reason: amountCheck.reason,
            expected_amount_sum: amountCheck.expectedSum,
            expected_amount_minor: amountCheck.expectedMinor,
            paid_amount_minor: amountCheck.actualMinor,
            expected_currency: amountCheck.expectedCurrency,
            paid_currency: amountCheck.actualCurrency,
          },
        });

        await safeReply(
          ctx,
          "⚠️ Оплата получена, но сумма платежа не совпала с ожидаемой. Контакты не открыты автоматически — администратор проверит платеж вручную."
        );
        return;
      }

      await ensureUnlockTables(pool);
      const tx = await pool.connect();
      try {
        await tx.query("BEGIN");

        const chargeId = String(sp.telegram_payment_charge_id || "");
        const providerChargeId = String(sp.provider_payment_charge_id || "");
        const lockKey = chargeId || providerChargeId || parsed.raw || `tg_unlock:${clientRow.id}:${serviceId}`;
        await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`telegram_payment:${lockKey}`]);
        await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`unlock:${Number(clientRow.id)}:${Number(serviceId)}`]);

        const duplicate = await tx.query(
          `
          SELECT id, status
            FROM telegram_payments
           WHERE ($1 <> '' AND telegram_payment_charge_id = $1)
              OR ($2 <> '' AND provider_payment_charge_id = $2)
           LIMIT 1
          `,
          [chargeId, providerChargeId]
        );

        if (duplicate.rowCount && String(duplicate.rows[0].status || '') === 'succeeded') {
          await tx.query("COMMIT");
          await safeReply(ctx, "ℹ️ Этот платеж уже обработан. Контакты уже открыты.");
          await sendUnlockedServiceCard(ctx, serviceId);
          return;
        }

        const serviceCheck = await validateServiceForTelegramUnlock(tx, serviceId);
        if (!serviceCheck.ok) {
          await tx.query(
            `
            INSERT INTO telegram_payments (
              status, payment_type, client_id, service_id, invoice_payload,
              telegram_payment_charge_id, provider_payment_charge_id,
              amount_minor, amount_sum, currency, error, meta
            )
            VALUES ('needs_manual_review', 'unlock_contact', $1, $2, $3, NULLIF($4,''), NULLIF($5,''), $6, $7, $8, $9, $10::jsonb)
            ON CONFLICT (telegram_payment_charge_id)
            WHERE telegram_payment_charge_id IS NOT NULL AND telegram_payment_charge_id <> ''
            DO UPDATE SET status='needs_manual_review', error=EXCLUDED.error, meta=telegram_payments.meta || EXCLUDED.meta, processed_at=NOW()
            `,
            [
              Number(clientRow.id),
              Number(serviceId),
              parsed.raw,
              chargeId,
              providerChargeId,
              paidMinor,
              paidAmount,
              String(sp.currency || PAYMENTS_CURRENCY || 'UZS'),
              serviceCheck.reason,
              JSON.stringify({ successful_payment: sp, reason: serviceCheck.reason }),
            ]
          );
          await tx.query("COMMIT");

          await trackTelegramBotEvent('tg_unlock_payment_needs_manual_review', {
            clientId: Number(clientRow.id),
            serviceId,
            chatId,
            meta: { reason: serviceCheck.reason, paid_amount_sum: paidAmount },
          });
          await safeReply(
            ctx,
            "⚠️ Оплата прошла, но услуга уже недоступна. Мы видим платеж и разберём его вручную. Напишите администратору."
          );
          return;
        }

        await tx.query(
          `
          INSERT INTO telegram_payments (
            status, payment_type, client_id, service_id, invoice_payload,
            telegram_payment_charge_id, provider_payment_charge_id,
            amount_minor, amount_sum, currency, source, meta
          )
          VALUES ('processing', 'unlock_contact', $1, $2, $3, NULLIF($4,''), NULLIF($5,''), $6, $7, $8, 'telegram_bot', $9::jsonb)
          ON CONFLICT (telegram_payment_charge_id)
          WHERE telegram_payment_charge_id IS NOT NULL AND telegram_payment_charge_id <> ''
          DO UPDATE SET
            status = CASE WHEN telegram_payments.status = 'succeeded' THEN telegram_payments.status ELSE 'processing' END,
            meta = telegram_payments.meta || EXCLUDED.meta
          RETURNING id, status
          `,
          [
            Number(clientRow.id),
            Number(serviceId),
            parsed.raw,
            chargeId,
            providerChargeId,
            paidMinor,
            paidAmount,
            String(sp.currency || PAYMENTS_CURRENCY || 'UZS'),
            JSON.stringify({ successful_payment: sp }),
          ]
        );

        await tx.query(
          `
          INSERT INTO client_service_contact_unlocks
            (client_id, service_id, price_charged)
          VALUES ($1,$2,$3)
          ON CONFLICT (client_id, service_id) DO NOTHING
          `,
          [Number(clientRow.id), Number(serviceId), Number(paidAmount || 0)]
        );

        await tx.query(
          `
          INSERT INTO contact_balance_ledger
            (client_id, amount, reason, service_id, source, meta)
          VALUES ($1,0,'unlock_telegram_payment',$2,'telegram_payment',$3::jsonb)
          ON CONFLICT DO NOTHING
          `,
          [
            Number(clientRow.id),
            Number(serviceId),
            JSON.stringify({
              provider_payment_charge_id: sp.provider_payment_charge_id,
              telegram_payment_charge_id: sp.telegram_payment_charge_id,
              currency: sp.currency,
              total_amount: sp.total_amount,
              paid_amount_sum: paidAmount,
              invoice_payload: sp.invoice_payload,
            }),
          ]
        );

        await tx.query(
          `
          UPDATE telegram_payments
             SET status='succeeded', processed_at=NOW(), error=NULL
           WHERE ($1 <> '' AND telegram_payment_charge_id = $1)
              OR ($2 <> '' AND provider_payment_charge_id = $2)
          `,
          [chargeId, providerChargeId]
        );

        await tx.query("COMMIT");

        await trackTelegramBotEvent('tg_unlock_invoice_paid', {
          clientId: Number(clientRow.id),
          serviceId,
          providerId: serviceCheck.service?.provider_id || null,
          chatId,
          meta: {
            paid_amount_sum: paidAmount,
            currency: sp.currency,
            telegram_payment_charge_id: sp.telegram_payment_charge_id,
            provider_payment_charge_id: sp.provider_payment_charge_id,
          },
        });

        await notifyProviderAboutContactUnlock({
          serviceId,
          clientId: Number(clientRow.id),
          paidAmount,
          source: 'telegram_payment',
        });

        await safeReply(
          ctx,
          `✅ <b>Оплата получена</b>\n\n` +
            `🔓 Контакты поставщика успешно открыты.\n` +
            `💸 Оплачено: <b>${Number(paidAmount || 0).toLocaleString("ru-RU")}</b> сум\n\n` +
            `👇 Ниже отправляю карточку уже с открытыми контактами. Напишите поставщику сразу — отказные варианты часто уходят быстро.\n\n` +
            `Спасибо за использование Travella 💙`,
          { parse_mode: "HTML" }
        );

        await sendUnlockedServiceCard(ctx, serviceId);

        await trackTelegramBotEvent('tg_unlock_success', {
          clientId: Number(clientRow.id),
          serviceId,
          providerId: serviceCheck.service?.provider_id || null,
          chatId,
          meta: { source: 'telegram_payment' },
        });
        return;
      } catch (e) {
        try { await tx.query("ROLLBACK"); } catch {}
        await markTelegramPaymentFailed({ parsed, sp, error: e });
        await trackTelegramBotEvent('tg_unlock_payment_failed', {
          clientId: Number(clientRow.id),
          serviceId,
          chatId,
          meta: { error: e?.message || String(e) },
        });
        throw e;
      } finally {
        tx.release();
      }
    }

    const creditAmount = Number.isFinite(parsed.amountSum) && parsed.amountSum > 0
      ? Math.trunc(parsed.amountSum)
      : paidMajor;

    const tx = await pool.connect();
    try {
      await tx.query("BEGIN");
      const chargeId = String(sp.telegram_payment_charge_id || "");
      const providerChargeId = String(sp.provider_payment_charge_id || "");
      const lockKey = chargeId || providerChargeId || parsed.raw || `tg_topup:${clientRow.id}:${Date.now()}`;
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`telegram_payment:${lockKey}`]);

      const ex = await tx.query(
        `
        SELECT 1
          FROM telegram_payments
         WHERE status='succeeded'
           AND (($1 <> '' AND telegram_payment_charge_id = $1)
             OR ($2 <> '' AND provider_payment_charge_id = $2))
         LIMIT 1
        `,
        [chargeId, providerChargeId]
      );

      if (ex.rowCount) {
        await tx.query("ROLLBACK");
        const balNow = await getClientBalanceUnified(pool, clientRow.id);
        await safeReply(
          ctx,
          `ℹ️ Этот платеж уже был зачислен.\n\nВаш баланс: <b>${Number(balNow || 0).toLocaleString("ru-RU")}</b> сум`,
          { parse_mode: "HTML", reply_markup: { inline_keyboard: [[{ text: "💰 Проверить баланс", callback_data: "balance:check" }]] } }
        );
        return;
      }

      await tx.query(
        `
        INSERT INTO telegram_payments (
          status, payment_type, client_id, invoice_payload,
          telegram_payment_charge_id, provider_payment_charge_id,
          amount_minor, amount_sum, currency, source, meta
        )
        VALUES ('processing', 'contact_topup', $1, $2, NULLIF($3,''), NULLIF($4,''), $5, $6, $7, 'telegram_bot', $8::jsonb)
        ON CONFLICT (telegram_payment_charge_id)
        WHERE telegram_payment_charge_id IS NOT NULL AND telegram_payment_charge_id <> ''
        DO UPDATE SET status='processing', meta=telegram_payments.meta || EXCLUDED.meta
        `,
        [
          Number(clientRow.id),
          parsed.raw,
          chargeId,
          providerChargeId,
          paidMinor,
          creditAmount,
          String(sp.currency || PAYMENTS_CURRENCY || 'UZS'),
          JSON.stringify({ successful_payment: sp }),
        ]
      );

      const res = await addContactBalanceLedgerTx(tx, {
        clientId: clientRow.id,
        amount: creditAmount,
        reason: "topup_telegram",
        serviceId: null,
        source: "telegram_payment",
        meta: {
          provider_payment_charge_id: sp.provider_payment_charge_id,
          telegram_payment_charge_id: sp.telegram_payment_charge_id,
          currency: sp.currency,
          total_amount: sp.total_amount,
          invoice_payload: sp.invoice_payload,
        },
      });

      await tx.query(
        `
        UPDATE telegram_payments
           SET status='succeeded', processed_at=NOW(), error=NULL
         WHERE ($1 <> '' AND telegram_payment_charge_id = $1)
            OR ($2 <> '' AND provider_payment_charge_id = $2)
        `,
        [chargeId, providerChargeId]
      );

      await tx.query("COMMIT");

      const bal = Number(res?.balance || 0).toLocaleString("ru-RU");
      const sid = Number(ctx.session?.lastUnlockServiceId || 0);

      await trackTelegramBotEvent('tg_topup_success', {
        clientId: Number(clientRow.id),
        serviceId: sid || null,
        chatId,
        meta: { amount_sum: creditAmount, currency: sp.currency },
      });
      
      if (sid > 0) {
        try {
          await safeReply(
            ctx,
            `✅ Оплата прошла успешно!\n\nВаш баланс: <b>${bal}</b> сум\n🔓 Пытаюсь автоматически открыть контакты...`,
            { parse_mode: "HTML" }
          );
      
          const retryRes = await doUnlockFlow(ctx, sid);
          if (retryRes?.ok) return;
        } catch (e) {
          console.error("[tg-bot] auto-retry after payment error:", e?.message || e);
        }
      }
      
      await safeReply(
        ctx,
        `✅ Оплата прошла успешно!\n\nВаш баланс: <b>${bal}</b> сум`,
        {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [
              [{ text: "🔄 Проверить баланс", callback_data: "balance:check" }],
              ...(sid > 0 ? [[{ text: "🔓 Повторить открытие", callback_data: "balance:retry" }]] : []),
            ],
          },
        }
      );
    } catch (e) {
      try { await tx.query("ROLLBACK"); } catch {}
      await markTelegramPaymentFailed({ parsed, sp, error: e });
      throw e;
    } finally {
      tx.release();
    }
  } catch (e) {
    console.error("[tg-bot] successful_payment handler error:", e?.message || e);
    try {
      await safeReply(
        ctx,
        "⚠️ Платеж получен, но произошла ошибка при обработке. Нажмите кнопку ниже — мы повторим открытие контактов.",
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "🔄 Повторить открытие контактов", callback_data: "balance:retry" }],
              [{ text: "🆘 Написать администратору", url: `${SITE_URL}/support/project` }],
            ],
          },
        }
      );
    } catch {}
  }
});

bot.action(/^unlock:pay:(\d+)$/, async (ctx) => {
  try {
    await safeCb(ctx);

    if (ctx.chat?.type !== "private") {
      await safeReply(ctx, "🔒 Оплата и показ контактов доступны только в личном чате с ботом.");
      return;
    }

    const serviceId = Number(ctx.match?.[1] || 0);
    if (!Number.isFinite(serviceId) || serviceId <= 0) {
      await safeReply(ctx, "⚠️ Некорректный ID услуги. Откройте карточку заново.");
      return;
    }

    const chatId = ctx.from?.id;
    const clientRow = await getClientRowByChatId(pool, chatId);
    if (!clientRow?.id) {
      await safeReply(ctx, "👋 Сначала привяжите аккаунт через /start");
      return;
    }

    const already = await isContactsUnlocked(pool, { clientId: clientRow.id, serviceId });
    if (already) {
      await safeReply(ctx, "✅ Контакты уже открыты.");
      await sendUnlockedServiceCard(ctx, serviceId);
      return;
    }

    const offerCheck = await pool.query(
      `SELECT 1
         FROM user_offer_accepts
        WHERE user_role = 'client'
          AND user_id = $1
          AND offer_version = $2
        LIMIT 1`,
      [clientRow.id, OFFER_VERSION || "v1.0"]
    );

    if (!offerCheck.rowCount) {
      await showOfferGate(ctx, serviceId);
      return;
    }

    const unlockSettings = await getContactUnlockSettings(pool);
    const priceSum = tiyinToSum(unlockSettings.effective_price || 0) || CONTACT_UNLOCK_PRICE || 10000;

    ctx.session = ctx.session || {};
    ctx.session.lastUnlockServiceId = serviceId;

    await sendUnlockContactInvoice(ctx, {
      clientId: clientRow.id,
      serviceId,
      amountSum: priceSum,
    });
  } catch (e) {
    console.error("[tg-bot] unlock:pay error:", e?.message || e);
    try { await safeReply(ctx, "⚠️ Не удалось создать Telegram Payme оплату. Попробуйте позже."); } catch {}
  }
});


bot.action(/^unlock:click:(\d+)$/, async (ctx) => {
  try {
    await safeCb(ctx);

    if (ctx.chat?.type !== "private") {
      await safeReply(ctx, "🔒 Оплата и показ контактов доступны только в личном чате с ботом.");
      return;
    }

    if (!isClickConfigured()) {
      await safeReply(ctx, "⚠️ Click сейчас не настроен на сервере.");
      return;
    }

    const serviceId = Number(ctx.match?.[1] || 0);
    if (!Number.isFinite(serviceId) || serviceId <= 0) {
      await safeReply(ctx, "⚠️ Некорректный ID услуги. Откройте карточку заново.");
      return;
    }

    const chatId = ctx.from?.id;
    const clientRow = await getClientRowByChatId(pool, chatId);
    if (!clientRow?.id) {
      await safeReply(ctx, "👋 Сначала привяжите аккаунт через /start");
      return;
    }

    const already = await isContactsUnlocked(pool, { clientId: clientRow.id, serviceId });
    if (already) {
      await safeReply(ctx, "✅ Контакты уже открыты.");
      await sendUnlockedServiceCard(ctx, serviceId);
      return;
    }

    const offerCheck = await pool.query(
      `SELECT 1
         FROM user_offer_accepts
        WHERE user_role = 'client'
          AND user_id = $1
          AND offer_version = $2
        LIMIT 1`,
      [clientRow.id, OFFER_VERSION || "v1.0"]
    );

    if (!offerCheck.rowCount) {
      await showOfferGate(ctx, serviceId);
      return;
    }

    const unlockSettings = await getContactUnlockSettings(pool);
    const priceSum = tiyinToSum(unlockSettings.effective_price || 0) || CONTACT_UNLOCK_PRICE || 10000;

    ctx.session = ctx.session || {};
    ctx.session.lastUnlockServiceId = serviceId;

    await sendClickUnlockContactInvoice(ctx, {
      clientId: clientRow.id,
      serviceId,
      amountSum: priceSum,
    });
  } catch (e) {
    console.error("[tg-bot] unlock:click error:", e?.message || e);
    try { await safeReply(ctx, "⚠️ Не удалось создать Click-счёт. Попробуйте позже."); } catch {}
  }
});

bot.action("balance:retry", async (ctx) => {
  try {
    await safeCb(ctx);

    const sid = Number(ctx.session?.lastUnlockServiceId || 0);
    if (!sid) {
      await safeReply(ctx, "⚠️ Нет сохранённой попытки открытия. Откройте карточку услуги заново.");
      return;
    }

    // ✅ повторяем тот же flow (оферта/антифрод/locks/списание)
    await doUnlockFlow(ctx, sid);
  } catch (e) {
    console.error("[tg-bot] balance:retry error:", e?.message || e);
    try {
      await safeReply(ctx, "⚠️ Не удалось повторить открытие. Попробуйте позже.");
    } catch {}
  }
});

/* ===================== UNLOCK FLOW (BANK-GRADE) ===================== */

async function doUnlockFlow(ctx, serviceId) {
  const chatId = ctx.from?.id;

  if (!Number.isFinite(serviceId) || serviceId <= 0) {
    try {
      await ctx.answerCbQuery("⚠️ Некорректный ID услуги", { show_alert: true });
    } catch {}
    return { ok: false };
  }

const clientRow = await getClientRowByChatId(pool, chatId);

if (!clientRow?.id) {
  try {
    await ctx.answerCbQuery("👋 Сначала привяжите аккаунт через /start", { show_alert: true });
  } catch {}
  return { ok: false };
}

// 🔥 FAST-PATH: уже открыт? (снимает лишнюю нагрузку с advisory lock)
try {
  const already = await pool.query(
    `SELECT 1
       FROM client_service_contact_unlocks
      WHERE client_id = $1
        AND service_id = $2
      LIMIT 1`,
    [clientRow.id, serviceId]
  );

  if (already.rowCount) {
    try {
      await ctx.answerCbQuery("✅ Контакты уже открыты", { show_alert: false });
    } catch {}

    // 🔒 bank-grade: редактируем сообщение только если есть настоящий private chat.
    // Inline-кнопки в личке часто приходят без ctx.chat, поэтому в этом случае
    // отправляем открытую карточку отдельным сообщением в личку пользователя.
    const callbackChatType = getCallbackChatType(ctx);
    if (callbackChatType === "private") {
      try {
        await refreshUnlockedCard(ctx, serviceId);
      } catch {}
    } else if (isInlineMessageCallback(ctx)) {
      try {
        await sendUnlockedCardToPrivate(ctx, serviceId);
      } catch {}
    } else {
      // если нажали в группе — уводим в личку
      try {
        await safeReply(
          ctx,
          "✅ Контакты уже открыты. Откройте карточку в личке с ботом, чтобы увидеть контакты.",
          { disable_web_page_preview: true }
        );
      } catch {}
    }

    return { ok: true, already: true };
  }
} catch (e) {
  console.error("[tg-bot] fast unlock check failed:", e?.message || e);
}

  // 🔐 ПРОВЕРКА ОФЕРТЫ (BANK PROTECTION)
  const offerCheck = await pool.query(
    `SELECT 1
       FROM user_offer_accepts
      WHERE user_role = 'client'
        AND user_id = $1
        AND offer_version = $2
      LIMIT 1`,
    [clientRow.id, OFFER_VERSION || "v1.0"]
  );

if (!offerCheck.rowCount) {
  return await showOfferGate(ctx, serviceId);
}
  // 🔒 BANK-GRADE: контакты не раскрываем в группах.
  // Важно: callback от inline-сообщения в личке Telegram часто приходит без ctx.chat.
  // Поэтому inline callback разрешаем, но открытую карточку отправляем отдельным DM,
  // не редактируя inline-сообщение в потенциальной группе.
const callbackChatTypeForGate = getCallbackChatType(ctx);
const inlineCallbackForGate = isInlineMessageCallback(ctx);
if (callbackChatTypeForGate && callbackChatTypeForGate !== "private") {
  try {
    await ctx.answerCbQuery("🔒 Откройте в личке с ботом", { show_alert: true });
  } catch {}

  try {
    await safeReply(
      ctx,
      "🔒 <b>Безопасность</b>\n\nОткрытие/показ контактов доступно только в личном чате с ботом.\nОткройте карточку в личке и нажмите «Открыть контакты» ещё раз.",
      { parse_mode: "HTML", disable_web_page_preview: true }
    );
  } catch {}

  return { ok: false, reason: "not_private" };
}

if (!callbackChatTypeForGate && !inlineCallbackForGate) {
  try {
    await ctx.answerCbQuery("🔒 Откройте в личке с ботом", { show_alert: true });
  } catch {}
  return { ok: false, reason: "unknown_chat" };
}

  // === BLACK-HOLE++ / anti-fraud gates (BANK-GRADE) ===
  const key = `unlock:${chatId}:${serviceId}`;
  
  if (isHardBlocked(chatId)) {
    try { await ctx.answerCbQuery("⛔️ Доступ временно ограничен", { show_alert: true }); } catch {}
    return { ok: false, reason: "blocked" };
  }
  
  if (hasInFlight(key) || isRecent(key, 2000)) {
    try { await ctx.answerCbQuery("⏳ Обрабатываю…", { show_alert: false }); } catch {}
    return { ok: false, reason: "in_flight" };
  }
  
  if (!checkVelocity(chatId)) {
    const score = markSuspicious(chatId);
    try {
      await ctx.answerCbQuery(
        score >= 6 ? "⛔️ Слишком много попыток" : "⚠️ Слишком часто. Подождите",
        { show_alert: true }
      );
    } catch {}
    return { ok: false, reason: "velocity" };
  }
  
  setInFlight(key, 20000);
  
let result;
try {
  // 🔥 BANK-GRADE advisory lock: в той же транзакции, что и списание/insert
result = await withServiceLock(pool, clientRow.id, serviceId, async (db) => {
  const unlockSettings = await getContactUnlockSettings(db);

  return unlockContactsForService(db, {
    clientId: clientRow.id,
    serviceId,
    price: tiyinToSum(unlockSettings.effective_price || 0),
  });
});
} catch (e) {
  console.error("[tg-bot] doUnlockFlow locked unlock error:", e?.message || e);
  result = { ok: false, reason: "server_error" };
} finally {
  unlockInFlight.delete(key);
  markRecent(key);
}

if (!result.ok) {
  if (result.reason === "no_balance") {
    const balNum = Number(result.balance || 0);
    const needNum = Number(result.need || CONTACT_UNLOCK_PRICE || 10000);

    const bal = balNum.toLocaleString("ru-RU");
    const need = needNum.toLocaleString("ru-RU");

    // ✅ запомним последнюю попытку, чтобы дать кнопку "Повторить"
    try {
      ctx.session = ctx.session || {};
      ctx.session.lastUnlockServiceId = serviceId;
    } catch {}

        try {
      await pool.query(
        `
        INSERT INTO client_pending_unlocks (client_id, service_id)
        VALUES ($1, $2)
        `,
        [clientRow.id, serviceId]
      );
    } catch (e) {
      console.error("[tg-bot] pending unlock insert error:", e?.message || e);
    }

    // 1) как и раньше: alert
    try {
      await ctx.answerCbQuery(
        `💳 Недостаточно средств.\nБаланс: ${bal} сум\nНужно: ${need} сум`,
        { show_alert: true }
      );
    } catch {}

    // 1) как и раньше: alert
    try {
      await ctx.answerCbQuery(
        `💳 Недостаточно средств.\nБаланс: ${bal} сум\nНужно: ${need} сум`,
        { show_alert: true }
      );
    } catch {}

    // 2) "окно" в чат с кнопками
    try {
      const topupUrl = `${SITE_URL}/client/balance`;

      await sendUnlockPaywallCard(ctx, {
        serviceId,
        balanceSum: balNum,
        priceSum: needNum,
      });
    } catch (e) {
      console.error("[tg-bot] no_balance UI error:", e?.message || e);
    }

    return { ok: false, reason: "no_balance" };
  }

  try {
    await ctx.answerCbQuery("⚠️ Не удалось открыть контакты", { show_alert: true });
  } catch {}

  return { ok: false, reason: result.reason || "failed" };
}

try {
  await ctx.answerCbQuery("⏳ Открываем контакты...", { show_alert: false });
} catch {}

const callbackChatTypeAfterUnlock = getCallbackChatType(ctx);
if (callbackChatTypeAfterUnlock === "private") {
  try {
    await refreshUnlockedCard(ctx, serviceId);
  } catch (e) {
    console.error("[tg-bot] refreshUnlockedCard failed:", e?.message || e);
  }
} else if (isInlineMessageCallback(ctx)) {
  try {
    await sendUnlockedCardToPrivate(ctx, serviceId);
  } catch (e) {
    console.error("[tg-bot] send unlocked card after inline unlock failed:", e?.message || e);
  }
} else {
  try {
    await safeReply(
      ctx,
      "✅ Готово. Откройте карточку в личке с ботом.",
      { disable_web_page_preview: true }
    );
  } catch {}
}

if (result.already) {
  try {
    await bot.telegram.sendMessage(
      ctx.from.id,
      "✅ Контакты уже были открыты",
      { disable_web_page_preview: true }
    );
  } catch {}
} else {
  const charged = Number(result.charged || 0);

  try {
    await bot.telegram.sendMessage(
      ctx.from.id,
      `✅ Контакты открыты\n💸 Списано: ${charged.toLocaleString("ru-RU")} сум\n\nСпасибо за использование Travella 💙`,
      { disable_web_page_preview: true }
    );
  } catch {}
}

return { ok: true };
}

/* ===================== TEXT HANDLER (wizard + quick request) ===================== */

// Делегат для обработки текста в wizard-режиме редактирования услуги.
// Возвращает true, если сообщение было обработано и дальше по роутеру идти не нужно.
async function handleSvcEditWizardText(ctx) {
  try {
    const textRaw = (ctx.message?.text || "").trim();
    const text = textRaw;

    const legacy = String(ctx.session?.state || "");
    const editStep = String(ctx.session?.editWiz?.step || "");

    const state =
      legacy.startsWith("svc_create_") || legacy.startsWith("svc_hotel_")
        ? legacy
        : editStep || legacy;

    if (!state.startsWith("svc_edit_")) return false;

    const draft = ctx.session?.serviceDraft || {};
    ctx.session.serviceDraft = draft;

    const keep = () => {
      const v = String(text || "").toLowerCase().trim();
      return v === "пропустить" || v === "skip" || v === "-" || v === "—";
    };

    const isNo = () => {
      const v = String(text || "").toLowerCase().trim();
      return v === "нет" || v === "no" || v === "none" || v === "null";
    };

    const parseYesNoLocal = () => {
      const raw = String(text || "").toLowerCase().trim();
      const v = raw
        .replace(/[^\p{L}\p{N}\s]/gu, " ")
        .trim()
        .split(/\s+/)[0];

      if (["да", "y", "yes", "true", "1"].includes(v)) return true;
      if (["нет", "n", "no", "false", "0"].includes(v)) return false;
      return null;
    };

    const parseNum = () => {
      const v = String(text || "").replace(",", ".").trim();
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };

    const parsePax = () => {
      const v = String(text || "").trim();
      const m = v.match(/^(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)$/);
      if (!m) return null;
      return { adt: Number(m[1]), chd: Number(m[2]), inf: Number(m[3]) };
    };

    const go = async (nextState, message) => {
      ctx.session.wizardStack = Array.isArray(ctx.session.wizardStack)
        ? ctx.session.wizardStack
        : [];
      ctx.session.wizardStack.push(state);

      ctx.session.editWiz = ctx.session.editWiz || {};
      ctx.session.editWiz.step = nextState;

      ctx.session.state = nextState;
      if (typeof promptEditState === "function") {
        await promptEditState(ctx, nextState);
      } else {
        await safeReply(ctx, message, editWizKeyboardForPrompt(message));
      }
    };

    switch (state) {
      case "svc_edit_title": {
        if (!keep()) draft.title = text;

        if (
          draft.category === "refused_ticket" ||
          draft.category === "refused_event_ticket"
        ) {
          await go(
            "svc_edit_ticket_country",
            `🌍 Страна (текущее: ${draft.country || "(пусто)"}).\nВведите новую или нажмите «⏭ Пропустить»:`
          );
          return true;
        }

        if (draft.category === "refused_hotel") {
          await go(
            "svc_edit_hotel_country",
            `🌍 Страна (текущее: ${draft.country || "(пусто)"}).\nВведите новую или нажмите «⏭ Пропустить»:`
          );
          return true;
        }

        if (draft.category === "refused_flight") {
          await go(
            "svc_edit_flight_country",
            `🌍 Страна (текущее: ${draft.country || "(пусто)"}).\nВведите новую или нажмите «⏭ Пропустить»:`
          );
          return true;
        }

        await go(
          "svc_edit_tour_country",
          `🌍 Страна направления (текущее: ${draft.country || "(пусто)"}).\nВведите новую или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_ticket_country": {
        if (!keep()) draft.country = text;
        await go(
          "svc_edit_ticket_city",
          `🏙 Город события (текущее: ${draft.toCity || "(пусто)"}).\nВведите новый или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_ticket_city": {
        if (!keep()) draft.toCity = text;
        await go(
          "svc_edit_ticket_date",
          `📅 Дата события (текущее: ${draft.startDate || "(пусто)"}).\nYYYY-MM-DD или YYYY.MM.DD или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_ticket_date": {
        if (!keep()) {
          const norm = normalizeDateInput(text);
          if (!norm) {
            await safeReply(
              ctx,
              "⚠️ Нужна дата: YYYY-MM-DD или YYYY.MM.DD. Или «пропустить».",
              editWizNavKeyboard()
            );
            return true;
          }
          draft.startDate = norm;
          draft.endDate = "";
        }

        await go(
          "svc_edit_price",
          `💰 Цена для коллег${draft.companion?.priceBasis === "per_person" ? " за одного попутчика" : ""} (текущее: ${draft.price || "(пусто)"}).\nВведите число или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_flight_country": {
        if (!keep()) draft.country = text;
        await go(
          "svc_edit_flight_from",
          `🛫 Город вылета (текущее: ${draft.fromCity || "(пусто)"}).\nВведите новый или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_flight_from": {
        if (!keep()) draft.fromCity = text;
        await go(
          "svc_edit_flight_to",
          `🛬 Город прибытия (текущее: ${draft.toCity || "(пусто)"}).\nВведите новый или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_flight_to": {
        if (!keep()) draft.toCity = text;
        await go(
          "svc_edit_flight_departure",
          `🛫 Дата рейса вылета (текущее: ${draft.departureFlightDate || "(нет)"}).\nВведите YYYY-MM-DD или YYYY.MM.DD, или "нет" чтобы убрать, или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_tour_country": {
        if (!keep()) draft.country = text;
        await go(
          "svc_edit_tour_from",
          `🛫 Город вылета (текущее: ${draft.fromCity || "(пусто)"}).\nВведите новый или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_tour_from": {
        if (!keep()) draft.fromCity = text;
        await go(
          "svc_edit_tour_to",
          `🛬 Город прибытия (текущее: ${draft.toCity || "(пусто)"}).\nВведите новый или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_tour_to": {
        if (!keep()) draft.toCity = text;
        await go(
          "svc_edit_tour_start",
          `📅 Дата начала (текущее: ${draft.startDate || "(пусто)"}).\nYYYY-MM-DD или YYYY.MM.DD или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_tour_start": {
        if (!keep()) {
          const norm = normalizeDateInput(text);
          if (!norm) {
            await safeReply(
              ctx,
              "⚠️ Нужна дата: YYYY-MM-DD или YYYY.MM.DD. Или «пропустить».",
              editWizNavKeyboard()
            );
            return true;
          }
          draft.startDate = norm;
        }

        await go(
          "svc_edit_tour_end",
          `📅 Дата окончания (текущее: ${draft.endDate || "(пусто)"}).\nYYYY-MM-DD или YYYY.MM.DD или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_tour_end": {
        if (!keep()) {
          const norm = normalizeDateInput(text);
          if (!norm) {
            await safeReply(
              ctx,
              "⚠️ Нужна дата: YYYY-MM-DD или YYYY.MM.DD. Или «пропустить».",
              editWizNavKeyboard()
            );
            return true;
          }
          draft.endDate = norm;
        }

        await go(
          "svc_edit_flight_departure",
          `🛫 Дата рейса вылета (текущее: ${draft.departureFlightDate || "(нет)"}).\nВведите YYYY-MM-DD или YYYY.MM.DD, или "нет" чтобы убрать, или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_flight_departure": {
        if (!keep()) {
          if (isNo()) {
            draft.departureFlightDate = "";
          } else {
            const norm = normalizeDateInput(text);
            if (!norm) {
              await safeReply(
                ctx,
                "⚠️ Нужна дата (YYYY-MM-DD или YYYY.MM.DD) или «нет» / «пропустить».",
                editWizNavKeyboard()
              );
              return true;
            }
            draft.departureFlightDate = norm;
          }
        }

        await go(
          "svc_edit_flight_return",
          `🛬 Дата рейса обратно (текущее: ${draft.returnFlightDate || "(нет)"}).\nВведите YYYY-MM-DD или YYYY.MM.DD, или "нет" чтобы убрать, или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_flight_return": {
        if (!keep()) {
          if (isNo()) {
            draft.returnFlightDate = "";
          } else {
            const norm = normalizeDateInput(text);
            if (!norm) {
              await safeReply(
                ctx,
                "⚠️ Нужна дата (YYYY-MM-DD или YYYY.MM.DD) или «нет» / «пропустить».",
                editWizNavKeyboard()
              );
              return true;
            }
            draft.returnFlightDate = norm;
          }
        }

        await go(
          "svc_edit_flight_details",
          `✈️ Детали рейса (текущее: ${draft.flightDetails || "(нет)"}).
Введите текст, или "нет" чтобы убрать, или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_flight_airline": {
        await go(
          "svc_edit_flight_details",
          `✈️ Детали рейса (текущее: ${draft.flightDetails || "(нет)"}).
Введите текст, или "нет" чтобы убрать, или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_flight_details": {
        if (!keep()) draft.flightDetails = isNo() ? "" : text;

        if (draft.category === "refused_flight") {
          await go(
            "svc_edit_price",
            `💰 Цена для коллег${draft.companion?.priceBasis === "per_person" ? " за одного попутчика" : ""} (текущее: ${draft.price || "(пусто)"}).\nВведите число или нажмите «⏭ Пропустить»:`
          );
          return true;
        }

        await go(
          "svc_edit_tour_hotel",
          `🏨 Отель (текущее: ${draft.hotel || "(пусто)"}).\nВведите новый или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_tour_hotel": {
        if (!keep()) draft.hotel = text;
        await go(
          "svc_edit_tour_accommodation",
          `🛏 Размещение (текущее: ${accommodationFullLabel(draft.accommodation) || "(пусто)"}).\nВыберите вариант или нажмите «✍️ Свой вариант»:`
        );
        return true;
      }

      case "svc_edit_tour_accommodation": {
        if (!keep()) draft.accommodation = normalizeAccommodationInput(text);
        await go(
          "svc_edit_tour_roomcat",
          `⭐️ Категория номера (текущее: ${draft.roomCategory || "(пусто)"}).\nВведите или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_tour_roomcat": {
        if (!keep()) draft.roomCategory = text;
        await go(
          "svc_edit_tour_food",
          `🍽 Питание (текущее: ${draft.food || "(пусто)"}).\nВведите (BB/HB/FB/AI/UAI) или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_tour_food": {
        if (!keep()) draft.food = normalizeMealInput(text);
        await go(
          "svc_edit_tour_transfer",
          `🚐 Трансфер включён? (текущее: ${draft.transferIncluded ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_tour_transfer": {
        if (!keep()) {
          const b = parseYesNoLocal();
          if (b === null) {
            await safeReply(
              ctx,
              "⚠️ Ответьте да/нет или «пропустить».",
              editWizNavKeyboard()
            );
            return true;
          }
          draft.transferIncluded = b;
        }

        await go(
          "svc_edit_tour_insurance",
          `🛡 Страховка включена? (текущее: ${draft.insuranceIncluded ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_tour_insurance": {
        if (!keep()) {
          const b = parseYesNoLocal();
          if (b === null) {
            await safeReply(
              ctx,
              "⚠️ Ответьте да/нет или «пропустить».",
              editWizNavKeyboard()
            );
            return true;
          }
          draft.insuranceIncluded = b;
        }
      
        await go(
          "svc_edit_tour_visa",
          `🛂 Виза включена? (текущее: ${draft.visaIncluded ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_tour_visa": {
        if (!keep()) {
          const b = parseYesNoLocal();
          if (b === null) {
            await safeReply(
              ctx,
              "⚠️ Ответьте да/нет или «пропустить».",
              editWizNavKeyboard()
            );
            return true;
          }
          draft.visaIncluded = b;
        }

        await go(
          "svc_edit_tour_early_checkin",
          `🏨 Раннее заселение? (текущее: ${draft.earlyCheckIn ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`
        );
        return true;
      }
      
      case "svc_edit_tour_early_checkin": {
        if (!keep()) {
          const b = parseYesNoLocal();
          if (b === null) {
            await safeReply(
              ctx,
              "⚠️ Ответьте да/нет или «пропустить».",
              editWizNavKeyboard()
            );
            return true;
          }
          draft.earlyCheckIn = b;
        }
      
        await go(
          "svc_edit_tour_fast_track",
          `🛬 Arrival Fast Track? (текущее: ${draft.arrivalFastTrack ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`
        );
        return true;
      }
      
      case "svc_edit_tour_fast_track": {
        if (!keep()) {
          const b = parseYesNoLocal();
          if (b === null) {
            await safeReply(
              ctx,
              "⚠️ Ответьте да/нет или «пропустить».",
              editWizNavKeyboard()
            );
            return true;
          }
          draft.arrivalFastTrack = b;
        }
      
        await go(
          "svc_edit_price",
          `💰 Цена для коллег${draft.companion?.priceBasis === "per_person" ? " за одного попутчика" : ""} (текущее: ${draft.price || "(пусто)"}).\nВведите число или нажмите «⏭ Пропустить»:`
        );
        return true;
      }
        
      case "svc_edit_hotel_country": {
        if (!keep()) draft.country = text;
        await go(
          "svc_edit_hotel_city",
          `🏙 Город (текущее: ${draft.toCity || "(пусто)"}).\nВведите новый или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_hotel_city": {
        if (!keep()) draft.toCity = text;
        await go(
          "svc_edit_hotel_name",
          `🏨 Отель (текущее: ${draft.hotel || "(пусто)"}).\nВведите новый или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_hotel_name": {
        if (!keep()) draft.hotel = text;
        await go(
          "svc_edit_hotel_checkin",
          `📅 Дата заезда (текущее: ${draft.startDate || "(пусто)"}).\nYYYY-MM-DD или YYYY.MM.DD или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_hotel_checkin": {
        if (!keep()) {
          const norm = normalizeDateInput(text);
          if (!norm) {
            await safeReply(
              ctx,
              "⚠️ Нужна дата: YYYY-MM-DD или YYYY.MM.DD. Или «пропустить».",
              editWizNavKeyboard()
            );
            return true;
          }
          draft.startDate = norm;
        }

        await go(
          "svc_edit_hotel_checkout",
          `📅 Дата выезда (текущее: ${draft.endDate || "(пусто)"}).\nYYYY-MM-DD или YYYY.MM.DD или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_hotel_checkout": {
        if (!keep()) {
          const norm = normalizeDateInput(text);
          if (!norm) {
            await safeReply(
              ctx,
              "⚠️ Нужна дата: YYYY-MM-DD или YYYY.MM.DD. Или «пропустить».",
              editWizNavKeyboard()
            );
            return true;
          }
          draft.endDate = norm;
        }

        await go(
          "svc_edit_hotel_roomcat",
          `⭐️ Категория номера (текущее: ${draft.roomCategory || "(пусто)"}).\nВведите или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_hotel_roomcat": {
        if (!keep()) draft.roomCategory = text;
        await go(
          "svc_edit_hotel_accommodation",
          `🛏 Размещение (текущее: ${accommodationFullLabel(draft.accommodation) || "(пусто)"}).\nВыберите вариант или нажмите «✍️ Свой вариант»:`
        );
        return true;
      }

      case "svc_edit_hotel_accommodation": {
        if (!keep()) draft.accommodation = normalizeAccommodationInput(text);
        await go(
          "svc_edit_hotel_food",
          `🍽 Питание (текущее: ${draft.food || "(пусто)"}).\nВведите или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_hotel_food": {
        if (!keep()) draft.food = normalizeMealInput(text);
        await go(
          "svc_edit_hotel_halal",
          `🥗 Halal? (текущее: ${draft.halal ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_hotel_halal": {
        if (!keep()) {
          const b = parseYesNoLocal();
          if (b === null) {
            await safeReply(
              ctx,
              "⚠️ Ответьте да/нет или «пропустить».",
              editWizNavKeyboard()
            );
            return true;
          }
          draft.halal = b;
        }

        await go(
          "svc_edit_hotel_transfer",
          `🚗 Трансфер (текущее: ${draft.transfer || "(пусто)"}).\nВведите или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_hotel_transfer": {
        if (!keep()) draft.transfer = text;
        await go(
          "svc_edit_hotel_changeable",
          `🔁 Можно изменения? (текущее: ${draft.changeable ? "да" : "нет"}).\nда/нет или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_hotel_changeable": {
        if (!keep()) {
          const b = parseYesNoLocal();
          if (b === null) {
            await safeReply(
              ctx,
              "⚠️ Ответьте да/нет или «пропустить».",
              editWizNavKeyboard()
            );
            return true;
          }
          draft.changeable = b;
        }

        await go(
          "svc_edit_hotel_pax",
          `👥 ADT/CHD/INF (текущее: ${draft.adt ?? 0}/${draft.chd ?? 0}/${draft.inf ?? 0}).\nВведите 2/1/0 или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_hotel_pax": {
        if (!keep()) {
          const p = parsePax();
          if (!p) {
            await safeReply(
              ctx,
              '⚠️ Введите в формате "2/1/0" или «пропустить».',
              editWizNavKeyboard()
            );
            return true;
          }
          draft.adt = p.adt;
          draft.chd = p.chd;
          draft.inf = p.inf;
        }

          await go(
            "svc_edit_hotel_insurance",
            `🛡 Страховка включена? (текущее: ${draft.insuranceIncluded ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`
          );
        return true;
      }

        case "svc_edit_hotel_insurance": {
          if (!keep()) {
            const b = parseYesNoLocal();
            if (b === null) {
              await safeReply(
                ctx,
                "⚠️ Ответьте да/нет или «пропустить».",
                editWizNavKeyboard()
              );
              return true;
            }
            draft.insuranceIncluded = b;
          }
        
          await go(
            "svc_edit_hotel_early_checkin",
            `🏨 Раннее заселение? (текущее: ${draft.earlyCheckIn ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`
          );
          return true;
        }
        
        case "svc_edit_hotel_early_checkin": {
          if (!keep()) {
            const b = parseYesNoLocal();
            if (b === null) {
              await safeReply(
                ctx,
                "⚠️ Ответьте да/нет или «пропустить».",
                editWizNavKeyboard()
              );
              return true;
            }
            draft.earlyCheckIn = b;
          }
        
          await go(
            "svc_edit_hotel_fast_track",
            `🛬 Arrival Fast Track? (текущее: ${draft.arrivalFastTrack ? "да" : "нет"}).\nОтветьте да/нет или нажмите «⏭ Пропустить»:`
          );
          return true;
        }
        
        case "svc_edit_hotel_fast_track": {
          if (!keep()) {
            const b = parseYesNoLocal();
            if (b === null) {
              await safeReply(
                ctx,
                "⚠️ Ответьте да/нет или «пропустить».",
                editWizNavKeyboard()
              );
              return true;
            }
            draft.arrivalFastTrack = b;
          }
        
          await go(
            "svc_edit_price",
            `💰 Цена для коллег${draft.companion?.priceBasis === "per_person" ? " за одного попутчика" : ""} (текущее: ${draft.price || "(пусто)"}).\nВведите число или нажмите «⏭ Пропустить»:`
          );
          return true;
        }
      case "svc_edit_price": {
        if (!keep()) {
          const n = parseNum();
          if (n === null || n < 0) {
            await safeReply(
              ctx,
              "⚠️ Введите корректное число или «пропустить».",
              editWizNavKeyboard()
            );
            return true;
          }
          draft.price = n;
        }

        await go(
          "svc_edit_grossPrice",
          `💳 Цена для туристов${draft.companion?.priceBasis === "per_person" ? " за одного попутчика" : ""} (текущее: ${draft.grossPrice || "(пусто)"}).\nВведите число или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_grossPrice": {
        if (!keep()) {
          const n = parseNum();
          if (n === null || n < 0) {
            await safeReply(
              ctx,
              "⚠️ Введите корректное число или «пропустить».",
              editWizNavKeyboard()
            );
            return true;
          }
          draft.grossPrice = n;
        }

        await go(
          "svc_edit_expiration",
          `⏳ Актуально до (YYYY-MM-DD, YYYY-MM-DD HH:mm) или "нет"\nТекущее: ${formatTelegramExpiration(draft.expiration)}\nВведите или нажмите «⏭ Пропустить»:`
        );
        return true;
      }

      case "svc_edit_expiration": {
        if (!keep()) {
          if (isNo()) {
            draft.expiration = null;
          } else {
            const norm = normalizeDateTimeInputStrict(text);

            if (!norm) {
              await safeReply(
                ctx,
                "⚠️ Нужна дата: YYYY-MM-DD, YYYY-MM-DD HH:mm или YYYY.MM.DD HH:mm. Или «нет» / «пропустить».",
                editWizNavKeyboard()
              );
              return true;
            }

            if (isPastDateTime(norm)) {
              await safeReply(
                ctx,
                "⚠️ Дата актуальности уже в прошлом. Укажите будущую дату/время или «нет» / «пропустить».",
                editWizNavKeyboard()
              );
              return true;
            }

            draft.expiration = norm;
          }
        }

        await go(
          "svc_edit_isActive",
          activityPrompt(draft)
        );
        return true;
      }

      case "svc_edit_isActive": {
        if (!keep()) {
          const b = parseYesNoLocal();
          if (b === null) {
            await safeReply(
              ctx,
              "⚠️ Ответьте да/нет или «пропустить».",
              editWizNavKeyboard()
            );
            return true;
          }
          draft.isActive = b;

          if (b === true) {
            const now = new Date();
            const expRaw = draft.expiration || null;
            const exp = expRaw ? parseDateFlexible(expRaw) : null;

            if (!exp || exp.getTime() < now.getTime()) {
              const next = new Date(now);
              next.setDate(next.getDate() + 7);

              const yyyy = next.getFullYear();
              const mm = String(next.getMonth() + 1).padStart(2, "0");
              const dd = String(next.getDate()).padStart(2, "0");

              draft.expiration = `${yyyy}-${mm}-${dd}`;
            }
          }
        }

        ctx.session.editWiz = ctx.session.editWiz || {};
        ctx.session.editWiz.step = "svc_edit_images";
        ctx.session.state = "svc_edit_images";

        await promptEditState(ctx, "svc_edit_images");
        return true;
      }

      case "svc_edit_images": {
        const raw = (text || "").trim().toLowerCase();

        if (raw === "пропустить" || raw === "skip" || raw === "оставить") {
          await finishEditWizard(ctx);
          return true;
        }

        if (raw === "удалить" || raw === "delete" || raw === "remove") {
          draft.images = [];
          await finishEditWizard(ctx);
          return true;
        }

        await safeReply(
          ctx,
          "📷 Пришлите фото сообщением (не как файл).\nИли «пропустить» / «удалить».",
          editWizNavKeyboard()
        );
        return true;
      }

      default:
        await safeReply(
          ctx,
          "🤔 Не понял шаг редактирования. Нажмите ⬅️ Назад или ❌ Отмена.",
          editWizNavKeyboard()
        );
        return true;
    }
  } catch (e) {
    console.error("handleSvcEditWizardText error:", e);
    try {
      await safeReply(
        ctx,
        "⚠️ Ошибка при обработке редактирования. Попробуйте ещё раз."
      );
    } catch (_) {}
    return true;
  }
}

bot.on("text", async (ctx, next) => {
  try {
    const state = ctx.session?.state || null;
    // ⏱ TTL: если состояние протухло — сбрасываем ожидания
    if (ctx.session?.state && isSessionStateExpired(ctx)) {
      resetPendingClientInput(ctx);
      await ctx.reply("⏱ Время ожидания истекло. Начните действие заново.");
      return;
    }

    // ===================== PROOF FINISH =====================
    // Важно: bot.on("text") стоит раньше bot.hears(/готово/), поэтому
    // сообщение «ГОТОВО» нужно обработать здесь, иначе оно уходит в wizard.
    const rawText = String(ctx.message?.text || "").trim();

    if (state === "review_response" && ctx.session?.reviewResponse?.reviewId) {
      const { reviewId, role } = ctx.session.reviewResponse;
      const actor = await resolveTelegramOperationActor(role, ctx.from?.id);
      const targetType = role === "provider" ? "provider" : "client";
      const clean = rawText.replace(/\s+/g, " ").trim().slice(0, 1000);
      if (clean.length < 3) return safeReply(ctx, "Ответ слишком короткий. Напишите хотя бы несколько слов.");
      const result = await pool.query(`UPDATE reviews SET response_text=$1,response_at=NOW() WHERE id=$2 AND target_type=$3 AND target_id=$4 RETURNING id`, [clean, reviewId, targetType, actor?.id || 0]);
      if (!result.rowCount) return safeReply(ctx, "⚠️ Отзыв не найден или уже недоступен.");
      ctx.session.state = null;
      ctx.session.reviewResponse = null;
      await safeReply(ctx, "✅ Ответ опубликован. Его можно изменить через раздел «Мои отзывы».");
      await logTelegramOperationEvent({ role, actorId: actor.id, chatId: ctx.from?.id, type: "review_response_saved", metadata: { review_id: reviewId } }).catch(() => {});
      return;
    }

    if (state === "support_message" && ctx.session?.supportDraft?.category) {
      const role = await getOperationsRole(ctx);
      try {
        const number = rawText.match(/(?:бронь|бронировани[ея]|отзыв|#)\s*#?(\d+)/i)?.[1];
        const category = ctx.session.supportDraft.category;
        const ticket = await createTicket({
          sourceMessageId: ctx.message.message_id,
          role,
          telegramId: ctx.from?.id,
          category,
          message: rawText,
          bookingId: ["booking", "payment"].includes(category) && number ? Number(number) : null,
          reviewId: category === "review" ? (ctx.session.supportDraft.reviewId || (number ? Number(number) : null)) : null,
        });
        ctx.session.state = null;
        ctx.session.supportDraft = null;
        await notifySupportAdmins(ticket);
        await safeReply(ctx, `✅ Обращение #${ticket.id} принято. Статус можно проверить в разделе «Мои обращения».`, { reply_markup: supportHomeKeyboard() });
        await logTelegramOperationEvent({ role, actorId: ticket.actor_id, chatId: ctx.from?.id, type: "support_ticket_created", metadata: { ticket_id: ticket.id, category } });
      } catch (error) {
        console.error("[tg-bot] support ticket error", error?.message || error);
        await safeReply(ctx, error?.message === "message_too_short" ? "Опишите ситуацию подробнее, минимум пять символов." : "⚠️ Не удалось создать обращение. Попробуйте позже.");
      }
      return;
    }

    if (state === "support_thread_reply" && ctx.session?.supportReplyTicketId) {
      const role = await getOperationsRole(ctx);
      const actor = await resolveTelegramOperationActor(role, ctx.from?.id);
      const ticket = await getTelegramSupportTicket(ctx.session.supportReplyTicketId);
      if (!ticket || ticket.actor_role !== role || Number(ticket.actor_id) !== Number(actor?.id)) {
        ctx.session.state = null; ctx.session.supportReplyTicketId = null;
        await safeReply(ctx, "⛔ Обращение недоступно."); return;
      }
      await addTicketMessage({ ticketId: ticket.id, senderRole: role, senderId: actor.id, message: rawText });
      ctx.session.state = null; ctx.session.supportReplyTicketId = null;
      await safeReply(ctx, `✅ Сообщение добавлено в обращение #${ticket.id}.`);
      return;
    }

    if (state === "learning_help_search") {
      const role = await getLearningRole(ctx);
      const words = rawText.toLowerCase().split(/\s+/).filter((word) => word.length > 2);
      const matches = (LEARNING_TOPICS[role] || []).map((topic, index) => ({ topic, index, score: words.reduce((sum, word) => sum + (topic.title.toLowerCase().includes(word) ? 3 : 0) + (topic.text.toLowerCase().includes(word) ? 1 : 0), 0) })).filter((item) => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 5);
      ctx.session.state = null;
      await safeReply(ctx, matches.length ? "Нашёл подходящие разделы:" : "Точного ответа не нашёл. Откройте оглавление или напишите в поддержку.", { reply_markup: { inline_keyboard: matches.length ? matches.map(({ topic, index }) => [{ text: topic.title, callback_data: `learning:topic:${role}:${index}` }]).concat([[{ text: "🆘 Написать в поддержку", callback_data: "support:new" }]]) : [[{ text: "Все инструкции", callback_data: "learning:topics" }], [{ text: "🆘 Написать в поддержку", callback_data: "support:new" }]] } });
      const actor = await resolveTelegramOperationActor(role, ctx.from?.id).catch(() => null);
      await logTelegramOperationEvent({ role, actorId: actor?.id || null, chatId: ctx.from?.id, type: "help_search", metadata: { query: rawText.slice(0, 200), result_count: matches.length } }).catch(() => {});
      return;
    }

    if (state === "booking_review_comment" && ctx.session?.bookingReview?.reviewId) {
      const { reviewId, bookingId, authorRole = "client" } = ctx.session.bookingReview;
      const skip = /^(пропустить|skip)$/i.test(rawText);
      const authorId = authorRole === "provider"
        ? await resolveProviderIdByTelegramChatId(ctx.from?.id, { action: "review_client" })
        : (await getClientRowByChatId(pool, ctx.from?.id))?.id;
      if (!authorId) {
        ctx.session.state = null;
        ctx.session.bookingReview = null;
        await safeReply(ctx, "⚠️ Профиль автора отзыва не найден.");
        return;
      }
      if (!skip) {
        const comment = rawText.replace(/\s+/g, " ").trim().slice(0, 1000);
        if (!comment) {
          await safeReply(ctx, "Напишите комментарий или отправьте «Пропустить».");
          return;
        }
        await pool.query(
          `UPDATE reviews SET text=$1
            WHERE id=$2 AND author_role=$3 AND author_id=$4`,
          [comment, reviewId, authorRole, authorId]
        );
      }
      const booking = await getTelegramBooking(bookingId);
      const reviewResult = await pool.query(`SELECT rating,text FROM reviews WHERE id=$1`, [reviewId]);
      const review = reviewResult.rows[0];
      ctx.session.state = null;
      ctx.session.bookingReview = null;
      await safeReply(ctx, skip ? "✅ Оценка сохранена без комментария." : "✅ Спасибо. Оценка и комментарий опубликованы.");
      const recipientChatId = authorRole === "provider" ? booking?.client_chat_id : booking?.provider_chat_id;
      if (recipientChatId && review) {
        await bot.telegram.sendMessage(Number(recipientChatId), [
          `⭐ Новый отзыв по брони #${bookingId}`,
          `Оценка: ${Number(review.rating)}/5`,
          review.text ? `Комментарий: ${review.text}` : "Без комментария",
        ].join("\n"));
      }
      return;
    }

    if (state === "quick_booking_date" && ctx.session?.quickBooking?.requestId) {
      const date = parseBookingDate(rawText);
      if (!date) {
        await safeReply(ctx, "Укажите корректную дату в формате ДД.ММ.ГГГГ, например 09.11.2026.");
        return;
      }
      ctx.session.quickBooking.date = date;
      ctx.session.state = "quick_booking_guests";
      await safeReply(ctx, "Шаг 2 из 3. Сколько туристов будет в брони? Введите число от 1 до 100.");
      return;
    }

    if (state === "quick_booking_guests" && ctx.session?.quickBooking?.requestId) {
      const guests = parseGuestCount(rawText);
      if (!guests) {
        await safeReply(ctx, "Введите количество туристов целым числом от 1 до 100.");
        return;
      }
      ctx.session.quickBooking.guests = guests;
      ctx.session.state = "quick_booking_amount";
      await safeReply(ctx, "Шаг 3 из 3. Укажите итоговую стоимость в UZS, например 1 200 000.");
      return;
    }

    if (state === "quick_booking_amount" && ctx.session?.quickBooking?.requestId) {
      const amount = parseBookingAmount(rawText);
      if (!amount) {
        await safeReply(ctx, "Введите положительную итоговую сумму в UZS, например 1 200 000.");
        return;
      }
      const draft = { ...ctx.session.quickBooking, amount };
      try {
        const booking = await createBookingFromTelegramRequest({
          ...draft,
          providerChatId: ctx.from?.id,
        });
        ctx.session.state = null;
        ctx.session.quickBooking = null;
        await safeReply(ctx, `✅ Бронь создана и отправлена клиенту.\n\n${telegramBookingText(booking)}`, {
          parse_mode: "HTML",
        });
        await bot.telegram.sendMessage(Number(booking.request.client_tg_id),
          `📄 <b>Поставщик оформил бронь</b>\n\n${telegramBookingText({ ...booking, provider_name: "Поставщик" })}\n\nПроверьте данные и подтвердите или отклоните бронь.`,
          {
            parse_mode: "HTML",
            reply_markup: { inline_keyboard: [[
              { text: "✅ Подтвердить", callback_data: `tgbook:confirm:${booking.id}` },
              { text: "❌ Отклонить", callback_data: `tgbook:decline:${booking.id}` },
            ]] },
          });
      } catch (error) {
        const messages = {
          booking_exists: "По этой заявке бронь уже создана.",
          request_not_accepted: "Сначала примите заявку.",
          client_not_linked: "Клиенту нужно привязать аккаунт к Telegram перед созданием брони.",
          date_busy: "На эту дату у поставщика уже есть активная бронь. Укажите другую дату.",
          forbidden: "Недостаточно прав для создания этой брони.",
        };
        if (error?.code === "date_busy") {
          ctx.session.state = "quick_booking_date";
          delete ctx.session.quickBooking.date;
          delete ctx.session.quickBooking.guests;
        } else {
          ctx.session.state = null;
          ctx.session.quickBooking = null;
        }
        console.error("[tg-bot] quick booking create error:", error?.message || error);
        await safeReply(ctx, `⚠️ ${messages[error?.code] || "Не удалось создать бронь. Попробуйте позже."}`);
      }
      return;
    }

    const supplierReply = await consumeSupplierServiceOrderReply({ actorTelegramId: ctx.from?.id, text: rawText });
    if (supplierReply.ok) {
      await safeReply(ctx, "✅ Ответ отправлен DMC и сохранён в истории заказа.");
      return;
    }

    if (ctx.session?.state === "awaiting_provider_support_click_phone" || ctx.session?.pendingProviderSupportClick) {
      await handleProviderSupportClickPhoneInput(ctx, rawText);
      return;
    }

    if (ctx.session?.state === "awaiting_click_unlock_phone" || ctx.session?.pendingClickUnlock) {
      await handleClickUnlockPhoneInput(ctx, rawText);
      return;
    }

    if (/^(✅\s*)?(готово|done)$/i.test(rawText) && ctx.session?.awaitingProofForServiceId) {
      await finishProofSubmissionFromBot(ctx);
      return;
    }

    // ===================== EDIT WIZARD (svc_edit_*) =====================
    // Важно: чтобы редактирование услуг работало как раньше
    if (await handleSvcEditWizardText(ctx)) return;

    // ✅ 0) Менеджер может ответить без кнопок: "#<id> текст"
    if (MANAGER_CHAT_ID && isManagerChat(ctx)) {
      const parsed = parseManagerDirectReply(ctx.message?.text);
      if (parsed?.requestId && parsed?.message) {
        const requestId = Number(parsed.requestId);
        const replyText = String(parsed.message || "").trim();

        if (!replyText) {
          await ctx.reply("⚠️ Пустой ответ. Напишите текст сообщением.");
          return;
        }

        const req = await getReqById(requestId);
        if (!req) {
          await ctx.reply("⚠️ Заявка не найдена (или БД недоступна).");
          return;
        }

        // ✅ лог менеджера
        await logReqMessage({
          requestId,
          senderRole: "manager",
          senderTgId: ctx.from?.id,
          text: replyText,
        });

        // ✅ подтягиваем услугу для клиента (чтобы цена была БРУТТО)
        const svcForClient = await fetchTelegramService(req.service_id, "client");

        let titleLine = "";
        let priceLine = "";

        if (svcForClient) {
          const d = parseDetailsAny(svcForClient.details);
          const title = getServiceDisplayTitle(svcForClient);

          const priceRaw = pickPrice(d, svcForClient, "client"); // ✅ БРУТТО
          const priceWithCur = formatPriceWithCurrency(priceRaw);

          if (title) titleLine = `🏷 ${escapeMarkdown(title)}\n`;
          if (priceWithCur) priceLine = `💳 Цена для туристов: *${escapeMarkdown(priceWithCur)}*\n`;
        }

        const serviceUrl = SERVICE_URL_TEMPLATE
          .replace("{SITE_URL}", SITE_URL)
          .replace("{id}", String(req.service_id));

        const toClientText =
          `💬 Ответ по вашему запросу #${requestId}\n\n` +
          `Услуга ID: ${req.service_id}\n` +
          titleLine +
          priceLine +
          `Ссылка: ${serviceUrl}\n\n` +
          `Сообщение менеджера:\n${escapeMarkdown(replyText)}`;

        try {
          await sendRequestNotice(req.service_id, requestId, Number(req.client_tg_id), toClientText, {
            parse_mode: "Markdown",
            reply_markup: {
              inline_keyboard: [[
                { text: "💬 Дописать", callback_data: `reqadd:${requestId}` }
              ]]
            }
          });

          await ctx.reply(`✅ Отправлено клиенту (заявка #${requestId}).`);
        } catch (e) {
          console.error("[tg-bot] direct #reply send error:", e?.message || e);
          await ctx.reply("⚠️ Не удалось отправить клиенту. Возможно, клиент не писал боту / запретил сообщения.");
        }

        return; // важно: чтобы это сообщение не обработалось дальше
      }
    }

         // ✅ 1) Ответ оператора (владельца услуги / менеджера) клиенту (после нажатия "✍️ Ответить")
      if (
        ctx.session?.state === "awaiting_operator_reply" &&
        ctx.session?.operatorReplyRequestId
      ) {
        const requestId = Number(ctx.session.operatorReplyRequestId);
        const replyText = (ctx.message?.text || "").trim();
      
        if (!replyText) {
          await ctx.reply("⚠️ Пустой ответ. Напишите текст сообщением.");
          return;
        }
      
        // ✅ доступ: владелец своей услуги (или менеджер, если оставили доступ в isRequestOperatorChat)
        if (!(await isRequestOperatorChat(ctx, requestId))) {
          await ctx.reply("⛔ Недостаточно прав для ответа по этой заявке.");
          ctx.session.state = null;
          ctx.session.operatorReplyRequestId = null;
          return;
        }
      
        const req = await getReqById(requestId);
        if (!req) {
          await ctx.reply("⚠️ Не найдена заявка в БД (или БД недоступна).");
          ctx.session.state = null;
          ctx.session.operatorReplyRequestId = null;
          return;
        }
      
        // ✅ лог оператора
        await logReqMessage({
          requestId,
          senderRole: "operator",        // было "manager"
          senderTgId: ctx.from?.id,
          text: replyText,
        });
      
        // ✅ подтягиваем услугу для клиента (чтобы цена была БРУТТО)
        const svcForClient = await fetchTelegramService(req.service_id, "client");
      
        let titleLine = "";
        let priceLine = "";
      
        if (svcForClient) {
          const d = parseDetailsAny(svcForClient.details);
          const title = getServiceDisplayTitle(svcForClient);
      
          const priceRaw = pickPrice(d, svcForClient, "client"); // ✅ БРУТТО
          const priceWithCur = formatPriceWithCurrency(priceRaw);
      
          if (title) titleLine = `🏷 ${escapeMarkdown(title)}\n`;
          if (priceWithCur) priceLine = `💳 Цена для туристов: *${escapeMarkdown(priceWithCur)}*\n`;
        }
      
        const serviceUrl = SERVICE_URL_TEMPLATE
          .replace("{SITE_URL}", SITE_URL)
          .replace("{id}", String(req.service_id));
      
        const toClientText =
          `💬 Ответ по вашему запросу #${requestId}\n\n` +
          `Услуга ID: ${req.service_id}\n` +
          titleLine +
          priceLine +
          `Ссылка: ${serviceUrl}\n\n` +
          `Сообщение:\n${escapeMarkdown(replyText)}`;
      
        try {
          await sendRequestNotice(req.service_id, requestId, Number(req.client_tg_id), toClientText, {
            parse_mode: "Markdown",
            reply_markup: {
              inline_keyboard: [[
                { text: "💬 Дописать", callback_data: `reqadd:${requestId}` }
              ]]
            }
          });
      
          await ctx.reply(`✅ Отправлено клиенту (заявка #${requestId}).`);
        } catch (e) {
          console.error("[tg-bot] send to client error:", e?.message || e);
          await ctx.reply("⚠️ Не удалось отправить клиенту. Возможно, клиент не писал боту / запретил сообщения.");
        }
      
        // ✅ сброс состояния
        ctx.session.state = null;
        ctx.session.operatorReplyRequestId = null;
        return;
      }

      // ✅ 2) Клиент дописывает по существующей заявке (после кнопки "💬 Дописать")
      if (
        ctx.session?.state === "awaiting_request_add" &&
        ctx.session?.activeRequestId
      ) {
        const requestId = Number(ctx.session.activeRequestId);
        const dk = makeDedupKey(ctx, "ra", requestId);
          if (isDuplicateAndMark(ctx, dk)) {
            await ctx.reply("⚠️ Дополнение уже отправлено. Подождите немного.");
            ctx.session.state = null;
            ctx.session.activeRequestId = null;
            return;
          }
        const msg = (ctx.message?.text || "").trim();
        const from = ctx.from || {};
      
        if (!msg) {
          await ctx.reply("⚠️ Пустое сообщение. Напишите текст сообщением.");
          return;
        }
      
        const req = await getReqById(requestId);
        if (!req) {
          await ctx.reply("⚠️ Заявка не найдена (или БД недоступна).");
          ctx.session.state = null;
          ctx.session.activeRequestId = null;
          return;
        }
      
        // ✅ Логируем дописку клиента
        await logReqMessage({
          requestId,
          senderRole: "client",
          senderTgId: from?.id,
          text: msg,
        });
      
        // ✅ Находим владельца услуги
        const ownerChatId = await getOwnerChatIdByServiceId(req.service_id);
        if (!ownerChatId) {
          await ctx.reply(
            "⚠️ Владелец этой услуги ещё не подключил Telegram для получения заявок.\n" +
            "Попробуйте позже или выберите другую услугу."
          );
          ctx.session.state = null;
          ctx.session.activeRequestId = null;
          return;
        }
      
        const safeMsg = escapeMarkdown(msg);
        const safeUser = escapeMarkdown(from.username || "нет username");
        const safeFirst = escapeMarkdown(from.first_name || "");
        const safeLast = escapeMarkdown(from.last_name || "");
      
        const serviceUrl = SERVICE_URL_TEMPLATE
          .replace("{SITE_URL}", SITE_URL)
          .replace("{id}", String(req.service_id));
      
        const textForOwner =
          `➕ *Дополнение по заявке #${escapeMarkdown(String(requestId))}*\n` +
          `Услуга ID: *${escapeMarkdown(String(req.service_id))}*\n` +
          `Ссылка: ${escapeMarkdown(serviceUrl)}\n\n` +
          `От: ${safeFirst} ${safeLast} (@${safeUser})\n\n` +
          `*Сообщение:*\n${safeMsg}`;
      
        // ✅ Кнопки владельцу (удобно)
        const reply_markup = {
          inline_keyboard: [
            [{ text: "✍️ Ответить", callback_data: `reqreply:${requestId}` }],
            [{ text: "📜 История", callback_data: `reqhist:${requestId}` }],
          ],
        };
      
        await sendRequestNotice(req.service_id, requestId, Number(ownerChatId), textForOwner, {
          parse_mode: "Markdown",
          reply_markup,
        });

        await ctx.reply("✅ Дополнение отправлено владельцу услуги.");
      
        // сброс состояния (activeRequestId можно чистить, чтобы не зависало)
        ctx.session.state = null;
        ctx.session.activeRequestId = null;
        return;
      }

    // ✅ 3) Быстрый запрос (ТОЛЬКО владельцу услуги)
    if (state === "awaiting_request_message" && ctx.session?.pendingRequestServiceId) {
      const serviceId = ctx.session.pendingRequestServiceId;
      const dk = makeDedupKey(ctx, "rq", serviceId);
        if (isDuplicateAndMark(ctx, dk)) {
          await ctx.reply("⚠️ Сообщение уже отправлено. Подождите немного.");
          ctx.session.state = null;
          ctx.session.pendingRequestServiceId = null;
          ctx.session.pendingRequestSource = null;
          return;
        }

      const source = ctx.session.pendingRequestSource || null;
      const msg = String(ctx.message?.text || "").trim();
      if (!msg) {
        await ctx.reply("⚠️ Пустое сообщение. Напишите текст.");
        return;
      }
      const from = ctx.from || {};
      const chatId = ctx.chat.id;
    
      // 1) создаём заявку
      const requestId = await createReqRow({ serviceId, from, source });
    
      // 2) логируем сообщение клиента (если БД доступна)
      if (requestId) {
        await logReqMessage({
          requestId,
          senderRole: "client",
          senderTgId: from?.id,
          text: msg,
        });
      }
    
      // 3) находим владельца услуги
      let ownerChatId = null;
      try {
        ownerChatId = await getOwnerChatIdByServiceId(serviceId);
      } catch (e) {
        console.error("[tg-bot] getOwnerChatIdByServiceId error:", e?.message || e);
      }
    
      if (!ownerChatId) {
        await ctx.reply(
          "⚠️ Владелец этой услуги ещё не подключил Telegram для получения заявок.\n" +
          "Попробуйте позже."
        );
      ctx.session.state = null;
      ctx.session.pendingRequestServiceId = null;
      ctx.session.pendingRequestSource = null;
      return;
      }
    
      const safeFirst = escapeMarkdown(from.first_name || "");
      const safeLast = escapeMarkdown(from.last_name || "");
      const safeUsername = escapeMarkdown(from.username || "нет username");
      const safeMsg = escapeMarkdown(msg);
    
      const serviceUrl = SERVICE_URL_TEMPLATE
        .replace("{SITE_URL}", SITE_URL)
        .replace("{id}", String(serviceId));
    
      const textForOwner =
        "🆕 *Новый быстрый запрос Travella*\n\n" +
        (requestId ? `Заявка ID: *${escapeMarkdown(requestId)}*\n` : "") +
        `Услуга ID: *${escapeMarkdown(serviceId)}*\n` +
        `Ссылка: ${escapeMarkdown(serviceUrl)}\n` +
        `От: ${safeFirst} ${safeLast} (@${safeUsername})\n` +
        `Telegram chatId клиента: \`${chatId}\`\n\n` +
        "*Сообщение:*\n" +
        safeMsg;
    
      const inline_keyboard = [];
    
      if (requestId) {
        inline_keyboard.push([
          { text: "✅ Принято", callback_data: `reqst:${requestId}:accepted` },
          { text: "❌ Отклонено", callback_data: `reqst:${requestId}:rejected` },
        ]);
    
        inline_keyboard.push([{ text: "✍️ Ответить", callback_data: `reqreply:${requestId}` }]);
        inline_keyboard.push([{ text: "📜 История", callback_data: `reqhist:${requestId}` }]);
      }
    
      if (from.username) {
        inline_keyboard.push([
          { text: "💬 Написать пользователю", url: `https://t.me/${String(from.username).replace(/^@/, "")}` },
        ]);
      }
    
      const replyMarkup = inline_keyboard.length ? { inline_keyboard } : undefined;
    
      // ✅ отправляем ТОЛЬКО владельцу услуги
      await sendRequestNotice(serviceId, requestId, ownerChatId, textForOwner, {
        parse_mode: "Markdown",
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
    
      await ctx.reply("✅ Спасибо!\n\nЗапрос отправлен владельцу услуги.");
    
      ctx.session.state = null;
      ctx.session.pendingRequestServiceId = null;
      ctx.session.pendingRequestSource = null;
      return;
    }

    // 2) мастер создания отказных (tour + hotel)
    if (
      state &&
      (
        state.startsWith("svc_create_") ||
        state.startsWith("svc_hotel_") ||
        state.startsWith("svc_author_") ||
        state.startsWith("author_stay_") ||
        state.startsWith("author_day_") ||
        state.startsWith("author_included_") ||
        state.startsWith("author_excluded_") ||
        state.startsWith("author_language_")
      )
    ) {
      const text = ctx.message.text.trim();

      if (text.toLowerCase() === "отмена") {
        await clearProviderServiceDraft(ctx);
        resetServiceWizard(ctx);
        await ctx.reply("❌ Создание услуги отменено.");
        await ctx.reply("🧳 Выберите действие:", {
          reply_markup: {
            inline_keyboard: [
              [{ text: "📋 Мои услуги", callback_data: "prov_services:list" }],
              [{ text: "➕ Создать услугу", callback_data: "prov_services:create" }],
              [{ text: "⬅️ Назад", callback_data: "prov_services:back" }],
            ],
          },
        });
        return;
      }

      if (!ctx.session.serviceDraft) ctx.session.serviceDraft = {};
      const draft = ctx.session.serviceDraft;

      try {
        switch (state) {
        case "svc_author_title": {
          const v = normReq(text);
          if (v) draft.title = v;

          pushWizardState(ctx, "svc_author_title");
          ctx.session.state = "svc_author_country";
          await promptWizardState(ctx, "svc_author_country");
          return;
        }

        case "svc_author_country": {
          const v = await requireTextField(ctx, text, "Страна / направление", { min: 2 });
          if (!v) return;
          draft.country = v;

          pushWizardState(ctx, "svc_author_country");
          ctx.session.state = "svc_author_from";
          await promptWizardState(ctx, "svc_author_from");
          return;
        }

        case "svc_author_from": {
          const v = await requireTextField(ctx, text, "Город отправления / старт", { min: 2 });
          if (!v) return;
          draft.fromCity = v;

          pushWizardState(ctx, "svc_author_from");
          ctx.session.state = "svc_author_to";
          await promptWizardState(ctx, "svc_author_to");
          return;
        }

        case "svc_author_to": {
          const v = await requireTextField(ctx, text, "Маршрут / город прибытия", { min: 2 });
          if (!v) return;
          draft.toCity = v;

          pushWizardState(ctx, "svc_author_to");
          ctx.session.state = "svc_author_start";
          await promptWizardState(ctx, "svc_author_start");
          return;
        }

        case "svc_author_start": {
          const norm = normalizeAuthorDateInput(text);
          if (!norm) {
            await ctx.reply("😕 Не понял дату начала.\nВведите в формате *29.05.2026*.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }

          if (isPastYMD(norm)) {
            await ctx.reply("⚠️ Эта дата уже в прошлом. Укажите будущую дату.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }

          draft.flexibleDates = false;
          draft.startDate = norm;

          pushWizardState(ctx, "svc_author_start");
          ctx.session.state = "svc_author_end";
          await promptWizardState(ctx, "svc_author_end");
          return;
        }

        case "svc_author_end": {
          const norm = normalizeAuthorDateInput(text);
          if (!norm) {
            await ctx.reply("😕 Не понял дату окончания.\nВведите в формате *05.06.2026*.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }

          if (isPastYMD(norm)) {
            await ctx.reply("⚠️ Эта дата уже в прошлом. Укажите будущую дату окончания.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }

          if (draft.startDate && isBeforeYMD(norm, draft.startDate)) {
            await ctx.reply("⚠️ Дата окончания раньше даты начала. Укажите корректную дату.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }

          draft.endDate = norm;
          Object.assign(draft, calcAuthorDuration(draft.startDate, draft.endDate));

          pushWizardState(ctx, "svc_author_end");
          ctx.session.state = "svc_author_format";
          await promptWizardState(ctx, "svc_author_format");
          return;
        }

        case "svc_author_format": {
          const raw = String(text || "").trim().toLowerCase();
          const map = {
            group: "group",
            private: "private",
            custom: "custom",
            "групповой": "group",
            "индивидуальный": "private",
            "приватный": "private",
            "под запрос": "custom",
            "индивидуально": "private",
          };
          draft.tourFormat = map[raw] || raw || "group";

          pushWizardState(ctx, "svc_author_format");
          ctx.session.state = "svc_author_stays";
          await promptWizardState(ctx, "svc_author_stays");
          return;
        }

          case "svc_author_stays": {
            await ctx.reply(
              "🏨 Используйте кнопки ниже: добавьте проживание или продолжите дальше.",
              {
                reply_markup: {
                  inline_keyboard: [
                    [{ text: "➕ Добавить проживание", callback_data: "author_stay:add" }],
                    [{ text: "✅ Продолжить", callback_data: "author_stay:done" }],
                    [
                      { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
                      { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
                    ],
                  ],
                },
              }
            );
            return;
          }

            case "author_stay_city": {
              draft._stayCity = text;
            
              ctx.session.state = "author_stay_hotel";

              await persistProviderCreateWizard(ctx);
            
              await ctx.reply(
                "🏨 Укажите отель\n\nНапример:\nKar Hotel"
              );
              return;
            }
            
            case "author_stay_hotel": {
              draft._stayHotel = text;
            
              ctx.session.state = "author_stay_nights";

              await persistProviderCreateWizard(ctx);
            
              await ctx.reply(
                "🌙 Количество ночей\n\nНапример:\n2"
              );
              return;
            }
            
            case "author_stay_nights": {
              const nights =
                Number(String(text).replace(/[^\d]/g, "")) || 1;
            
              if (!draft.stays)
                draft.stays = [];
            
              draft.stays.push({
                city: draft._stayCity,
                hotel: draft._stayHotel,
                nights,
              });
            
              delete draft._stayCity;
              delete draft._stayHotel;
              
              ctx.session.state = "svc_author_stays";
              
              await persistProviderCreateWizard(ctx);
              
              const rows = draft.stays.map(
                (x, i) =>
                  `${i + 1}. ${x.city} — ${x.hotel} — ${x.nights} ноч.`
              );
            
              await ctx.reply(
                `🏨 Проживание\n\n${rows.join("\n")}`,
                {
                  reply_markup: {
                    inline_keyboard: [
                      [
                        {
                          text: "➕ Добавить ещё",
                          callback_data: "author_stay:add",
                        },
                      ],
                      [
                        {
                          text: "✅ Продолжить",
                          callback_data: "author_stay:done",
                        },
                      ],
                    ],
                  },
                }
              );
            
              return;
            }
          
          case "author_day_date": {
            const norm = normalizeAuthorDateInput(text);
            if (!norm) {
              await ctx.reply("😕 Не понял дату. Введите в формате *29.05.2026*.", {
                parse_mode: "Markdown",
                ...authorDayNavKeyboard({ skip: true }),
              });
              return;
            }

            draft._programDayDate = formatAuthorDateDMY(norm);
            ctx.session.state = "author_day_route";

            await persistProviderCreateWizard(ctx);

            await promptWizardState(ctx, "author_day_route");
            return;
          }

          case "author_day_route": {
            const v = await requireTextField(ctx, text, "Маршрут / локация дня", { min: 2 });
            if (!v) return;

            draft._programDayRoute = v;
            ctx.session.state = "author_day_title";

            await persistProviderCreateWizard(ctx);

            await promptWizardState(ctx, "author_day_title");
            return;
          }

          case "author_day_title": {
            const v = await requireTextField(ctx, text, "Заголовок дня", { min: 2 });
            if (!v) return;

            draft._programDayTitle = v;
            ctx.session.state = "author_day_items";

            await persistProviderCreateWizard(ctx);

            await promptWizardState(ctx, "author_day_items");
            return;
          }

          case "author_day_items": {
            const items = parseAuthorDayItemsInput(text);

            if (!items.length) {
              await ctx.reply(
                "😕 Добавьте хотя бы один пункт программы.\n\nПример:\nВстреча в аэропорту; Трансфер; Размещение в отеле",
                authorDayNavKeyboard({ skip: false })
              );
              return;
            }

            if (!draft.programDays) draft.programDays = [];

            const dayNumber = draft.programDays.length + 1;

            draft.programDays.push({
              day: dayNumber,
              date: draft._programDayDate,
              route: draft._programDayRoute,
              title: draft._programDayTitle,
              items,
              text: items.join("\n"),
            });

            draft.programDaysText = draft.programDays
              .map((d) => `${d.day} | ${d.date || ""} | ${d.route || ""} | ${d.title || ""} | ${(d.items || []).join("; ")}`)
              .join("\n");
            draft.program = draft.programDaysText;

            delete draft._programDayDate;
            delete draft._programDayRoute;
            delete draft._programDayTitle;

            ctx.session.state = "svc_author_program_days";

            await persistProviderCreateWizard(ctx);

            const rows = draft.programDays.map((d) => {
              const title = d.title ? ` — ${d.title}` : "";
              const route = d.route ? `\n   🛫 ${d.route}` : "";
              return `${d.day}. ${d.date || "без даты"}${title}${route}`;
            });

            await ctx.reply(
              `🗓 Программа тура\n\n${rows.join("\n\n")}`,
              {
                reply_markup: {
                  inline_keyboard: [
                    [{ text: "➕ Добавить ещё день", callback_data: "author_day:add" }],
                    [{ text: "✅ Продолжить", callback_data: "author_day:done" }],
                    [
                      { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
                      { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
                    ],
                  ],
                },
              }
            );

            return;
          }

          case "svc_author_program_days": {
            await ctx.reply(
              "🗓 Используйте кнопки ниже: добавьте день программы или продолжите дальше.",
              {
                reply_markup: {
                  inline_keyboard: [
                    [{ text: "➕ Добавить день программы", callback_data: "author_day:add" }],
                    [{ text: "✅ Продолжить", callback_data: "author_day:done" }],
                    [
                      { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
                      { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
                    ],
                  ],
                },
              }
            );
            return;
          }

        case "svc_author_included": {
          await ctx.reply(
            "✅ Используйте кнопки ниже: выберите пункты, добавьте свой пункт или нажмите «Продолжить».",
            {
              reply_markup: {
                inline_keyboard: buildAuthorIncludedKeyboard(draft.included),
              },
            }
          );
          return;
        }

        case "author_included_custom": {
          const custom = normReq(text);
          if (!custom) {
            await ctx.reply("⚠️ Введите пункт, который включён в стоимость.", { ...wizNavKeyboard() });
            return;
          }

          draft.included = toggleAuthorListItem(draft.included, custom);
          ctx.session.state = "svc_author_included";
          await replyAuthorIncludedBuilder(ctx);
          return;
        }

        case "svc_author_not_included": {
          await ctx.reply(
            "➖ Используйте кнопки ниже: выберите пункты, добавьте свой пункт или продолжите дальше.",
            {
              reply_markup: {
                inline_keyboard: buildAuthorExcludedKeyboard(draft.notIncluded),
              },
            }
          );
          return;
        }

        case "author_excluded_custom": {
          const custom = normReq(text);
          if (!custom) {
            await ctx.reply("⚠️ Введите пункт, который не включён в стоимость.", { ...wizNavKeyboard() });
            return;
          }

          draft.notIncluded = toggleAuthorListItem(draft.notIncluded, custom);
          ctx.session.state = "svc_author_not_included";
          await replyAuthorExcludedBuilder(ctx);
          return;
        }

        case "svc_author_pax": {
          const raw = String(text || "").trim();
          const m = raw.match(/(\d+)\D+(\d+)/);
          if (!m) {
            await ctx.reply("⚠️ Укажите минимум/максимум человек в формате `2/10`.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }

          const minPax = Number(m[1]);
          const maxPax = Number(m[2]);
          if (!Number.isFinite(minPax) || !Number.isFinite(maxPax) || minPax <= 0 || maxPax < minPax) {
            await ctx.reply("⚠️ Некорректное количество человек. Пример: `2/16`.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }

          draft.minPax = minPax;
          draft.maxPax = maxPax;

          pushWizardState(ctx, "svc_author_pax");
          ctx.session.state = "svc_author_language";
          await promptWizardState(ctx, "svc_author_language");
          return;
        }

        case "svc_author_language": {
          const v = await requireTextField(ctx, text, "Язык гида", { min: 2 });
          if (!v) return;

          draft.languages = Array.isArray(draft.languages) ? draft.languages : [];
          if (!draft.languages.includes(v)) draft.languages.push(v);
          draft.guideLanguage = draft.languages.join(", ");
          draft.language = draft.guideLanguage;

          pushWizardState(ctx, "svc_author_language");
          ctx.session.state = "svc_author_meeting";
          await promptWizardState(ctx, "svc_author_meeting");
          return;
        }

        case "author_language_custom": {
          const v = await requireTextField(ctx, text, "Язык гида", { min: 2 });
          if (!v) return;

          draft.languages = Array.isArray(draft.languages) ? draft.languages : [];
          if (!draft.languages.includes(v)) draft.languages.push(v);
          draft.guideLanguage = draft.languages.join(", ");
          draft.language = draft.guideLanguage;

          ctx.session.state = "svc_author_language";
          await promptWizardState(ctx, "svc_author_language");
          await persistProviderCreateWizard(ctx);
          return;
        }

                case "svc_author_meeting": {
          const v = await requireTextField(ctx, text, "Место встречи", { min: 2 });
          if (!v) return;
          draft.meetingPoint = v;

          pushWizardState(ctx, "svc_author_meeting");
          ctx.session.state = "svc_author_cancel";
          await promptWizardState(ctx, "svc_author_cancel");
          return;
        }

        case "svc_author_cancel": {
          const low = String(text || "").trim().toLowerCase();
          draft.cancellationPolicy = ["пропустить", "skip", "-", "нет"].includes(low) ? "" : normReq(text);
          draft.cancelPolicy = draft.cancellationPolicy;

          pushWizardState(ctx, "svc_author_cancel");
          ctx.session.state = "svc_create_price";
          await promptWizardState(ctx, "svc_create_price");
          return;
        }

    case "svc_create_title": {
          const v = await requireTextField(ctx, text, "Название", { min: 2 });
          if (!v) return;
          draft.title = v;
        
          pushWizardState(ctx, "svc_create_title");
          if (draft.category === "refused_hotel") {
            ctx.session.state = "svc_hotel_country";
            await promptWizardState(ctx, "svc_hotel_country");
            return;
          }
          ctx.session.state = "svc_create_tour_country";
          await promptWizardState(ctx, "svc_create_tour_country");
          return;
        }

        case "svc_create_tour_country": {
          const v = await requireTextField(ctx, text, "Страна", { min: 2 });
          if (!v) return;
          draft.country = v;
        
          pushWizardState(ctx, "svc_create_tour_country");
          ctx.session.state = "svc_create_tour_from";
          await promptWizardState(ctx, "svc_create_tour_from");
          return;
        }

        case "svc_create_tour_from": {
          const v = await requireTextField(ctx, text, "Город вылета", { min: 2 });
          if (!v) return;
          draft.fromCity = v;
        
          pushWizardState(ctx, "svc_create_tour_from");
          ctx.session.state = "svc_create_tour_to";
          await promptWizardState(ctx, "svc_create_tour_to");
          return;
        }
          
        case "svc_create_tour_to": {
          const v = await requireTextField(ctx, text, "Город прибытия", { min: 2 });
          if (!v) return;
          draft.toCity = v;
        
          pushWizardState(ctx, "svc_create_tour_to");
        
          const cat = String(draft.category || "");
          if (cat === "refused_flight") {
            ctx.session.state = "svc_create_flight_type";
            await promptWizardState(ctx, "svc_create_flight_type");
            return;
          }

          if (cat === "refused_ticket" || cat === "refused_event_ticket") {
            ctx.session.state = "svc_ticket_event_date";
            await promptWizardState(ctx, "svc_ticket_event_date");
            return;
          }
        
          ctx.session.state = "svc_create_tour_start";
          await promptWizardState(ctx, "svc_create_tour_start");
          return;
        }

        case "svc_create_tour_start": {
          const norm = normalizeDateInput(text);
          if (!norm) {
            await ctx.reply(
              "😕 Не понял дату начала.\nВведите *YYYY-MM-DD* или *YYYY.MM.DD*, например *2025-12-09*.",
              { parse_mode: "Markdown", ...wizNavKeyboard() }
            );
            return;
          }
          if (isPastYMD(norm)) {
            await ctx.reply("⚠️ Эта дата уже в прошлом. Укажите будущую дату.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          draft.startDate = norm;
          pushWizardState(ctx, "svc_create_tour_start");
          ctx.session.state = "svc_create_tour_end";
          await promptWizardState(ctx, "svc_create_tour_end");
          return;
        }

        case "svc_create_tour_end": {
          const normEnd = normalizeDateInput(text);
          if (!normEnd) {
            await ctx.reply("😕 Не понял дату окончания. Введите YYYY-MM-DD или YYYY.MM.DD.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          if (draft.startDate && isBeforeYMD(normEnd, draft.startDate)) {
            await ctx.reply(
              "⚠️ Дата окончания раньше даты начала.\n" +
                `Начало: ${draft.startDate}\nУкажите корректную дату окончания.`,
              { parse_mode: "Markdown", ...wizNavKeyboard() }
            );
            return;
          }
          if (isPastYMD(normEnd)) {
            await ctx.reply("⚠️ Эта дата уже в прошлом. Укажите будущую дату окончания.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          draft.endDate = normEnd;
          pushWizardState(ctx, "svc_create_tour_end");
          if (draft.category === "refused_hotel") {
            ctx.session.state = "svc_hotel_name";
            await promptWizardState(ctx, "svc_hotel_name");
            return;
          }
          ctx.session.state = "svc_create_flight_details";
          await promptWizardState(ctx, "svc_create_flight_details");
          return;
        }

        case "svc_create_flight_type": {
          const low = text.toLowerCase();
          const isRoundTrip = ["туда-обратно", "туда обратно", "round_trip", "round trip", "обратно", "2", "return"].includes(low);
          const isOneWay = ["в одну сторону", "одна сторона", "one_way", "one way", "1", "без обратно"].includes(low);
          if (!isRoundTrip && !isOneWay) {
            await ctx.reply("Выберите тип перелёта кнопкой: ➡️ В одну сторону или 🔁 Туда-обратно.", { ...wizNavKeyboard() });
            return;
          }
          draft.flightType = isRoundTrip ? "round_trip" : "one_way";
          draft.oneWay = !isRoundTrip;
          if (!isRoundTrip) draft.returnFlightDate = null;
          pushWizardState(ctx, "svc_create_flight_type");
          ctx.session.state = "svc_create_flight_departure";
          await promptWizardState(ctx, "svc_create_flight_departure");
          return;
        }

        case "svc_create_flight_departure": {
          const low = text.toLowerCase();
          if (["пропустить", "skip", "-", "нет"].includes(low)) {
            draft.departureFlightDate = null;
            pushWizardState(ctx, "svc_create_flight_departure");
            ctx.session.state = draft.category === "refused_flight" && draft.flightType === "round_trip"
              ? "svc_create_flight_return"
              : "svc_create_flight_details";
            await promptWizardState(ctx, ctx.session.state);
            return;
          }

          const norm = normalizeDateInput(text);
          if (!norm) {
            await ctx.reply(
              "😕 Не понял дату рейса вылета.\nВведите *YYYY-MM-DD* или *YYYY.MM.DD* или нажмите «⏭ Пропустить».",
              { parse_mode: "Markdown", ...wizNavKeyboard() }
            );
            return;
          }
          if (isPastYMD(norm)) {
            await ctx.reply("⚠️ Эта дата уже в прошлом. Укажите будущую дату или нажмите «⏭ Пропустить».", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          draft.departureFlightDate = norm;
          pushWizardState(ctx, "svc_create_flight_departure");
          ctx.session.state = draft.category === "refused_flight" && draft.flightType === "round_trip"
            ? "svc_create_flight_return"
            : "svc_create_flight_details";
          await promptWizardState(ctx, ctx.session.state);
          return;
        }

        case "svc_create_flight_return": {
          const low = text.toLowerCase();
          if (["пропустить", "skip", "-", "нет"].includes(low)) {
            draft.returnFlightDate = null;
            pushWizardState(ctx, "svc_create_flight_return");
            ctx.session.state = "svc_create_flight_details";
            await promptWizardState(ctx, ctx.session.state);
            return;
          }

          const norm = normalizeDateInput(text);
          if (!norm) {
            await ctx.reply(
              "😕 Не понял дату рейса обратно.\nВведите *YYYY-MM-DD* или *YYYY.MM.DD* или нажмите «⏭ Пропустить».",
              { parse_mode: "Markdown", ...wizNavKeyboard() }
            );
            return;
          }
          if (isPastYMD(norm)) {
            await ctx.reply("⚠️ Эта дата уже в прошлом. Укажите будущую дату или нажмите «⏭ Пропустить».", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          if (draft.departureFlightDate && isBeforeYMD(norm, draft.departureFlightDate)) {
            await ctx.reply(
              "⚠️ Дата рейса обратно раньше даты вылета.\n" +
                `Вылет: ${draft.departureFlightDate}\nУкажите корректную дату обратно или нажмите «⏭ Пропустить».`,
              { parse_mode: "Markdown", ...wizNavKeyboard() }
            );
            return;
          }
          draft.returnFlightDate = norm;
          pushWizardState(ctx, "svc_create_flight_return");
          ctx.session.state = "svc_create_flight_details";
          await promptWizardState(ctx, ctx.session.state);
          return;
        }

        case "svc_create_flight_airline": {
          // Legacy state: do not store airline separately; continue to unified flight details.
          pushWizardState(ctx, "svc_create_flight_airline");
          ctx.session.state = "svc_create_flight_details";
          await promptWizardState(ctx, "svc_create_flight_details");
          return;
        }

        case "svc_create_flight_details": {
          const low = text.toLowerCase();
          draft.flightDetails = ["пропустить", "skip", "-", "нет"].includes(low) ? null : text;
          if (draft.category === "refused_flight" && draft.flightDetails) {
            const normalizedFlight = normalizeRefusedFlightDetails({
              airline: draft.airline,
              flightNumber: draft.flightNumber,
              flightDetails: draft.flightDetails,
            });
            draft.airline = draft.airline || normalizedFlight.airline || "";
            draft.flightNumber = draft.flightNumber || normalizedFlight.flightNumber || "";
            draft.flightCode = draft.flightCode || normalizedFlight.flightCode || "";
          }
          pushWizardState(ctx, "svc_create_flight_details");
        
          const cat = String(ctx.session?.serviceDraft?.category || "");
          if (cat === "refused_flight") {
            ctx.session.state = "svc_create_price";
            await promptWizardState(ctx, "svc_create_price");
          } else {
            ctx.session.state = "svc_create_tour_hotel";
            await promptWizardState(ctx, "svc_create_tour_hotel");
          }
          return;
        }

        case "svc_ticket_event_date": {
          const norm = normalizeDateInput(text);
          if (!norm) {
            await ctx.reply("😕 Не понял дату мероприятия. Введите YYYY-MM-DD или YYYY.MM.DD.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          if (isPastYMD(norm)) {
            await ctx.reply("⚠️ Эта дата уже в прошлом. Укажите будущую дату.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          draft.eventDate = norm;
          draft.startDate = norm;
          pushWizardState(ctx, "svc_ticket_event_date");
          ctx.session.state = "svc_create_price";
          await promptWizardState(ctx, "svc_create_price");
          return;
        }

        case "svc_create_tour_hotel":
          draft.hotel = text;
          pushWizardState(ctx, "svc_create_tour_hotel");
          ctx.session.state = "svc_create_tour_accommodation";
          await promptWizardState(ctx, "svc_create_tour_accommodation");
          return;

        case "svc_create_tour_accommodation": {
          const v = await requireTextField(ctx, text, "Размещение", { min: 1 });
          if (!v) return;
          draft.accommodation = normalizeAccommodationInput(v);
        
          pushWizardState(ctx, "svc_create_tour_accommodation");
          ctx.session.state = "svc_create_tour_roomcat";
          await promptWizardState(ctx, "svc_create_tour_roomcat");
          return;
        }

        case "svc_create_tour_roomcat": {
          const low = text.toLowerCase();
          if (["пропустить", "skip", "-", "нет"].includes(low)) {
            draft.roomCategory = "";
            pushWizardState(ctx, "svc_create_tour_roomcat");
            ctx.session.state = "svc_create_tour_food";
            await promptWizardState(ctx, "svc_create_tour_food");
            return;
          }
        
          const v = await requireTextField(ctx, text, "Категория номера", { min: 1 });
          if (!v) return;
          draft.roomCategory = v;
        
          pushWizardState(ctx, "svc_create_tour_roomcat");
          ctx.session.state = "svc_create_tour_food";
          await promptWizardState(ctx, "svc_create_tour_food");
          return;
        }
        
        case "svc_create_tour_food": {
          const low = text.toLowerCase();
          if (["пропустить", "skip", "-", "нет"].includes(low)) {
            draft.food = "";
            pushWizardState(ctx, "svc_create_tour_food");
            ctx.session.state = "svc_create_tour_transfer";
            await promptWizardState(ctx, "svc_create_tour_transfer");
            return;
          }
        
          const v = await requireTextField(ctx, text, "Питание", { min: 1 });
          if (!v) return;
          draft.food = normalizeMealInput(v);
        
          pushWizardState(ctx, "svc_create_tour_food");
          ctx.session.state = "svc_create_tour_transfer";
          await promptWizardState(ctx, "svc_create_tour_transfer");
          return;
        }
          
        case "svc_create_tour_transfer": {
          const yn = parseYesNo(text);
          if (yn === null) {
            await ctx.reply("😕 Ответьте `да` или `нет`.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          draft.transferIncluded = yn;
          pushWizardState(ctx, "svc_create_tour_transfer");
          ctx.session.state = "svc_create_tour_insurance";
          await promptWizardState(ctx, "svc_create_tour_insurance");
          return;
        }

        case "svc_create_tour_insurance": {
          const yn = parseYesNo(text);
          if (yn === null) {
            await ctx.reply("😕 Ответьте `да` или `нет`.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          draft.insuranceIncluded = yn;
          pushWizardState(ctx, "svc_create_tour_insurance");
          ctx.session.state = "svc_create_tour_visa";
          await promptWizardState(ctx, "svc_create_tour_visa");
          return;
        }

        case "svc_create_tour_visa": {
          const yn = parseYesNo(text);
          if (yn === null) {
            await ctx.reply("😕 Ответьте `да` или `нет`.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          draft.visaIncluded = yn;
          pushWizardState(ctx, "svc_create_tour_visa");
          ctx.session.state = "svc_create_tour_early_checkin";
          await promptWizardState(ctx, "svc_create_tour_early_checkin");
          return;
        }
        
        case "svc_create_tour_early_checkin": {
          const yn = parseYesNo(text);
          if (yn === null) {
            await ctx.reply("😕 Ответьте `да` или `нет`.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          draft.earlyCheckIn = yn;
          pushWizardState(ctx, "svc_create_tour_early_checkin");
          ctx.session.state = "svc_create_tour_fast_track";
          await promptWizardState(ctx, "svc_create_tour_fast_track");
          return;
        }
        
        case "svc_create_tour_fast_track": {
          const yn = parseYesNo(text);
          if (yn === null) {
            await ctx.reply("😕 Ответьте `да` или `нет`.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          draft.arrivalFastTrack = yn;
          pushWizardState(ctx, "svc_create_tour_fast_track");
          ctx.session.state = "svc_create_price";
          await promptWizardState(ctx, "svc_create_price");
          return;
        }
        // ===== HOTEL FLOW =====
        case "svc_hotel_country": {
          const v = await requireTextField(ctx, text, "Страна", { min: 2 });
          if (!v) return;
          draft.country = v;
        
          pushWizardState(ctx, "svc_hotel_country");
          ctx.session.state = "svc_hotel_city";
          await promptWizardState(ctx, "svc_hotel_city");
          return;
        }
        
        case "svc_hotel_city": {
          const v = await requireTextField(ctx, text, "Город", { min: 2 });
          if (!v) return;
          draft.toCity = v;
        
          pushWizardState(ctx, "svc_hotel_city");
          ctx.session.state = "svc_hotel_name";
          await promptWizardState(ctx, "svc_hotel_name");
          return;
        }

        case "svc_hotel_name":
          draft.hotel = text;
          pushWizardState(ctx, "svc_hotel_name");
          ctx.session.state = "svc_hotel_checkin";
          await promptWizardState(ctx, "svc_hotel_checkin");
          return;

        case "svc_hotel_checkin": {
          const norm = normalizeDateInput(text);
          if (!norm) {
            await ctx.reply("😕 Не понял дату заезда. Введите YYYY-MM-DD или YYYY.MM.DD.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          if (isPastYMD(norm)) {
            await ctx.reply("⚠️ Эта дата в прошлом. Укажите будущую дату заезда.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          draft.startDate = norm;
          pushWizardState(ctx, "svc_hotel_checkin");
          ctx.session.state = "svc_hotel_checkout";
          await promptWizardState(ctx, "svc_hotel_checkout");
          return;
        }

        case "svc_hotel_checkout": {
          const normEnd = normalizeDateInput(text);
          if (!normEnd) {
            await ctx.reply("😕 Не понял дату выезда. Введите YYYY-MM-DD или YYYY.MM.DD.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          if (draft.startDate && isBeforeYMD(normEnd, draft.startDate)) {
            await ctx.reply(
              "⚠️ Дата выезда раньше даты заезда.\n" +
                `Заезд: ${draft.startDate}\nУкажите корректную дату выезда.`,
              { parse_mode: "Markdown", ...wizNavKeyboard() }
            );
            return;
          }
          if (isPastYMD(normEnd)) {
            await ctx.reply("⚠️ Эта дата в прошлом. Укажите будущую дату выезда.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          draft.endDate = normEnd;
          pushWizardState(ctx, "svc_hotel_checkout");
          ctx.session.state = "svc_hotel_roomcat";
          await promptWizardState(ctx, "svc_hotel_roomcat");
          return;
        }

        case "svc_hotel_roomcat":
          draft.roomCategory = text;
          pushWizardState(ctx, "svc_hotel_roomcat");
          ctx.session.state = "svc_hotel_accommodation";
          await promptWizardState(ctx, "svc_hotel_accommodation");
          return;

        case "svc_hotel_accommodation":
          draft.accommodation = normalizeAccommodationInput(text);
          pushWizardState(ctx, "svc_hotel_accommodation");
          ctx.session.state = "svc_hotel_food";
          await promptWizardState(ctx, "svc_hotel_food");
          return;

        case "svc_hotel_food":
          draft.food = normalizeMealInput(text);
          pushWizardState(ctx, "svc_hotel_food");
          ctx.session.state = "svc_hotel_halal";
          await promptWizardState(ctx, "svc_hotel_halal");
          return;

        case "svc_hotel_halal": {
          const yn = parseYesNo(text);
          if (yn === null) {
            await ctx.reply("😕 Ответьте `да` или `нет`.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          draft.halal = yn;
          pushWizardState(ctx, "svc_hotel_halal");
          ctx.session.state = "svc_hotel_transfer";
          await promptWizardState(ctx, "svc_hotel_transfer");
          return;
        }

        case "svc_hotel_transfer":
          draft.transfer = text;
          pushWizardState(ctx, "svc_hotel_transfer");
          ctx.session.state = "svc_hotel_changeable";
          await promptWizardState(ctx, "svc_hotel_changeable");
          return;

        case "svc_hotel_changeable": {
          const yn = parseYesNo(text);
          if (yn === null) {
            await ctx.reply("😕 Ответьте `да` или `нет`.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          draft.changeable = yn;
          pushWizardState(ctx, "svc_hotel_changeable");
          ctx.session.state = "svc_hotel_pax";
          await promptWizardState(ctx, "svc_hotel_pax");
          return;
        }

        case "svc_hotel_pax": {
          const pax = parsePaxTriple(text);
          if (!pax) {
            await ctx.reply(
              "😕 Не понял формат. Введите строго *ADT/CHD/INF*, например *2/1/0*.",
              { parse_mode: "Markdown", ...wizNavKeyboard() }
            );
            return;
          }
          draft.adt = pax.adt;
          draft.chd = pax.chd;
          draft.inf = pax.inf;
          pushWizardState(ctx, "svc_hotel_pax");
          ctx.session.state = "svc_hotel_insurance";
          await promptWizardState(ctx, "svc_hotel_insurance");
          return;
        }

        case "svc_hotel_insurance": {
          const yn = parseYesNo(text);
          if (yn === null) {
            await ctx.reply("😕 Ответьте `да` или `нет`.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          draft.insuranceIncluded = yn;
          pushWizardState(ctx, "svc_hotel_insurance");
          ctx.session.state = "svc_hotel_early_checkin";
          await promptWizardState(ctx, "svc_hotel_early_checkin");
          return;
        }
        
        case "svc_hotel_early_checkin": {
          const yn = parseYesNo(text);
          if (yn === null) {
            await ctx.reply("😕 Ответьте `да` или `нет`.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          draft.earlyCheckIn = yn;
          pushWizardState(ctx, "svc_hotel_early_checkin");
          ctx.session.state = "svc_hotel_fast_track";
          await promptWizardState(ctx, "svc_hotel_fast_track");
          return;
        }
        
        case "svc_hotel_fast_track": {
          const yn = parseYesNo(text);
          if (yn === null) {
            await ctx.reply("😕 Ответьте `да` или `нет`.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }
          draft.arrivalFastTrack = yn;
          pushWizardState(ctx, "svc_hotel_fast_track");
          ctx.session.state = "svc_create_price";
          await promptWizardState(ctx, "svc_create_price");
          return;
        }
        case "svc_create_price":
          draft.price = text;
          pushWizardState(ctx, "svc_create_price");
          ctx.session.state = "svc_create_grossPrice";
          await promptWizardState(ctx, "svc_create_grossPrice");
          return;

        case "svc_create_grossPrice": {
          const lower = text.trim().toLowerCase();
          draft.grossPrice = lower === "пропустить" || lower === "нет" ? null : text;
          pushWizardState(ctx, "svc_create_grossPrice");
          // Срочность не спрашиваем вручную: она вычисляется из срока актуальности.
          ctx.session.state = "svc_create_expiration";
          await promptWizardState(ctx, "svc_create_expiration");
          return;
        }
        case "svc_create_urgency": {
          // Legacy fallback для старых сессий после деплоя: ручной шаг больше не используется.
          ctx.session.state = "svc_create_expiration";
          await promptWizardState(ctx, "svc_create_expiration");
          return;
        }

        case "svc_create_expiration": {
          const lower = text.trim().toLowerCase();
          // строгая проверка, чтобы не пропускать "2026.29.01" и похожие
          const normExp = normalizeDateTimeInputStrict(text);

          if (normExp === null && lower !== "нет") {
            await ctx.reply(
              "😕 Не понял дату актуальности.\nВведите *YYYY-MM-DD HH:mm* или *YYYY.MM.DD HH:mm* или `нет`.",
              { parse_mode: "Markdown", ...wizNavKeyboard() }
            );
            return;
          }

          if (normExp && isPastDateTime(normExp)) {
            await ctx.reply("⚠️ Дата актуальности уже в прошлом. Укажите будущую или `нет`.", {
              parse_mode: "Markdown",
              ...wizNavKeyboard(),
            });
            return;
          }

          if (normExp && isExpirationAfterTripStart(draft, normExp)) {
            await ctx.reply(
              "⚠️ Срок актуальности не может быть позже даты начала тура / вылета.\n" +
                "Укажите дату и время до начала услуги или напишите `нет`.",
              { parse_mode: "Markdown", ...wizNavKeyboard() }
            );
            return;
          }

          draft.expiration = normExp;
          await advanceAfterCalendarDate(ctx, "svc_create_expiration");
          return;
        }

        case "svc_create_additional_contact": {
          const contact = text.trim();
          if (/^пропустить$/iu.test(contact)) {
            delete draft.additionalContact;
          } else {
            if (contact.length > 500) {
              await ctx.reply("Укажите дополнительный контакт длиной до 500 символов или нажмите «Пропустить».", wizNavKeyboard());
              return;
            }
            draft.additionalContact = contact;
          }
          pushWizardState(ctx, "svc_create_additional_contact");
          ctx.session.state = "svc_create_photo";
          await promptWizardState(ctx, "svc_create_photo");
          return;
        }

        case "svc_create_photo":
          if (text.trim().toLowerCase() === "пропустить") {
            draft.images = [];
            await finishCreateServiceFromWizard(ctx);
            return;
          }
          await ctx.reply("🖼 Отправьте фото сообщением (как картинку) или нажмите «⏭ Пропустить».", {
            parse_mode: "Markdown",
            ...wizNavKeyboard(),
          });
          return;

        default:
          break;
        }
      } finally {
        await persistProviderCreateWizard(ctx);
      }
    }
  } catch (e) {
    console.error("[tg-bot] error handling text:", e);
    try {
      await ctx.reply(
        "⚠️ Произошла ошибка.\nПопробуйте ещё раз или начните заново через «🧳 Мои услуги» → «➕ Создать услугу»."
      );
    } catch (_) {}
  }

  return next();
});

/* ===================== PHOTO HANDLER (wizard create) ===================== */

bot.on("photo", async (ctx, next) => {
  try {
    // 0) Фото-подтверждения для уже созданной refused-услуги
    const proofServiceId = ctx.session?.awaitingProofForServiceId;
    if (proofServiceId) {
      await assertTelegramActorOwnsService(ctx, proofServiceId, "proof_upload");
      const photos = ctx.message?.photo;
      const best = Array.isArray(photos) && photos.length
        ? photos[photos.length - 1]
        : null;
      const fileId = best?.file_id;

      if (!fileId) {
        await safeReply(ctx, "⚠️ Не удалось получить file_id. Отправьте скриншот ещё раз.");
        return;
      }

      // 🔥 конвертация Telegram file_id → data:image
      let proofDataUrl = null;
      try {
        const link = await bot.telegram.getFileLink(fileId);
        const url = String(link || "").trim();

        const r = await axiosBase.get(url, {
          responseType: "arraybuffer",
          timeout: 15000,
        });

        const buf = Buffer.from(r.data);
        if (!buf.length || buf.length > 6 * 1024 * 1024) {
          throw new Error("file too large or empty");
        }

        let mime = "image/jpeg";
        try {
          const pathname = new URL(url).pathname || "";
          if (pathname.endsWith(".png")) mime = "image/png";
          else if (pathname.endsWith(".webp")) mime = "image/webp";
          else if (pathname.endsWith(".gif")) mime = "image/gif";
        } catch {}

        proofDataUrl = `data:${mime};base64,${buf.toString("base64")}`;
      } catch (e) {
        console.error("[tg] proof convert error:", e);
        await safeReply(
          ctx,
          "⚠️ Не удалось обработать скриншот. Попробуйте отправить другое изображение."
        );
        return;
      }

      const svcRes = await pool.query(
        `
          SELECT id, details, status, moderation_status
            FROM services
           WHERE id = $1
           LIMIT 1
        `,
        [proofServiceId]
      );

      if (!svcRes.rows.length) {
        await safeReply(ctx, "⚠️ Услуга для привязки скриншотов не найдена.");
        return;
      }

      const currentDetails =
        svcRes.rows[0].details && typeof svcRes.rows[0].details === "object"
          ? svcRes.rows[0].details
          : {};

      const proofImages = Array.isArray(currentDetails.proofImages)
        ? currentDetails.proofImages.filter(Boolean)
        : [];

      if(svcRes.rows[0]?.status==="pending" || svcRes.rows[0]?.moderation_status==="pending"){await safeReply(ctx,"Услуга уже на модерации. Изменять proof сейчас нельзя.");return;}
      proofImages.push(proofDataUrl);

      const nextDetails = {
        ...currentDetails,
        proofImages,
      };

      const proofUpdate=await pool.query(
        `
          UPDATE services
             SET details = $1::jsonb,
                 updated_at = NOW()
           WHERE id = $2 AND status IS DISTINCT FROM 'pending' AND moderation_status IS DISTINCT FROM 'pending'
        `,
        [JSON.stringify(nextDetails), proofServiceId]
      );

      if(!proofUpdate.rowCount){await safeReply(ctx,"Статус услуги изменился. Обновите карточку.");return;}
      await trackProviderFunnelFromBot(ctx, "proof_uploaded", {
        serviceId: proofServiceId,
        status: "proof_uploaded",
        meta: { proof_count: proofImages.length },
      });

      await safeReply(
        ctx,
        `📎 Доказательство загружено.\nСейчас загружено: ${proofImages.length} шт.\n\nПроверьте материалы и отправьте услугу на модерацию.`,
        buildProofKeyboard(proofServiceId, proofImages.length, ctx.session?.awaitingProofForCategory || ctx.session?.serviceDraft?.category)
      );
      return;
    }

    // 1) Фото в режиме редактирования изображений услуги
    if (await handleSvcEditWizardPhoto(ctx)) return;

    // 1b) Старый режим редактирования
    const legacyState = ctx.session?.state;
    const legacyDraft = ctx.session?.serviceDraft;

    if (legacyState === "svc_edit_images" && legacyDraft) {
      const photos = ctx.message?.photo;
      const best = Array.isArray(photos) && photos.length
        ? photos[photos.length - 1]
        : null;
      const fileId = best?.file_id;

      if (!fileId) {
        await safeReply(ctx, "⚠️ Не удалось получить file_id. Отправьте фото ещё раз.");
        return;
      }

      const tgRef = `tg:${fileId}`;
      if (!Array.isArray(legacyDraft.images)) legacyDraft.images = [];
      legacyDraft.images.push(tgRef);

      await safeReply(
        ctx,
        `✅ Фото добавлено. Сейчас в услуге: ${legacyDraft.images.length} шт.\n\nОтправьте ещё фото или нажмите «✅ Готово».`,
        buildEditImagesKeyboard(legacyDraft)
      );
      return;
    }

    // 2) Фото в мастере создания услуги
    const state = ctx.session?.state;
    const draft = ctx.session?.serviceDraft;

    const wizStep = ctx.session?.wiz?.step;
    const isCreatePhotoStep =
      state === "svc_create_photo" || wizStep === "create_images";

    if (!isCreatePhotoStep || !draft) return next();

    const photos = ctx.message?.photo;
    const best = Array.isArray(photos) && photos.length
      ? photos[photos.length - 1]
      : null;
    const fileId = best?.file_id;

    if (!fileId) {
      await safeReply(ctx, "⚠️ Не удалось получить file_id. Отправьте фото ещё раз.");
      return;
    }

    const tgRef = `tg:${fileId}`;
    if (!Array.isArray(draft.images)) draft.images = [];
    draft.images.push(tgRef);
    draft.telegramPhotoFileId = fileId;

    if (state === "svc_create_photo") {
      await persistProviderCreateWizard(ctx);
      await safeReply(
        ctx,
        `✅ Фото добавлено. Сейчас выбрано: ${draft.images.length} шт.\n\nОтправьте ещё фото или нажмите «✅ Готово».`,
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "🧹 Очистить фото", callback_data: "svc_photo:clear" }],
              [{ text: "✅ Завершить фото", callback_data: "svc_photo:done" }],
              [{ text: "⏭ Пропустить", callback_data: "svc_wiz:skip" }],
              [
                { text: "⬅️ Назад", callback_data: "svc_wiz:back" },
                { text: "❌ Отмена", callback_data: "svc_wiz:cancel" },
              ],
            ],
          },
        }
      );
      return;
    }

    await persistProviderCreateWizard(ctx);

    await safeReply(
      ctx,
      `✅ Фото добавлено. Сейчас выбрано: ${draft.images.length} шт.`
    );
  } catch (e) {
    console.error("photo handler error:", e);
    await safeReply(
      ctx,
      "⚠️ Ошибка при обработке фото. Попробуйте ещё раз."
    );
  }
});

async function finishProofSubmissionFromBot(ctx) {
  try {
    const serviceId = Number(ctx.session?.awaitingProofForServiceId || 0);
    if (!serviceId) return;
    await assertTelegramActorOwnsService(ctx, serviceId, "proof_submit");

    const svcRes = await pool.query(
      `
        SELECT id, provider_id, category, title, price, details, images, expiration_at, status, moderation_status
          FROM services
         WHERE id = $1
         LIMIT 1
      `,
      [serviceId]
    );

    if (!svcRes.rows.length) {
      ctx.session.awaitingProofForServiceId = null;
      ctx.session.awaitingProofForCategory = null;

      await safeReply(
        ctx,
        "⚠️ Услуга для подтверждения не найдена. Создайте услугу заново."
      );
      return;
    }

    const details =
      svcRes.rows[0].details && typeof svcRes.rows[0].details === "object"
        ? svcRes.rows[0].details
        : {};

    const proofImages = Array.isArray(details.proofImages)
      ? details.proofImages.filter(Boolean)
      : [];

    if (proofImages.length === 0) {
      await safeReply(
        ctx,
        "⚠️ Сначала отправьте хотя бы один скриншот, подтверждающий подлинность брони."
      );
      return;
    }

    const quality = buildRefusedQuality(svcRes.rows[0]);
    if (!quality.canSubmit) {
      await safeReply(
        ctx,
        `${formatQualityText(svcRes.rows[0])}

Нажмите <b>🧾 Предпросмотр карточки</b> или быстрые кнопки редактирования, затем отправьте повторно.`,
        { parse_mode: "HTML", ...buildProofKeyboard(serviceId, proofImages.length, ctx.session?.awaitingProofForCategory || ctx.session?.serviceDraft?.category) }
      );
      return;
    }

    await require("../utils/serviceModerationEvents").ensureServiceModerationEvents(pool);
    const activeCorrection=await require("../utils/providerCorrections").readProviderCorrection(pool,svcRes.rows[0]);
    if(activeCorrection){await safeReply(ctx,"↩️ Перед повторной отправкой проверьте замечания и отметьте чеклист.",{reply_markup:{inline_keyboard:[[{text:"Открыть замечания",callback_data:`corr:open:${serviceId}`}]]}});return;}

    const chatId = getActorId(ctx);
    if (!chatId) {
      await safeReply(ctx, "⚠️ Не удалось определить пользователя. Попробуйте ещё раз.");
      return;
    }

    const { data } = await axios.post(
      `/api/telegram/provider/${chatId}/services/${serviceId}/submit`
    );

    if (!data || data.success === false) {
      const details = Array.isArray(data?.blockerDetails) ? data.blockerDetails : [];
      const labels = details.map((b) => b?.label).filter(Boolean);
      await safeReply(
        ctx,
        labels.length
          ? `⚠️ Пока нельзя отправить на модерацию.\n\nИсправьте:\n${labels.map((x) => `• ${x}`).join("\n")}`
          : "⚠️ Не удалось отправить услугу на модерацию. Попробуйте позже."
      );
      return;
    }

    await trackProviderFunnelFromBot(ctx, "submitted_to_moderation", {
      serviceId,
      status: "pending",
      meta: { proof_required: true },
    });

    ctx.session.awaitingProofForServiceId = null;
    ctx.session.awaitingProofForCategory = null;

    await safeReply(
      ctx,
      `📨 Услуга #${serviceId} отправлена на модерацию.\n\n` +
        `Статус: ⏳ На модерации\n` +
        `Доказательства подлинности прикреплены.\n\n` +
        `После одобрения объявление появится в Travella, маркетплейсе и Telegram-поиске.`
    );

    await safeReply(ctx, "Что делаем дальше? 👇", {
      reply_markup: {
        inline_keyboard: [
          [{ text: "📋 Мои услуги", callback_data: "prov_services:list" }],
          [{ text: "➕ Создать услугу", callback_data: "prov_services:create" }],
          [{ text: "⬅️ Назад", callback_data: "prov_services:back" }],
        ],
      },
    });

    await replyProviderSupportPrompt(ctx, serviceId);
  } catch (e) {
    const payload = e?.response?.data || null;
    const labels = Array.isArray(payload?.blockerDetails) ? payload.blockerDetails.map((b) => b?.label).filter(Boolean) : [];
    console.error("[tg-bot] proof done error:", payload || e);
    await safeReply(
      ctx,
      e instanceof ProviderTelegramResolutionError
        ? "⚠️ Telegram ID неоднозначно привязан к нескольким поставщикам. Отправка остановлена; обратитесь в поддержку."
        : labels.length
        ? `⚠️ Пока нельзя отправить на модерацию.\n\nИсправьте:\n${labels.map((x) => `• ${x}`).join("\n")}`
        : "⚠️ Ошибка при завершении отправки на модерацию. Попробуйте ещё раз."
    );
  }
}

bot.action(/^proof:submit:(\d+)$/, async (ctx) => {
  ctx.session=ctx.session||{};
  ctx.session.awaitingProofForServiceId=Number(ctx.match[1]);
  await safeCb(ctx, "Отправляем на модерацию…");
  await finishProofSubmissionFromBot(ctx);
});

bot.action(/^proof:add_more:(\d+)$/, async (ctx) => {
  if(ctx.chat?.type!=="private")return;
  try {
    const serviceId=Number(ctx.match[1]);
    const actorId=getActorId(ctx);
    if(!actorId||await ensureProviderRole(ctx)!=="provider")return;
    const {data}=await axios.get(`/api/telegram/provider/${actorId}/services/${serviceId}`);
    const svc=data?.service||data?.item||data?.data;
    if(!svc||Number(svc.id)!==serviceId||svc.status!=="draft")return safeReply(ctx,"🔄 Откройте актуальную карточку услуги.");
    ctx.session=ctx.session||{};
    ctx.session.awaitingProofForServiceId=serviceId;
    ctx.session.awaitingProofForCategory=svc.category;
    await safeCb(ctx,"📎 Добавьте подтверждение");
    await replyProofUploadPrompt(ctx,{serviceId,category:svc.category,service:svc});
    try{await bookingProofSources.prompt(ctx,serviceId);}catch{}
  } catch { await safeReply(ctx,"🔄 Не удалось открыть подтверждения. Попробуйте ещё раз."); }
});



async function startQuickProofEdit(ctx, serviceId, group) {
  try {
    const role = await ensureProviderRole(ctx);
    if (role !== "provider") {
      await safeReply(ctx, "⚠️ Редактирование доступно только поставщикам.");
      return;
    }
    const actorId = getActorId(ctx);
    if (!actorId) {
      await safeReply(ctx, "⚠️ Не удалось определить пользователя. Откройте бота в ЛС и попробуйте ещё раз.");
      return;
    }
    const { data } = await axios.get(`/api/telegram/provider/${actorId}/services/${serviceId}`);
    const svc = data?.service || data?.item || data?.data || null;
    if (!svc || Number(svc.id) !== Number(serviceId)) {
      await safeReply(ctx, "⚠️ Услуга не найдена.");
      return;
    }
    const category = String(svc.category || svc.type || "refused_tour").trim();
    const det = parseDetailsAny(svc.details);
    const draft = {
      id: svc.id,
      category,
      title: svc.title || det.title || det.eventName || det.hotel || "",
      price: det.netPrice ?? det.price ?? svc.price ?? "",
      grossPrice: det.grossPrice ?? svc.grossPrice ?? "",
      companion: det.companion,
      expiration: det.expiration || svc.expiration || "",
      isActive: typeof det.isActive === "boolean" ? det.isActive : true,
      country: det.directionCountry || det.country || "",
      fromCity: det.directionFrom || det.fromCity || "",
      toCity: det.directionTo || det.toCity || det.city || det.location || "",
      startDate: det.startDate || det.eventDate || det.checkinDate || "",
      endDate: det.endDate || det.checkoutDate || "",
      flightType: det.flightType || (det.oneWay === false ? "round_trip" : "one_way"),
      oneWay: det.oneWay ?? det.flightType !== "round_trip",
      airline: det.airline || "",
      departureFlightDate: det.departureFlightDate || det.startFlightDate || det.startDate || "",
      returnFlightDate: det.returnFlightDate || det.returnDate || det.endFlightDate || det.endDate || "",
      flightDetails: det.flightDetails || det.flightNumber || det.baggage || "",
      hotel: det.hotel || det.hotelName || "",
      accommodation: det.accommodation || "",
      roomCategory: det.roomCategory || det.accommodationCategory || "",
      food: det.food || "",
      halal: typeof det.halal === "boolean" ? det.halal : false,
      transfer: det.transfer || "",
      transferIncluded: !!det.transferIncluded || !!det.transfer || /^(да|yes|true|1|included|включено)$/i.test(String(det.transfer || "").trim()),
      changeable: typeof det.changeable === "boolean" ? det.changeable : false,
      insuranceIncluded: !!det.insuranceIncluded,
      visaIncluded: !!det.visaIncluded,
      earlyCheckIn: !!det.earlyCheckIn,
      arrivalFastTrack: !!det.arrivalFastTrack,
      adt: det.adt || 0,
      chd: det.chd || 0,
      inf: det.inf || 0,
      eventName: det.eventName || svc.title || "",
      eventCategory: det.eventCategory || "",
      ticketDetails: det.ticketDetails || "",
      location: det.location || det.city || det.directionTo || "",
      images: parseImagesAny(svc.images),
    };

    let step = "svc_edit_title";
    if (group === "price") step = "svc_edit_price";
    else if (group === "dates") {
      if (category === "refused_flight") step = "svc_edit_flight_type";
      else if (category === "refused_ticket" || category === "refused_event_ticket") step = "svc_edit_ticket_date";
      else if (category === "refused_hotel") step = "svc_edit_hotel_checkin";
      else step = "svc_edit_tour_start";
    } else if (group === "details") {
      if (category === "refused_flight") step = "svc_edit_flight_details";
      else if (category === "refused_ticket" || category === "refused_event_ticket") step = "svc_edit_ticket_city";
      else if (category === "refused_hotel") step = "svc_edit_hotel_name";
      else step = "svc_edit_title";
    }

    if (!ctx.session) ctx.session = {};
    ctx.session.serviceDraft = draft;
    ctx.session.editingServiceId = svc.id;
    ctx.session.wizardStack = [];
    ctx.session.state = step;
    ctx.session.editWiz = ctx.session.editWiz || {};
    ctx.session.editWiz.step = step;

    await promptEditState(ctx, step);
  } catch (e) {
    console.error("[tg-bot] proof quick edit error:", e?.response?.data || e?.message || e);
    await safeReply(ctx, "⚠️ Не удалось открыть быстрое редактирование. Используйте кнопку ✏️ Редактировать в карточке услуги.");
  }
}

bot.action(/^proof:edit:(\d+):(price|dates|details)$/, async (ctx) => {
  await safeCb(ctx, "Открываю редактирование…");
  await startQuickProofEdit(ctx, Number(ctx.match[1]), String(ctx.match[2]));
});

bot.action(/^proof:card:(\d+)$/, async (ctx) => {
  await safeCb(ctx);
  await sendProofCardPreview(ctx, Number(ctx.match[1]));
});

bot.action(/^proof:view:(\d+)$/, async (ctx) => {
  await safeCb(ctx, "Показываю доказательства");
  await sendProofPreview(ctx, Number(ctx.match[1]));
});

bot.action("proof:delete_last", async (ctx) => {
  await safeCb(ctx, "Удаляю последнее доказательство…");
  await deleteLastProofImage(ctx);
});

bot.action("proof:cancel", async (ctx) => {
  await safeCb(ctx, "Отправка отменена");
  if (!ctx.session) ctx.session = {};
  ctx.session.awaitingProofForServiceId = null;
  ctx.session.awaitingProofForCategory = null;
  await safeReply(ctx, "❌ Отправка на модерацию отменена. Услуга сохранена как черновик/ожидающая подтверждения.");
});

bot.hears(/^(готово|done)$/i, async (ctx) => {
  await finishProofSubmissionFromBot(ctx);
});

function looksLikeInlineServiceCardText(text) {
  const t = String(text || "").trim();
  if (!t) return false;

  const serviceMarkers = [
    "🆕 НОВЫЙ ОТКАЗНОЙ",
    "Новый отказной",
    "#R",
    "Проверенный поставщик Travella",
    "Проверенный поставщик платформы Travella.uz",
    "Контакты откроются после оплаты",
    "Подробнее на сайте",
    "Детали рейса",
  ];

  let score = 0;
  for (const marker of serviceMarkers) {
    if (t.toLowerCase().includes(String(marker).toLowerCase())) score += 1;
  }

  return score >= 2;
}

// Последний fallback для обычного текста: возвращает пользователю нижнее меню,
// чтобы не приходилось каждый раз вспоминать /start. Активные wizard-сценарии не трогаем.
bot.on("text", async (ctx) => {
  try {
    const raw = String(ctx.message?.text || "").trim();
    if (!raw || raw.startsWith("/start")) return;

    // Сообщение, вставленное пользователем через inline-режим этого же бота,
    // Telegram присылает как обычный text-message с via_bot. Это не команда
    // пользователя, поэтому fallback "я не понял" показывать нельзя.
    const viaBotId = ctx.message?.via_bot?.id ? Number(ctx.message.via_bot.id) : null;
    const selfBotId = ctx.botInfo?.id ? Number(ctx.botInfo.id) : null;
    if (viaBotId && selfBotId && viaBotId === selfBotId) return;

    // Дополнительная защита: если Telegram-клиент/обёртка не передал via_bot,
    // но текст явно похож на опубликованную карточку услуги — не открываем меню.
    if (looksLikeInlineServiceCardText(raw)) return;

    if (hasActiveTelegramFlow(ctx)) return;

    const role = ctx.session?.role || (await ensureProviderRole(ctx)) || (await ensureClientRole(ctx)) || null;

    if (!ctx.session?.linked && !role) {
      await safeReply(
        ctx,
        "Я не совсем понял команду. Для начала привяжите аккаунт по номеру телефона 👇"
      );
      await askRole(ctx);
      return;
    }

    await showMainMenu(ctx, role || "client", {
      text:
        "Я не совсем понял команду. Открыл главное меню ниже 👇\n\n" +
        "Если кнопки пропали — напишите «меню» или /menu.",
    });
  } catch (e) {
    console.error("[tg-bot] text fallback menu error:", e?.message || e);
  }
});

bot.on("inline_query", async (ctx) => {
  try {
    logUpdate(ctx, "inline_query");

    const qRaw = ctx.inlineQuery?.query || "";
    const q = String(qRaw).trim().toLowerCase();

    // ✅ "#tour refused_tour" или "#my refused_tour"
    const parts = q.split(/\s+/).filter(Boolean);
    const tag = parts[0] || "";
    const tokenCat = parts[1] || "";
    const isMy = tag === "#my";

    let category = "refused_tour";
    if (REFUSED_CATEGORIES.includes(tokenCat)) {
      category = tokenCat;
    } else {
      if (q.startsWith("#hotel")) category = "refused_hotel";
      else if (q.startsWith("#flight")) category = "refused_flight";
      else if (q.startsWith("#ticket")) category = "refused_ticket";
      else if (q.startsWith("#author") || q.startsWith("#custom")) category = "author_tour";
      else if (q.startsWith("#tour")) category = "refused_tour";
      else {
        if (q.includes("отель") || q.includes("hotel")) category = "refused_hotel";
        else if (q.includes("авиа") || q.includes("flight") || q.includes("avia")) category = "refused_flight";
        else if (q.includes("билет") || q.includes("ticket")) category = "refused_ticket";
        else if (q.includes("автор") || q.includes("author") || q.includes("custom") || q.includes("маршрут")) category = "author_tour";
        else category = "refused_tour";
      }
    }

    const userId = ctx.from.id;

    // роль для inline
    const roleForInline = await resolveRoleByUserId(userId, ctx);

    // Требуем привязку аккаунта
    if (!roleForInline) {
      await ctx.answerInlineQuery([], {
        cache_time: 0,
        is_personal: true,
        switch_pm_text: "🔐 Сначала привяжите аккаунт (номер телефона)",
        switch_pm_parameter: "start",
      });
      return;
    }

    // "Мои услуги" только провайдеру
    if (isMy && roleForInline !== "provider") {
      await ctx.answerInlineQuery([], {
        cache_time: 3,
        is_personal: true,
        switch_pm_text: "🧳 Мои услуги доступны поставщикам. Открыть бота",
        switch_pm_parameter: "start",
      });
      return;
    }

    // === PAGINATION (Telegram offset) ===
    const offset = Number(String(ctx.inlineQuery?.offset || "0").trim() || 0) || 0;
    const pageSize = 10;
    const maxBuild = 50;

    // === UNLOCK STAMP (чтобы results-кэш не залипал после оплаты) ===
    let clientRowInline = null;
    let unlockStamp = 0;

    // ВАЖНО: считаем только для client-search (не #my)
    if (!isMy && roleForInline === "client") {
      clientRowInline = await getClientRowByChatId(pool, userId);
      if (clientRowInline?.id) {
        // ensureUnlockTables уже есть у тебя в проекте
        try {
          await ensureUnlockTables(pool);
          const r = await pool.query(
            `SELECT COALESCE(MAX(EXTRACT(EPOCH FROM created_at))::bigint, 0) AS mx
               FROM client_service_contact_unlocks
              WHERE client_id = $1`,
            [clientRowInline.id]
          );
          unlockStamp = Number(r.rows?.[0]?.mx || 0) || 0;
        } catch (e) {
          console.error("[tg-bot] unlockStamp query error:", e?.message || e);
          unlockStamp = 0;
        }
      }
    }

    // === INLINE CACHE KEYS ===
    const baseKey =
      `inline:${isMy ? "my" : "search"}:` +
      `${roleForInline}:` +
      `${userId}:` +
      `${category || "all"}:` +
      `v7`;

    // отдельно кэшируем:
    // 1) сырой ответ API (короткий TTL)
    // 2) уже собранные inline-results (дороже)
    const apiKey = `${baseKey}:api`;

    // ✅ resKey теперь зависит от unlockStamp, иначе после оплаты липнет старый текст/markup
    const unlockSettings = await getContactUnlockSettings(pool);
    const unlockPrice = tiyinToSum(unlockSettings.effective_price || 0);
    const isFreeMode = unlockPrice <= 0;
    const inlineChatType = ctx.inlineQuery?.chat_type;
    const canShowInlineAdditionalContact = (roleForInline === "provider" || roleForInline === "admin") &&
      (inlineChatType === "sender" || (inlineChatType === "private" && isFreeMode));
    const resKey = `${baseKey}:res:v8:u${unlockStamp}:o${offset}:p${unlockPrice}:c${Number(canShowInlineAdditionalContact)}`;

    // ✅ Для client-search results-cache можно использовать только если stamp учтён (мы учли)
const cachedRes = cacheGet(resKey);
if (cachedRes && Array.isArray(cachedRes.page)) {
  await answerInlineResults(ctx, cachedRes.page, {
    cache_time: 0,
    is_personal: true,
    next_offset: cachedRes.nextOffset || "",
  });
  return;
}

    // 2) иначе — берём API-данные через inflight-dedup
const data = await getOrFetchCached(
  apiKey,
  12000,
  async (signal) => {
    if (isMy) {
      const resp = await axios.get(`/api/telegram/provider/${userId}/services`, {
        signal,
        timeout: 8500,
      });
      return resp.data;
    } else {
      const resp = await axios.get(`/api/telegram/client/${userId}/search`, {
        params: { category },
        signal,
        timeout: 8500,
      });
      return resp.data;
    }
  },
  9000
);

    if (!data || !data.success || !Array.isArray(data.items)) {
      console.log("[tg-bot] inline search resp malformed:", data);
      await ctx.answerInlineQuery([], {
        cache_time: 3,
        is_personal: true,
        switch_pm_text: "⚠️ Ошибка загрузки. Открыть бота",
        switch_pm_parameter: "start",
      });
      return;
    }

    // DEBUG
    const DEBUG_INLINE = String(process.env.DEBUG_INLINE || "").trim() === "1";
    if (DEBUG_INLINE) {
      console.log("\n[tg-bot][inline] qRaw =", qRaw);
      console.log("[tg-bot][inline] isMy =", isMy, "category =", category, "role =", roleForInline);
      console.log("[tg-bot][inline] items from API =", data.items.length);
      console.log("[tg-bot][inline] unlockStamp =", unlockStamp);
    }

    let itemsForInline = Array.isArray(data.items) ? data.items : [];

    // если категория указана токеном — фильтруем
    if (category && REFUSED_CATEGORIES.includes(category)) {
      itemsForInline = itemsForInline.filter(
        (svc) => String(svc.category || svc.type || "").trim() === category
      );
    }

    if (isMy) {
      // ✅ МОИ УСЛУГИ — только актуальные и не archived
      itemsForInline = itemsForInline.filter((svc) => {
        try {
          if (String(svc.status || "").toLowerCase() === "archived") return false;
          const det = parseDetailsAny(svc.details);
          return isServiceActual(det, svc);
        } catch (_) {
          return false;
        }
      });
    } else {
      // ✅ КАРТОЧКАМИ — ВСЕ услуги (без фильтра актуальности)
      itemsForInline = itemsForInline.filter((svc) => !!svc);
    }

    if (!itemsForInline.length) {
      if (isMy) {
        await ctx.answerInlineQuery([], {
          cache_time: 3,
          is_personal: true,
          switch_pm_text: "🧳 У вас пока нет услуг. Открыть бота",
          switch_pm_parameter: "my_empty",
        });
      } else {
        await ctx.answerInlineQuery([], {
          cache_time: 3,
          is_personal: true,
          switch_pm_text: "😕 Нет актуальных предложений. Открыть бота",
          switch_pm_parameter: "search_empty",
        });
      }
      return;
    }

    const itemsSorted = [...itemsForInline].sort((a, b) => {
      const da = getStartDateForSort(a);
      const db = getStartDateForSort(b);
      if (!da && !db) return 0;
      if (!da) return 1;
      if (!db) return -1;
      return da.getTime() - db.getTime();
    });

    // === UNLOCK GATING (client) ===
    let unlockedSet = new Set();

    if (!isMy && roleForInline === "client") {
      // ✅ используем clientRowInline (уже получили выше)
      const topIds = itemsSorted.slice(0, maxBuild).map((x) => x?.id).filter(Boolean);
      if (clientRowInline?.id && topIds.length) {
        unlockedSet = await getUnlockedServiceIdSet(pool, {
          clientId: clientRowInline.id,
          serviceIds: topIds,
        });
      }
    }

    function placeholderKindByCategory(category) {
      const c = String(category || "").toLowerCase();
      if (c === "refused_tour") return "tour";
      if (c === "refused_hotel") return "hotel";
      if (c === "refused_flight") return "flight";
      if (c === "refused_ticket" || c === "refused_event_ticket") return "ticket";
      return "default";
    }

    const TG_PLACEHOLDER = (kind = "default") =>
      `${TG_IMAGE_BASE}/api/telegram/placeholder/${encodeURIComponent(kind)}.png`;

    const results = [];

    for (const svc of itemsSorted.slice(0, maxBuild)) {
      const svcCategory = svc.category || category || "refused_tour";

      const isUnlocked =
        roleForInline === "client" ? unlockedSet.has(Number(svc.id)) : false;

      const canSeeContacts =
        roleForInline === "admin" || roleForInline === "provider"
          ? true
          : roleForInline === "client"
          ? isUnlocked
          : false;

      // ✅ КЛЮЧЕВОЕ: telegramServiceCard должен получить client_unlocked, иначе в тексте будет "🔒 скрыт"
      const cardRole = roleForInline === "client" ? "client" : roleForInline;
      
      const cardOptions =
        roleForInline === "provider" && !isMy
          ? { forceRefused: true }
          : {};
      
      const contactDeepLink = buildOperatorContactDeepLink(svc.id);
      const unlockDeepLink =
        BOT_USERNAME
          ? `https://t.me/${BOT_USERNAME}?start=${encodeURIComponent(`unlock_${svc.id}`)}`
          : `${SITE_URL}/?service=${svc.id}`;

      const mustHideContactsForInline = roleForInline === "client";
      const built = buildServiceMessage(
        svc,
        svcCategory,
        cardRole,
        // Клиентские inline/public карточки безопасны для канала.
        // Поставщики и админы в личном боте/поиске видят контакты всегда.
        {
          ...cardOptions,
          additionalContact: canShowInlineAdditionalContact && String(svcCategory).startsWith("refused_")
            ? await getPublishedAdditionalContact(svc.id)
            : "",
          priceAudience: "tourist",
          isInline: true,
          unlocked: roleForInline === "client" ? false : true,
          unlockPrice,
          forceHideProviderContacts: mustHideContactsForInline,
          forceShowProviderContacts: roleForInline === "provider" || roleForInline === "admin",
          publicSafe: mustHideContactsForInline,
          publicOpenBotUrl: contactDeepLink,
          hideBotAttribution: true,
        }
      );
      
      // ✅ НИКОГДА не используем голые переменные text/serviceUrl/photoUrl/kbExtra
      const builtText = String(built?.text || "");
      const photoUrl = built?.photoUrl || null;
      const serviceUrl = built?.serviceUrl || `${SITE_URL}/service/${svc.id}`;
      const kbExtra = built?.kbExtra || null;
      const isAuthorTour =
        String(svcCategory || svc?.category || "").toLowerCase() === "author_tour";
      
      let textFinal = builtText;
      if (roleForInline === "client" && !canSeeContacts) {
        textFinal = stripLockedLinks(builtText, { unlockPrice });
      }

      const description = buildInlineDescription(svc, svcCategory, cardRole);

      const manageUrl = `${SITE_URL}/dashboard?from=tg&service=${svc.id}`;

      // 🔒 INLINE-безопасность: в чатах нельзя делать unlock callback'ом
      // вместо этого отправляем человека в ЛС боту по deep-link, где уже можно unlock'нуть безопасно
      const deepLink = canSeeContacts || isFreeMode ? unlockDeepLink : contactDeepLink;
      
      let keyboardForClient;
      if (roleForInline === "provider" || roleForInline === "admin") {
        keyboardForClient = {
          inline_keyboard: [
            [
              { text: "📞 Показать контакты", callback_data: `contacts:${svc.id}` },
              { text: "Подробнее на сайте", url: serviceUrl },
            ],
            [{ text: "📩 Быстрый запрос", callback_data: `request:${svc.id}` }],
          ],
        };
      } else {
        keyboardForClient =
          canSeeContacts || isFreeMode
            ? {
                inline_keyboard: [
                  [
                    { text: "👤 Контакты в боте", url: deepLink },
                    { text: "Подробнее на сайте", url: serviceUrl },
                  ],
                  [
                    { text: "📩 Быстрый запрос", callback_data: `request:${svc.id}` },
                  ],
                ],
              }
            : {
                inline_keyboard: [
                  [
                    { text: "💬 Связаться с поставщиком", url: deepLink },
                    { text: "Подробнее на сайте", url: serviceUrl },
                  ],
                ],
              };
      }
      
      // ➜ добавляем дополнительные кнопки карточки.
      // Для author_tour brochure карточки telegramServiceCard.js возвращает replaceDefault,
      // чтобы не было дублей и порядок кнопок был ровно как в travel brochure.
      if (kbExtra?.inline_keyboard?.length) {
        if (isAuthorTour) {
          keyboardForClient.inline_keyboard = kbExtra.inline_keyboard;
        } else {
          keyboardForClient.inline_keyboard = kbExtra.replaceDefault
            ? kbExtra.inline_keyboard
            : [
                ...kbExtra.inline_keyboard,
                ...keyboardForClient.inline_keyboard,
              ];
        }
      }

      const keyboardForMy = {
        inline_keyboard: [[{ text: "🌐 Открыть в кабинете", url: manageUrl }]],
      };
      const replyMarkup = isMy ? keyboardForMy : keyboardForClient;
      const botUsername = ctx.botInfo?.username || BOT_USERNAME;
      if (svcCategory === "refused_tour" && botUsername) {
        const colleaguePriceUrl = `https://t.me/${botUsername}?start=colleague_price_${svc.id}`;
        const colleaguePriceLabel = "Цена для коллег";
        textFinal += `\n\n<a href="${escapeHtml(colleaguePriceUrl)}">${colleaguePriceLabel}</a>`;
        replyMarkup.inline_keyboard = [
          ...replyMarkup.inline_keyboard,
          [{ text: colleaguePriceLabel, url: colleaguePriceUrl }],
        ];
      }

      // ✅ thumb_url: только реальный публичный https (и НЕ placeholder)
      let thumbUrl = null;

      if (photoUrl && photoUrl.startsWith("tgfile:")) {
        const fileId = photoUrl.replace(/^tgfile:/, "").trim();
        try {
          thumbUrl = await getPublicThumbUrlFromTgFile(bot, fileId);
        } catch {
          thumbUrl = null;
        }
      } else if (photoUrl && (photoUrl.startsWith("http://") || photoUrl.startsWith("https://"))) {
        let u = photoUrl;

        // ✅ если ссылка пришла через SITE_URL (/api/...), переписываем на прямой TG_IMAGE_BASE
        if (u.startsWith(SITE_URL + "/api/")) {
          u = TG_IMAGE_BASE + u.slice(SITE_URL.length);
        }

        // если это наш сервисный эндпоинт - просим миниатюру
        if (u.includes("/api/telegram/service-image/")) {
          u = u.includes("?") ? `${u}&thumb=1` : `${u}?thumb=1`;
        }

        // Telegram thumb_url: лучше строго https
        if (u.startsWith("http://")) {
          thumbUrl = null;
        } else {
          thumbUrl = u;
        }
      }

      const phKind = placeholderKindByCategory(svcCategory);
      const finalThumbUrl =
        typeof thumbUrl === "string" && thumbUrl.startsWith("https://")
          ? thumbUrl
          : TG_PLACEHOLDER(phKind);

      // ✅ Точечный фикс: заголовок
      const det = parseDetailsAny(svc.details);
      const hotelForTitle = (det.hotel || det.hotelName || "").trim();

      const titleSource =
        hotelForTitle ||
        (typeof svc.title === "string" ? svc.title.trim() : "") ||
        "Услуга";

      const title = truncate(normalizeTitleSoft(titleSource), 60);

      console.log("[inline]", {
        svcId: svc.id,
        photoUrl,
        thumbUrl,
        finalThumbUrl,
        canSeeContacts,
        cardRole,
      });

      results.push({
        id: `${svcCategory}:${svc.id}:v6`,
        type: "article",
        title,
        description,
        input_message_content: {
          message_text: textFinal,
          parse_mode: "HTML",
          disable_web_page_preview: true,
        },
        thumb_url: finalThumbUrl,
        reply_markup: replyMarkup,
      });
    }

// ✅ Pagination: Telegram offset
const page = results.slice(offset, offset + pageSize);
const nextOffset = offset + pageSize < results.length ? String(offset + pageSize) : "";

// ✅ Кэшируем только страницу (не весь resultsAll) — экономия памяти
cacheSet(resKey, { page, nextOffset }, 30000);

    try {
      await answerInlineResults(ctx, page, {
        cache_time: 0,
        is_personal: true,
        next_offset: nextOffset,
      });
    } catch (e) {
      console.error("[tg-bot] answerInlineQuery FAILED:", e?.response?.data || e?.message || e);
      try {
        await ctx.answerInlineQuery([], {
          cache_time: 1,
          is_personal: true,
          switch_pm_text: "⚠️ Ошибка inline (открыть бота)",
          switch_pm_parameter: "start",
        });
      } catch {}
    }
  } catch (e) {
    console.error("[tg-bot] inline_query error:", e?.response?.data || e?.message || e);
    try {
      await ctx.answerInlineQuery([], {
        cache_time: 3,
        is_personal: true,
        switch_pm_text: "⚠️ Ошибка. Открыть бота",
        switch_pm_parameter: "start",
      });
    } catch (_) {}
  }
});

/* ===================== EDIT IMAGES (ADD/REMOVE/CLEAR) ===================== */

bot.action(/^svc_edit_img_(?:remove|del):(\d+)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();

    const idx = Number(ctx.match[1]);
    const draft =
      ctx.session?.editDraft ||
      ctx.session?.serviceDraft ||
      null;

    if (!draft || !Array.isArray(draft.images)) {
      await safeReply(ctx, "⚠️ Изображения не найдены.");
      return;
    }
    if (Number.isNaN(idx) || idx < 0 || idx >= draft.images.length) {
      await safeReply(ctx, "⚠️ Некорректный номер изображения.");
      return;
    }

    draft.images.splice(idx, 1);

    await safeReply(
      ctx,
      `✅ Удалено. Сейчас в услуге: ${draft.images.length} шт.\\n\\nОтправьте новое фото или нажмите «✅ ».`,
      buildEditImagesKeyboard(draft)
    );
  } catch (e) {
    console.error("svc_edit_img_remove error:", e);
    await safeReply(ctx, "⚠️ Не удалось удалить изображение.");
  }
});

bot.action("svc_edit_img_clear", async (ctx) => {
  try {
    await ctx.answerCbQuery();

    const draft =
      ctx.session?.editDraft ||
      ctx.session?.serviceDraft ||
      null;

    if (!draft) {
      await safeReply(ctx, "⚠️ Черновик услуги не найден.");
      return;
    }

    draft.images = [];

    await safeReply(
      ctx,
      "🧹 Все изображения очищены. Пришлите новое фото или нажмите «✅ Готово».",
      buildEditImagesKeyboard(draft)
    );
  } catch (e) {
    console.error("svc_edit_img_clear error:", e);
    await safeReply(ctx, "⚠️ Не удалось очистить изображения.");
  }
});

bot.action("svc_edit_img_done", async (ctx) => {
  try {
    await ctx.answerCbQuery();

    if (!ctx.session) ctx.session = {};

    const draft =
      ctx.session?.serviceDraft ||
      ctx.session?.editDraft ||
      null;

    if (!draft) {
      await safeReply(ctx, "⚠️ Черновик услуги не найден.");
      return;
    }

    const currentState = String(
      ctx.session?.editWiz?.step || ctx.session?.state || ""
    );

    if (!Array.isArray(ctx.session.wizardStack)) {
      ctx.session.wizardStack = [];
    }

    // Важно: чтобы с confirm кнопка «Назад» возвращала именно к фото
    if (currentState === "svc_edit_images") {
      ctx.session.wizardStack.push("svc_edit_images");
    }

    ctx.session.state = "svc_edit_confirm";
    ctx.session.editWiz = ctx.session.editWiz || {};
    ctx.session.editWiz.step = "svc_edit_confirm";

    await promptEditState(ctx, "svc_edit_confirm");
  } catch (e) {
    console.error("svc_edit_img_done error:", e);
    await safeReply(ctx, "⚠️ Не удалось завершить редактирование изображений.");
  }
});

// bot.launch() — запуск делаем из index.js

bot.action(/^svc_edit_bool:(yes|no)$/, async (ctx) => {
  try {
    await ctx.answerCbQuery();

    const value = ctx.match?.[1] === "yes" ? "да" : "нет";

    if (!ctx.session) ctx.session = {};
    ctx.message = ctx.message || {};
    ctx.message.text = value;

    const handled = await handleSvcEditWizardText(ctx);
    if (!handled) {
      await safeReply(ctx, "⚠️ Сейчас нет активного шага редактирования.");
    }
  } catch (e) {
    console.error("svc_edit_bool error:", e);
    await safeReply(ctx, "⚠️ Не удалось обработать ответ.");
  }
});

bot.action("svc_edit_save", async (ctx) => {
  try {
    await ctx.answerCbQuery();

    if (!ctx.session) ctx.session = {};

    const draft =
      ctx.session?.serviceDraft ||
      ctx.session?.editDraft ||
      null;

    if (!draft?.id) {
      await safeReply(ctx, "⚠️ Черновик редактирования не найден.");
      return;
    }

    await finishEditWizard(ctx);
  } catch (e) {
    console.error("svc_edit_save error:", e);
    await safeReply(ctx, "⚠️ Ошибка при сохранении изменений.");
  }
});

bot.action("svc_edit_continue", async (ctx) => {
  try {
    await ctx.answerCbQuery();

    if (!ctx.session) ctx.session = {};

    const draft =
      ctx.session?.serviceDraft ||
      ctx.session?.editDraft ||
      null;

    if (!draft) {
      await safeReply(ctx, "⚠️ Черновик услуги не найден.");
      return;
    }

    // Важно: начинаем новый проход редактирования с чистым стеком
    ctx.session.wizardStack = [];
    ctx.session.editWiz = ctx.session.editWiz || {};

    ctx.session.state = "svc_edit_title";
    ctx.session.editWiz.step = "svc_edit_title";

    await promptEditState(ctx, "svc_edit_title");
  } catch (e) {
    console.error("svc_edit_continue error:", e);
    await safeReply(ctx, "⚠️ Не удалось продолжить редактирование.");
  }
});


module.exports = { bot };
