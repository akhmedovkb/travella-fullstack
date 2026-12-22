// backend/routes/telegramRoutes.js
const axiosBase = require("axios");
const http = axiosBase.create({ timeout: 15000, responseType: "arraybuffer" });
const path = require("path");
const fs = require("fs");
const express = require("express");
const router = express.Router();
const pool = require("../db");
const telegramClientController = require("../controllers/telegramClientController");
const telegramProviderController = require("../controllers/telegramProviderController");
const { loginWithTelegram } = require("../controllers/telegramWebAuthController");
const { respondToSupplierServiceOrder, beginSupplierServiceOrderReply, consumeSupplierServiceOrderReply, consumeSupplierServiceOrderAttachment } = require("../utils/tourServiceOrderResponse");

let sharp = null;
try {
  // sharp опционален: если не установлен — backend не падает
  sharp = require("sharp");
} catch (e) {
  console.warn("[tg] sharp is not installed; thumb generation disabled");
  sharp = null;
}


const {
  tgSend,
  tgAnswerCallbackQuery,
  tgEditMessageReplyMarkup,
  linkProviderChat,
  linkClientChat,
  buildLeadKB,
} = require("../utils/telegram");

// ---------- ENV / секреты ----------
const SECRET_PATH = (
  process.env.TELEGRAM_WEBHOOK_SECRET ||
  process.env.TELEGRAM_BOT_WEBHOOK_SECRET ||
  "Travella2025"
).trim(); // для URL /webhook/<SECRET>
const HEADER_TOKEN = (
  process.env.TELEGRAM_WEBHOOK_TOKEN ||
  process.env.TELEGRAM_BOT_WEBHOOK_TOKEN ||
  ""
).trim(); // если задашь при setWebhook: secret_token=...

function maskSecret(value) {
  const v = String(value || "");
  if (!v) return "EMPTY";
  if (v.length <= 4) return "****";
  return `${v.slice(0, 2)}***${v.slice(-2)}`;
}

console.log(
  `[tg] routes mounted: /api/telegram/webhook/${maskSecret(SECRET_PATH)} ` +
    `(path secret ${SECRET_PATH ? "ON" : "OFF"}, header token ${HEADER_TOKEN ? "ON" : "OFF"})`
);

// RU/UZ/EN привет после привязки
const WELCOME_TEXT =
  "Вы подключили бот! Ожидайте сообщения по заявкам!\n" +
  "Botni uladingiz! Arizalar bo‘yicha xabarlarni kuting!\n" +
  "You have connected the bot! Please wait for request notifications!";

// Публичный URL сайта (для редиректов относительных путей картинок)
const SITE_PUBLIC_URL = (
  process.env.SITE_PUBLIC_URL ||
  process.env.SITE_URL ||
  ""
).replace(/\/+$/, "");

// API public url (fallback для редиректов, если SITE_PUBLIC_URL не задан)
const API_PUBLIC_URL = (
  process.env.API_PUBLIC_URL ||
  process.env.API_BASE_URL ||
  process.env.SITE_API_URL ||
  ""
).replace(/\/+$/, "");

// ---------- Общая проверка секрета (path || query || header) ----------
function verifySecret(req) {
  const hdr = String(
    req.get("X-Telegram-Bot-Api-Secret-Token") ||
      req.get("x-telegram-bot-api-secret-token") ||
      ""
  ).trim();
  if (HEADER_TOKEN && hdr === HEADER_TOKEN) return true;

  const pathSecret = String(req.params?.secret || "").trim();
  if (SECRET_PATH && pathSecret === SECRET_PATH) return true;

  const querySecret = String((req.query || {}).secret || "").trim();
  if (SECRET_PATH && querySecret === SECRET_PATH) return true;

  return false;
}

