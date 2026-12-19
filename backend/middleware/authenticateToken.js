// backend/middleware/authenticateToken.js
const jwt = require("jsonwebtoken");
const pool = require("../db");

const JWT_SECRET = process.env.JWT_SECRET || "changeme_in_env";

// мини-кэш на процесс (опционально)
// key: provider:<id> -> {is_admin,is_moderator,permissions,email,name,ts}
const cache = new Map();

function pickEmail(obj) {
  if (!obj) return null;
  return obj.email || obj.mail || obj.login || null;
}

function pickName(obj) {
  if (!obj) return null;
  return obj.name || obj.full_name || obj.fullname || obj.company_name || null;
}

async function readProviderFlags(id) {
  const now = Date.now();

  const { rows } = await pool.query(
    "SELECT to_jsonb(p) AS p FROM providers p WHERE id = $1 LIMIT 1",
    [id]
  );

  const p = rows[0]?.p || null;

  const val = p
    ? {
        disabled: p.account_status === "disabled",
        is_admin: !!(p.is_admin || p.admin === true),
        is_moderator: !!(p.is_moderator || p.moderator === true),
        permissions: Array.isArray(p.permissions) ? p.permissions : [],
        email: pickEmail(p),
        name: pickName(p),
        ts: now,
      }
    : null;

  return val;
}

async function readClientIdentity(id) {
  // используем отдельный ключ, чтобы не конфликтовать с provider:<id>
  const key = `client:${id}`;
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.ts < 60_000) return hit;

  // Подстрой под свои реальные поля в clients (часто: email/full_name/name/phone)
  const { rows } = await pool.query(
    `
    SELECT
      id,
      email,
      name
    FROM clients
    WHERE id = $1
    LIMIT 1
    `,
    [id]
  );

  const c = rows[0] || null;
  console.log("[readClientIdentity] id =", id, "row =", c);
  const val = c
    ? {
        email: pickEmail(c),
        name: pickName(c),
        ts: now,
      }
    : null;

  cache.set(key, val ? val : { ts: now });
  return val;
}

module.exports = async function authenticateToken(req, res, next) {
  try {
    const hdr = req.headers["authorization"];
    if (!hdr) return res.status(401).json({ message: "Missing Authorization" });

    const m = /^Bearer\s+(.+)$/i.exec(hdr);
    const token = m ? m[1] : hdr;

    let payload;
    try {
      payload = jwt.verify(token, JWT_SECRET);
    } catch {
      return res.status(401).json({ message: "Invalid token" });
    }

    // унифицируем id
    const rawId =
      payload.id ??
      payload.userId ??
      payload.uid ??
      payload.clientId ??
      payload.providerId ??
      payload.sub ??
      null;

    const idNum = Number(rawId);
    const id = Number.isFinite(idNum) ? idNum : rawId;

    // роль из токена (если есть)
    let role = payload.role ?? payload.type ?? null;

    // roles[] из токена
    let roles = []
      .concat(payload.roles || [])
      .flatMap((r) => String(r).split(","))
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    // пробуем понять провайдера по БД (и флаги + email/name)
    let pFlags = null;
    if (id != null && String(role).toLowerCase() !== "client") {
      try {
        pFlags = await readProviderFlags(id);
      } catch (dbErr) {
        console.error("auth role/flags infer error:", dbErr);
        return res.status(503).json({ message: "Account check unavailable" });
      }
    }

    // Для найденного провайдера роль и привилегии берём из БД, а не из старого JWT.
    if (pFlags?.disabled) return res.status(403).json({ message: "Account disabled" });
    if (pFlags) {
      role = "provider";
      roles = roles.filter((item) => !["admin", "moderator", "super", "root"].includes(item));
    }

    // если провайдера не нашли — мягко проверим клиента
    let cIdentity = null;
    if (id != null) {
      try {
        const c = await pool.query("SELECT 1 FROM clients WHERE id=$1 LIMIT 1", [id]);
        if (c.rowCount > 0) {
          if (!role) role = "client";
          try {
            cIdentity = await readClientIdentity(id);
          } catch (e) {
            console.error("auth client identity error:", e);
          }
        }
      } catch {
        // ignore
      }
    }

    const roleLc = String(role || "").toLowerCase();

    // админ/модератор из токена (поддерживаем разные форматы)
    const tokenSaysAdmin =
      payload.is_admin === true ||
      payload.isAdmin === true ||
      roleLc === "admin" ||
      roles.includes("admin");

    const tokenSaysModerator =
      payload.is_moderator === true ||
      payload.isModerator === true ||
      payload.moderator === true ||
      roleLc === "moderator" ||
      roles.includes("moderator");

    // Для существующего провайдера БД является источником истины. Иначе старый JWT
    // продолжал бы давать административный доступ после отзыва роли.
    const is_admin = pFlags ? !!pFlags.is_admin : tokenSaysAdmin;
    const is_moderator = pFlags ? !!pFlags.is_moderator : tokenSaysModerator;

    // ======= ВАЖНО ДЛЯ АУДИТА: email/name =======
    // Приоритет:
    // 1) то что уже есть в токене (payload.email/mail/full_name)
    // 2) из providers (pFlags.email/name)
    // 3) из clients (cIdentity.email/name)
  const email =
    roleLc === "client"
      ? (cIdentity && cIdentity.email) || null
      : ((pFlags && pFlags.email) || pickEmail(payload) || null);
  
  const name =
    roleLc === "client"
      ? (cIdentity && cIdentity.name) || null
      : ((pFlags && pFlags.name) || pickName(payload) || null);

  req.user = {
    id,
    role,
    roles,
    is_admin,
    is_moderator,
    permissions: (pFlags && pFlags.permissions) || payload.permissions || [],
  
    iat: payload.iat,
    exp: payload.exp,
  
    email,
    name,
  
    mail: email || null,
    full_name: name || null,
  };

    return next();
  } catch (e) {
    console.error("auth middleware error:", e);
    return res.status(401).json({ message: "Unauthorized" });
  }
};
