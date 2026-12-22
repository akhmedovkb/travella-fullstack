const crypto = require("node:crypto");
const express = require("express");

const targets = {
  railway: ["projectId", "environmentId", "serviceId"],
  vercel: ["projectId", "teamId"],
};
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
class PanelError extends Error {}

function seal(key, provider, token) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(provider));
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

function unseal(key, provider, sealed) {
  const buf = Buffer.from(sealed, "base64");
  const cipher = crypto.createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
  cipher.setAAD(Buffer.from(provider));
  cipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([cipher.update(buf.subarray(28)), cipher.final()]).toString();
}

function parseTarget(provider, body) {
  const target = {};
  for (const field of targets[provider]) {
    const value = String(body[field] || "").trim();
    if (field === "teamId" && !value) continue;
    const valid = provider === "railway" ? uuid :
      field === "teamId" ? /^team_[a-zA-Z0-9_-]{1,100}$/ : /^prj_[a-zA-Z0-9_-]{1,100}$/;
    if (!valid.test(value)) throw new PanelError("Проверьте поле " + field);
    target[field] = value;
  }
  return target;
}

async function probe(provider, target, token, request = fetch) {
  const rail = provider === "railway";
  const opts = { redirect: "error", signal: AbortSignal.timeout(10000) };
  let url;
  if (rail) {
    url = "https://backboard.railway.com/graphql/v2";
    opts.method = "POST";
    opts.headers = { "Project-Access-Token": token, "Content-Type": "application/json" };
    opts.body = JSON.stringify({
      query: `query Latest($input: DeploymentListInput!) {
        deployments(first: 1, input: $input) { edges { node { id status createdAt } } }
      }`,
      variables: { input: target },
    });
  } else {
    url = "https://api.vercel.com/v6/deployments?" +
      new URLSearchParams({ ...target, target: "production", limit: "1" });
    opts.headers = { Authorization: "Bearer " + token };
  }
  const res = await request(url, opts);
  if (res.status === 429) throw new PanelError("Лимит запросов. Повторите проверку позже.");
  if ([401,403,404].includes(res.status)) throw new PanelError("Проверьте токен и доступ к проекту.");
  if (!res.ok) throw new PanelError("Сервис временно недоступен.");
  const json = await res.json();
  if (json.errors?.length) throw new PanelError("Railway отклонил запрос. Проверьте права и идентификаторы.");
  const d = rail ? json.data?.deployments?.edges?.[0]?.node : json.deployments?.[0];
  if (!d) throw new PanelError("Развёртывания не найдены. Проверьте проект и окружение.");
  const status = rail ? d.status : d.readyState || d.state;
  const id = rail ? d.id : d.uid;
  if (!id || !status || (!rail && d.projectId && d.projectId !== target.projectId))
    throw new PanelError("Не удалось проверить ответ сервиса.");
  return { status, id, created: new Date(d.createdAt ?? d.created).toISOString(), checked: new Date().toISOString() };
}