// ---------- Универсальный хэндлер webhook (объединяем всё) ----------
async function handleWebhook(req, res) {
  try {
    const hdr =
      req.get("X-Telegram-Bot-Api-Secret-Token") ||
      req.get("x-telegram-bot-api-secret-token") ||
      "";
    console.log("[tg] webhook hit", {
      path: req.originalUrl,
      hasBody: !!req.body,
      hasHeader: !!hdr,
      headerLen: hdr ? hdr.length : 0,
    });

    if (!verifySecret(req)) {
      console.warn("[tg] 403: bad secret", {
        pathSecret: maskSecret(req.params?.secret || ""),
        querySecret: maskSecret((req.query || {}).secret || ""),
        expectedPathSecret: maskSecret(SECRET_PATH),
        hasHeaderTokenConfigured: !!HEADER_TOKEN,
      });
      return res.sendStatus(403);
    }

    const update = req.body || {};

    // 1) callback_query для лидов
    if (update.callback_query) {
      const cq = update.callback_query;
      const data = String(cq.data || "");
      if(data.startsWith('svc_actual:')) {
        const { handleServiceActualCallback } = require('../telegram/handlers/serviceActualHandler');
        await handleServiceActualCallback({callbackQueryId:cq.id,data,fromChatId:cq.from?.id,tokenOverride:process.env.TELEGRAM_BOT_TOKEN,channel:'main'});
        return res.sendStatus(200);
      }
      const orderReply = data.match(/^tour_order_reply:(\d+)$/);
      if (orderReply) {
        const result = await beginSupplierServiceOrderReply({ actorTelegramId: cq.from?.id, bookingId: Number(orderReply[1]) });
        await tgAnswerCallbackQuery(cq.id, result.ok ? "Напишите ответ следующим сообщением" : "Этот заказ недоступен", { show_alert: !result.ok });
        if (result.ok && cq.message?.chat?.id) await tgSend(cq.message.chat.id, `💬 Напишите ответ или приложите документ/фото для DMC по услуге «${result.service_title || `#${result.booking_id}`}». Ответ нужно отправить в течение 30 минут.`);
        return res.json({ ok: true });
      }
      const orderResponse = data.match(/^tour_order:(\d+):(accepted|declined)$/);
      if (orderResponse) {
        const result = await respondToSupplierServiceOrder({
          actorTelegramId: cq.from?.id,
          bookingId: Number(orderResponse[1]),
          decision: orderResponse[2],
        });
        const message = result.ok
          ? result.service_order_status === "accepted" ? "Заказ принят" : "Заказ отклонён"
          : result.code === "forbidden" ? "Этот заказ назначен другому поставщику" : "Заказ не найден или уже недоступен";
        await tgAnswerCallbackQuery(cq.id, message, { show_alert: !result.ok });
        if (result.ok && cq.message?.chat?.id && cq.message?.message_id) {
          await tgEditMessageReplyMarkup({
            chat_id: cq.message.chat.id,
            message_id: cq.message.message_id,
            reply_markup: { inline_keyboard: [] },
          });
          await tgSend(cq.message.chat.id, result.service_order_status === "accepted" ? "✅ Вы приняли заказ. DMC получил уведомление." : "❌ Вы отклонили заказ. DMC получил уведомление.", {
            reply_markup: { inline_keyboard: [[{ text: "💬 Ответить DMC", callback_data: `tour_order_reply:${orderResponse[1]}` }]] },
          });
        }
        return res.json({ ok: true });
      }
      if (/^noop:\d+$/.test(data)) {
        await tgAnswerCallbackQuery(cq.id, "Готово ✅");
        return res.json({ ok: true });
      }

      let mAssign = data.match(/^lead:(\d+):assign:self$/);
      let mUn = data.match(/^lead:(\d+):unassign$/);
      if (mAssign || mUn) {
        const leadId = Number((mAssign || mUn)[1]);
        const who = cq.from?.id;
        let prov = null;
        try {
          const r = await pool.query(
            ` SELECT id, name FROM providers WHERE telegram_chat_id = $1 LIMIT 1`,
            [who]
          );
          prov = r.rows[0] || null;
        } catch {}
        if (!prov && mAssign) {
          await tgAnswerCallbackQuery(
            cq.id,
            "Привяжите бота к профилю провайдера (/start p_<id>)",
            { show_alert: true }
          );
          return res.json({ ok: true });
        }
        await pool.query(
          `UPDATE leads SET assignee_provider_id = $2 WHERE id = $1`,
          [leadId, mUn ? null : prov.id]
        );
        await tgAnswerCallbackQuery(
          cq.id,
          mUn ? "Ответственный снят" : `Назначено: ${prov.name}`
        );

        const row =
          (
            await pool.query(
              ` phone, status FROM leads WHERE id = $1`,
              [leadId]
            )
          ).rows[0] || {};
        const kb = buildLeadKB({
          state: row.status || "new",
          id: leadId,
          phone: row.phone || "",
          adminUrl: `${(process.env.SITE_PUBLIC_URL || "").replace(
            /\/+$/,
            ""
          )}/admin/leads`,
          assigneeName: mUn ? null : prov.name,
        });
        await tgEditMessageReplyMarkup({
          chat_id: cq.message.chat.id,
          message_id: cq.message.message_id,
          reply_markup: kb,
        });
        return res.json({ ok: true });
      }

      const m = data.match(/^lead:(\d+):(working|closed)$/);
      if (!m) {
        await tgAnswerCallbackQuery(cq.id, "Неизвестное действие");
        return res.json({ ok: true });
      }
      const leadId = Number(m[1]);
      const newStatus = m[2];

      await pool.query(`UPDATE leads SET status = $2 WHERE id = $1`, [
        leadId,
        newStatus,
      ]);
      await tgAnswerCallbackQuery(
        cq.id,
        newStatus === "working"
          ? `Лид #${leadId} взят в работу`
          : `Лид #${leadId} закрыт`
      );

      let phone = "",
        assigneeName = null;
      try {
        const r = await pool.query(
          ` l.phone, p.name AS assignee_name
             FROM leads l
        LEFT JOIN providers p ON p.id = l.assignee_provider_id
            WHERE l.id=$1 LIMIT 1`,
          [leadId]
        );
        phone = r.rows[0]?.phone || "";
        assigneeName = r.rows[0]?.assignee_name || null;
      } catch {}

      const kb = buildLeadKB({
        state: newStatus,
        id: leadId,
        phone,
        adminUrl: `${(process.env.SITE_PUBLIC_URL || "").replace(
          /\/+$/,
          ""
        )}/admin/leads`,
        assigneeName,
      });

      await tgEditMessageReplyMarkup({
        chat_id: cq.message.chat.id,
        message_id: cq.message.message_id,
        reply_markup: kb,
      });

      return res.json({ ok: true });
    }

    // 2) /start p_<id> / c_<id> для линковки
    const msg =
      update.message ||
      update.edited_message ||
      update.channel_post ||
      update.edited_channel_post ||
      null;

    if (msg && msg.chat) {
      const chatId = msg.chat.id;
      const username = msg.from?.username || msg.chat?.username || null;
      const text = String(msg.text || "").trim();

      const bestPhoto = Array.isArray(msg.photo) && msg.photo.length ? msg.photo[msg.photo.length - 1] : null;
      const media = msg.document ? {
        kind: "document", ...msg.document, caption: msg.caption,
      } : bestPhoto ? {
        kind: "photo", ...bestPhoto, file_name: `photo-${msg.message_id || Date.now()}.jpg`, mime_type: "image/jpeg", caption: msg.caption,
      } : null;
      if (media) {
        const supplierAttachment = await consumeSupplierServiceOrderAttachment({ actorTelegramId: msg.from?.id || chatId, attachment: media });
        if (supplierAttachment.ok) {
          await tgSend(chatId, "✅ Файл отправлен DMC и сохранён в истории заказа.");
          return res.json({ ok: true, supplier_attachment: true });
        }
        if (supplierAttachment.code === "invalid_attachment") {
          await tgSend(chatId, "⚠️ Не удалось принять файл. Максимальный размер — 20 МБ.");
          return res.json({ ok: true, supplier_attachment: false });
        }
      }

      const supplierReply = await consumeSupplierServiceOrderReply({ actorTelegramId: msg.from?.id || chatId, text });
      if (supplierReply.ok) {
        await tgSend(chatId, "✅ Ответ отправлен DMC и сохранён в истории заказа.");
        return res.json({ ok: true, supplier_reply: true });
      }

      const mStart = text.match(/^\/start(?:@\S+)?(?:\s+(.+))?$/i);
      const payload = (mStart && mStart[1] ? mStart[1] : "").trim();

      if (mStart) {
        const norm = payload.replace(/\s+/g, "").toLowerCase();
      
        // ✅ ВАЖНО: refused_<id> — НЕ трогаем, пусть уходит в bot.js
        if (/^refused_\d+$/.test(norm)) {
          return res.json({ ok: true, passthrough: true });
        }
      
        let providerId = null;
        let clientId = null;
        const mp = norm.match(/^p[-_]?(\d+)$/);
        const mc = norm.match(/^c[-_]?(\d+)$/);
      
        if (mp) {
          await linkProviderChat(Number(mp[1]), chatId, username);
          await tgSend(chatId, WELCOME_TEXT);
          return res.json({ ok: true, linked: "provider", id: mp[1] });
        }
      
        if (mc) {
          await linkClientChat(Number(mc[1]), chatId, username);
          await tgSend(chatId, WELCOME_TEXT);
          return res.json({ ok: true, linked: "client", id: mc[1] });
        }
      
        await tgSend(chatId, WELCOME_TEXT);
        return res.json({ ok: true, linked: null });
      }
    }

    return res.json({ ok: true });
  } catch (e) {
    console.error("[tg] webhook error:", e?.message || e);
    return res.json({ ok: true });
  }
}

// ---------- Маршруты вебхука ----------
router.post("/webhook/:secret", handleWebhook);
router.post("/webhook", handleWebhook);

// debug ping
router.get("/webhook/:secret/_debug/ping", (req, res) => {
  if (!verifySecret(req)) return res.sendStatus(403);
  console.log("[tg] ping", new Date().toISOString(), { path: req.originalUrl });
  res.json({ ok: true, ts: new Date().toISOString() });
});

// =====================================================================
// ✅ PLACEHOLDERS: реальные PNG + fallback (Telegram-friendly 200 image/png)
// =====================================================================
function _placeholderKindByCategory(category) {
  const c = String(category || "").toLowerCase();
  if (c === "author_tour") return "tour";
  if (c === "refused_tour") return "tour";
  if (c === "refused_hotel") return "hotel";
  if (c === "refused_flight") return "flight";
  if (c === "refused_ticket" || c === "refused_event_ticket") return "ticket";
  return "default";
}

function sendPlaceholderPng(res, kind = "default") {
  const safeKind = String(kind || "default")
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "");

  // backend/routes/telegramRoutes.js -> backend/public/tg-placeholders
  const dir = path.join(__dirname, "..", "public", "tg-placeholders");
  const filePath = path.join(dir, `${safeKind}.png`);
  const fallbackPath = path.join(dir, "default.png");

  const chosen = fs.existsSync(filePath)
    ? filePath
    : fs.existsSync(fallbackPath)
      ? fallbackPath
      : null;

    if (chosen) {
      res.status(200);
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "public, max-age=86400");
    
      // ⚠️ важно: Telegram иногда не рисует thumb, если получает 304
      return res.sendFile(chosen, {
        etag: false,
        lastModified: false,
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "public, max-age=86400",
        },
      });
    }

  // Fallback: 1x1 PNG (никогда не 404/HTML для Telegram)
  const png1x1 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO9oG9cAAAAASUVORK5CYII=";
  const buf = Buffer.from(png1x1, "base64");
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Content-Length", buf.length);
  res.setHeader("Cache-Control", "public, max-age=86400");
  return res.send(buf);
}

// GET /api/telegram/placeholder.png
router.get("/placeholder.png", (req, res) => {
  return sendPlaceholderPng(res, "default");
});

// GET /api/telegram/placeholder/:kind.png  (tour|hotel|flight|ticket|default)
router.get("/placeholder/:kind.png", (req, res) => {
  return sendPlaceholderPng(res, req.params.kind);
});

/**
 * 🔥 ВРЕМЕННЫЙ РОУТ ДЛЯ КАРТИНОК ИЗ services.images (base64)
 *
 * GET /api/telegram/service-image/:id
 * Находит услугу в таблице services по id, берёт первую запись из images,
 * если это data:image/...;base64,... — декодирует и отдаёт бинарную картинку.
 *
 * ✅ ВАЖНО: Telegram inline "photo" не терпит 404/HTML. Поэтому:
 * - если картинок нет/битые — отдаём placeholder 200 image/png
 */
router.get("/service-image/:id", async (req, res) => {
  let kind = "default";
  try {
    const serviceId = Number(req.params.id);

    // ✅ Telegram-friendly: всегда 200 png
    if (!Number.isFinite(serviceId) || serviceId <= 0) {
      return sendPlaceholderPng(res, kind)
    }

    const result = await pool.query(
      "SELECT images, category FROM services WHERE id = $1 LIMIT 1",
      [serviceId]
    );

    // ✅ Telegram-friendly: не 404
    if (!result.rows.length) {
      return sendPlaceholderPng(res, kind);
    }

    const row = result.rows[0] || {};
    kind = _placeholderKindByCategory(row.category);
    let images = row.images;

    // Если картинок нет — отдаём placeholder
    if (!images) {
      return sendPlaceholderPng(res, kind);
    }

    if (typeof images === "string") {
      try {
        const parsed = JSON.parse(images);
        images = parsed;
      } catch {
        images = [images];
      }
    }

    if (!Array.isArray(images) || !images.length) {
      return sendPlaceholderPng(res, kind);
    }

    let v = images[0];

    if (v && typeof v === "object") {
      v = v.url || v.src || v.path || v.location || v.href || null;
    }

    if (!v || typeof v !== "string") {
      return sendPlaceholderPng(res, kind);
    }

    v = v.trim();
    if (!v) {
      return sendPlaceholderPng(res, kind);
    }
    
    // ✅ Если это внешний https URL — НЕ качаем на backend (иначе таймауты).
    // Просто редиректим: Telegram сам заберёт картинку напрямую.
    if (v.startsWith("https://")) {
      // Telegram обычно нормально следует редиректам
      res.setHeader("Cache-Control", "public, max-age=86400");
      return res.redirect(302, v);
    }
    
    if (v.startsWith("http://")) {
      // Telegram часто не принимает http — безопаснее placeholder
      return sendPlaceholderPng(res, kind);
    }

    // Если относительный путь — редиректим на сайт или на API (что задано)
    if (v.startsWith("/")) {
      if (SITE_PUBLIC_URL) return res.redirect(SITE_PUBLIC_URL + v);
      if (API_PUBLIC_URL) return res.redirect(API_PUBLIC_URL + v);
      // если нет базового URL — вместо 400 лучше placeholder (Telegram-friendly)
      return sendPlaceholderPng(res, kind);
    }

    // Основной случай: data:image/...;base64,XXXX
    if (!v.startsWith("data:image")) {
      // вместо 400 — placeholder (Telegram-friendly)
      return sendPlaceholderPng(res, kind);
    }

    const m = v.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!m) {
      return sendPlaceholderPng(res, kind);
    }

    const mimeType = m[1] || "image/jpeg";
    const b64 = m[2];
    let buf;
    try {
      buf = Buffer.from(b64, "base64");
    } catch {
      return sendPlaceholderPng(res, kind);
    }

    if (!buf || !buf.length) {
      return sendPlaceholderPng(res, kind);
    }
    const wantThumb = String(req.query.thumb || "0") === "1";
    
    // если это inline thumb — делаем маленький jpeg
    // если это inline thumb — делаем маленький jpeg
    if (wantThumb) {
      if (!sharp) {
        // Telegram-friendly: лучше 200 png placeholder, чем падение сервера
        return sendPlaceholderPng(res, kind);
      }
    
      try {
        const out = await sharp(buf)
          .resize({ width: 320, withoutEnlargement: true })
          .jpeg({ quality: 72 })
          .toBuffer();
    
        res.setHeader("Content-Type", "image/jpeg");
        res.setHeader("Content-Length", out.length);
        res.setHeader("Cache-Control", "public, max-age=86400");
        return res.send(out);
      } catch (e) {
        console.error("[tg] thumb sharp error:", e?.message || e);
        return sendPlaceholderPng(res, "default");
      }
    }


    res.setHeader("Content-Type", mimeType);
    res.setHeader("Content-Length", buf.length);
    res.setHeader("Cache-Control", "public, max-age=86400"); // кэшируем на день
    return res.send(buf);
  } catch (e) {
    console.error("[tg] /service-image error:", e?.message || e);
    // Telegram-friendly
    return sendPlaceholderPng(res, kind || "default");
  }
});