function createRouter(pool, auth, env = process.env, request = fetch) {
  const router = express.Router();
  let schema;
  router.use((req,res,next) => {
    res.set("Cache-Control","private, no-store");
    if (!/^Bearer \S+$/i.test(req.get("authorization") || "")) return res.sendStatus(401);
    next();
  }, auth);
  router.use(async (req,res,next) => {
    const user = req.user;
    const deny = () => res.status(403).json({message:"Только для владельца инфраструктуры."});
    if (!env.JWT_SECRET || !env.CLOUD_OWNER_ID || !user?.is_admin ||
        !["provider","admin"].includes(String(user.role).toLowerCase()) ||
        String(user.id) !== env.CLOUD_OWNER_ID) return deny();
    try {
      const owner = await pool.query(`SELECT 1 FROM providers p WHERE id=$1
        AND (to_jsonb(p)->>'account_status') IS DISTINCT FROM 'disabled'
        AND (to_jsonb(p)->>'is_admin'='true' OR to_jsonb(p)->>'admin'='true')`, [user.id]);
      if (!owner.rows.length) return deny();
      schema ||= pool.query(`CREATE TABLE IF NOT EXISTS admin_cloud_connections (
        provider text PRIMARY KEY, target jsonb NOT NULL, sealed text NOT NULL,
        snapshot jsonb NOT NULL, revision uuid NOT NULL, updated_by bigint NOT NULL
      )`).catch(e => { schema = null; throw e; });
      await schema;
      next();
    } catch { res.status(503).json({message:"Хранилище подключений недоступно."}); }
  });
  const key = Buffer.from(env.CLOUD_CONNECTION_KEY || "", "base64");
  const fields = "provider,target,snapshot,revision";
  router.get("/", async (req,res) => {
    try {
      const {rows} = await pool.query("SELECT " + fields + " FROM admin_cloud_connections");
      res.json({alerts:!!require('../services/cloudMonitor').destination(env),ready:key.length === 32, connections:rows});
    } catch { res.status(503).json({message:"Не удалось загрузить подключения."}); }
  });
  router.post("/test-alerts",async(req,res)=>{
    if(!req.is("application/json")) return res.sendStatus(415);
    try {res.json({results:await require('../services/cloudMonitor').testAlerts(pool,env)});}
    catch {res.status(503).json({message:"Проверьте настройки Telegram и доступ к базе."});}
  });
  router.post("/:provider/:action", async (req,res) => {
    const {provider,action} = req.params;
    if (!Object.hasOwn(targets,provider) || !["save","check","disconnect"].includes(action))
      return res.sendStatus(404);
    if (!req.is("application/json")) return res.sendStatus(415);
    const body = req.body || {};
    const conflict = () => res.status(409).json({message:"Подключение изменилось. Обновите страницу."});
    try {
      const {rows:[old]} = await pool.query("SELECT * FROM admin_cloud_connections WHERE provider=$1",[provider]);
      if ((old?.revision || null) !== (body.revision || null) || (!old && action !== "save")) return conflict();
      if (action === "disconnect") {
        const result = await pool.query("DELETE FROM admin_cloud_connections WHERE provider=$1 AND revision=$2",[provider,old.revision]);
        return result.rowCount ? res.json({removed:true}) : conflict();
      }
      if (key.length !== 32) throw new PanelError("Настройте CLOUD_CONNECTION_KEY на сервере.");
      const target = action === "save" ? parseTarget(provider,body) : old.target;
      const token = action === "save" ? body.token : unseal(key,provider,old.sealed);
      if (typeof token !== "string" || !/^[!-~]{8,2048}$/.test(token))
        throw new PanelError("Введите токен без пробелов.");
      const snapshot = await probe(provider,target,token,request);
      if (old?.snapshot?.monitor && action === 'check') snapshot.monitor = old.snapshot.monitor;
      const args = [provider,target,seal(key,provider,token),snapshot,crypto.randomUUID(),req.user.id];
      const sql = old ? `UPDATE admin_cloud_connections SET target=$2,sealed=$3,snapshot=$4,
        revision=$5,updated_by=$6 WHERE provider=$1 AND revision=$7 AND snapshot=$8::jsonb` :
        `INSERT INTO admin_cloud_connections (provider,target,sealed,snapshot,revision,updated_by)
        VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`;
      if (old) args.push(old.revision,old.snapshot);
      const result = await pool.query(sql+" RETURNING "+fields,args);
      return result.rows.length ? res.json(result.rows[0]) : conflict();
    } catch (e) {
      res.status(e instanceof PanelError ? 400 : 503).json({message:e instanceof PanelError ?
        e.message : "Операция не завершена. Обновите страницу и проверьте подключение."});
    }
  });
  return router;
}
module.exports = {createRouter, probe, seal, unseal};