// ----- JSON API для НОВОГО клиентского бота -----

// привязка аккаунта по телефону
router.post("/link", telegramClientController.linkAccount);

// быстрый профиль по chatId
router.get(
  "/profile/:role/:chatId",
  telegramClientController.getProfileByChat
);

// ✅ Открыть конкретную услугу по ID (для deep-link refused_<id> из кнопки "Открыть в боте")
// GET /api/telegram/service/284
router.get("/service/:serviceId", async (req, res) => {
  try {
    const serviceId = Number(req.params.serviceId);
    if (!Number.isFinite(serviceId) || serviceId <= 0) {
      return res.status(400).json({ success: false, error: "bad_id" });
    }

    const roleQ = String(req.query.role || "client").toLowerCase();
    const chatIdQ = Number(req.query.chatId);

    const r = await pool.query(
      `
      SELECT
        s.*,
        COALESCE(p.name,'') AS provider_name,
        COALESCE(p.social, '') AS provider_telegram,
        COALESCE(p.telegram_web_chat_id, p.telegram_chat_id) AS provider_chat_id
      FROM services s
      LEFT JOIN providers p ON p.id = s.provider_id
      WHERE s.id = $1
      LIMIT 1
      `,
      [serviceId]
    );

    if (!r.rows.length) {
      return res.status(404).json({ success: false, error: "not_found" });
    }

    let unlocked = false;

    // provider/admin видят всегда
    if (roleQ === "provider" || roleQ === "admin") {
      unlocked = true;
    } else if (roleQ === "client" && Number.isFinite(chatIdQ) && chatIdQ > 0) {
      // находим клиента по telegram_chat_id
      const cli = await pool.query(
        `SELECT id FROM clients WHERE telegram_chat_id = $1 LIMIT 1`,
        [chatIdQ]
      );

      if (cli.rowCount) {
        const clientId = cli.rows[0].id;

        const ex = await pool.query(
          `SELECT 1
             FROM client_service_contact_unlocks
            WHERE client_id = $1 AND service_id = $2
            LIMIT 1`,
          [clientId, serviceId]
        );

        unlocked = ex.rowCount > 0;
      }
    }

      const serviceRow = { ...r.rows[0] };
      if (serviceRow.details && typeof serviceRow.details === "object") {
        const { additionalContact, ...details } = serviceRow.details;
        serviceRow.details = details;
      }
      
      if (!unlocked) {
        serviceRow.provider_phone = null;
        serviceRow.provider_telegram = null;
        serviceRow.social = null;
        serviceRow.telegram = null;
        serviceRow.contact_phone = null;
        serviceRow.whatsapp = null;
      }
      
      return res.json({
        success: true,
        service: serviceRow,
        unlocked,
      });
  } catch (e) {
    console.error("[tg] /service/:id error:", e?.message || e);
    return res.status(500).json({ success: false, error: "server_error" });
  }
});

// поиск отказных услуг по категории
// GET /api/telegram/client/:chatId/search?category=refused_tour
router.get(
  "/client/:chatId/search",
  telegramClientController.searchClientServices
);

// поиск отказных услуг по категории ДЛЯ ПРОВАЙДЕРА
// GET /api/telegram/provider/:chatId/search?category=refused_tour
router.get(
  "/provider/:chatId/search",
  telegramProviderController.searchPublicServices
);

// 🔍 ПОИСК отказных услуг для бота (старый метод)
router.get(
  "/client/:chatId/search-category",
  telegramClientController.searchCategory
);

/**
 * setWebhook утилита (старый бот)
 */
router.get("/setWebhook", async (req, res) => {
  try {
    const token = process.env.TELEGRAM_BOT_TOKEN || "";
    if (!token)
      return res.status(500).json({ ok: false, error: "token_missing" });

    const base = (
      process.env.API_BASE_URL || process.env.SITE_API_URL || ""
    ).replace(/\/+$/, "");
    if (!base)
      return res
        .status(500)
        .json({ ok: false, error: "api_base_missing" });

    const mode = String(req.query.mode || "path").toLowerCase();
    const secret = String(req.query.secret || SECRET_PATH).trim();
    const useHeader = String(req.query.useHeader || "0") === "1";

    // По умолчанию регистрируем тот же формат, который уже приходит в логах Telegram:
    // /api/telegram/webhook/<secret>
    // Query-формат оставлен только для обратной совместимости: ?mode=query
    const url =
      mode === "query"
        ? `${base}/api/telegram/webhook?secret=${encodeURIComponent(secret)}`
        : `${base}/api/telegram/webhook/${encodeURIComponent(secret)}`;

    const axios = (await import("axios")).default;
    const payload = {
      url,
      drop_pending_updates: String(req.query.drop || "0") === "1",
    };
    if (useHeader && HEADER_TOKEN) payload.secret_token = HEADER_TOKEN;

    const resp = await axios.post(
      `https://api.telegram.org/bot${token}/setWebhook`,
      payload
    );
    res.json({
      ...resp.data,
      webhook_url_masked: url.replace(secret, maskSecret(secret)),
      mode,
      header_token_enabled: !!(useHeader && HEADER_TOKEN),
    });
  } catch (e) {
    console.error("setWebhook error:", e?.response?.data || e?.message || e);
    res.status(500).json({ ok: false, error: "set_webhook_failed" });
  }
});

router.get("/webhookInfo", async (_req, res) => {
  try {
    const token = process.env.TELEGRAM_BOT_TOKEN || "";
    if (!token) return res.status(500).json({ ok: false, error: "token_missing" });
    const axios = (await import("axios")).default;
    const resp = await axios.get(`https://api.telegram.org/bot${token}/getWebhookInfo`);
    res.json(resp.data);
  } catch (e) {
    console.error("webhookInfo error:", e?.response?.data || e?.message || e);
    res.status(500).json({ ok: false, error: "webhook_info_failed" });
  }
});

router.get("/deleteWebhook", async (req, res) => {
  try {
    const token = process.env.TELEGRAM_BOT_TOKEN || "";
    if (!token) return res.status(500).json({ ok: false, error: "token_missing" });
    const axios = (await import("axios")).default;
    const resp = await axios.post(`https://api.telegram.org/bot${token}/deleteWebhook`, {
      drop_pending_updates: String(req.query.drop || "0") === "1",
    });
    res.json(resp.data);
  } catch (e) {
    console.error("deleteWebhook error:", e?.response?.data || e?.message || e);
    res.status(500).json({ ok: false, error: "delete_webhook_failed" });
  }
});

// ПАНЕЛЬ ПОСТАВЩИКА
router.get(
  "/provider/:chatId/bookings",
  telegramProviderController.getProviderBookings
);

router.post(
  "/provider/:chatId/bookings/:bookingId/confirm",
  telegramProviderController.confirmBooking
);

router.post(
  "/provider/:chatId/bookings/:bookingId/reject",
  telegramProviderController.rejectBooking
);

// marketplace-услуги поставщика
router.get(
  "/provider/:chatId/services",
  telegramProviderController.getProviderServices
);

//услуги поставщика (ВСЕ услуги) — для кнопки "🖼 Карточками" в telegram боте
router.get("/provider/:chatId/services/all", telegramProviderController.getProviderServicesAll);


// черновики услуг поставщика
router.get(
  "/provider/:chatId/services/drafts",
  telegramProviderController.getProviderDraftServices
);


// услуги поставщика на модерации
router.get(
  "/provider/:chatId/services/pending",
  telegramProviderController.getProviderPendingServices
);

// архив просроченных/архивных отказов поставщика
router.get(
  "/provider/:chatId/services/archive",
  telegramProviderController.getProviderArchiveServices
);

// корзина удалённых услуг поставщика
router.get(
  "/provider/:chatId/services/deleted",
  telegramProviderController.getProviderDeletedServices
);

router.post(
  "/provider/:chatId/services/:serviceId/restore",
  telegramProviderController.restoreServiceFromBot
);

router.delete(
  "/provider/:chatId/services/:serviceId/purge",
  telegramProviderController.purgeServiceFromBot
);

// одна услуга поставщика (для редактирования в боте)
router.get(
  "/provider/:chatId/services/:serviceId",
  telegramProviderController.getProviderServiceByIdFromBot
);

// редактирование услуги из бота (частичное)
router.patch(
  "/provider/:chatId/services/:serviceId",
  telegramProviderController.updateServiceFromBot
);

// создание услуги из Telegram-бота (шаговый мастер)
router.post(
  "/provider/:chatId/services",
  telegramProviderController.createServiceFromBot
);

// действия по услугам поставщика из бота
router.post(
  "/provider/:chatId/services/:serviceId/unpublish",
  telegramProviderController.unpublishServiceFromBot
);

router.post(
  "/provider/:chatId/services/:serviceId/extend7",
  telegramProviderController.extendService7FromBot
);

router.post(
  "/provider/:chatId/services/:serviceId/archive",
  telegramProviderController.archiveServiceFromBot
);


router.post(
  "/provider/:chatId/services/:serviceId/restore-archive",
  telegramProviderController.restoreArchivedServiceFromBot
);


// удаление услуги через МОИ КАРТОЧКИ в боте
router.post(
  "/provider/:chatId/services/:serviceId/delete",
  telegramProviderController.deleteServiceFromBot
);

// готово после proof 
router.post(
  "/provider/:chatId/services/:serviceId/submit",
  telegramProviderController.submitServiceFromBot
);

// WEB LOGIN через Telegram Widget
router.post("/telegram-web-login", loginWithTelegram);

module.exports = router;
