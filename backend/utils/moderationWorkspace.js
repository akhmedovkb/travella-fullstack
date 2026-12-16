const { randomUUID } = require("node:crypto");
const categories = new Set(["refused_tour","refused_hotel","refused_flight"]);
let setup;
function ensureWorkspace(pool) {
  if (!setup) setup = pool.query(`
    CREATE TABLE IF NOT EXISTS moderation_workspace (
      service_id bigint NOT NULL REFERENCES services(id) ON DELETE CASCADE,
      owner_key text NOT NULL, revision uuid NOT NULL, base_version text,
      payload jsonb, touched timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(service_id,owner_key)
    )`).catch(err => { setup = null; throw err; });
  return setup;
}

// Only service content. Never roll back publication, supplier identity or messaging settings.
function previousContent(row) {
  const {title,description,category,price,currency,net_price,gross_price,country,city,location,
    vehicle_model,expiration_at,images,availability,details} = row;
  const fields = Object.fromEntries(Object.entries(details || {}).filter(([key])=>!/proof|moderation|verification|telegram|provider|^_/i.test(key)));
  return {title,description,category,price,currency,net_price,gross_price,country,city,location,
    vehicle_model,expiration_at,images,availability,details:fields};
}
async function recordPrevious(db,row,next,actor) {
  if (!categories.has(row.category) || row.category !== next.category) return;
  await db.query(`INSERT INTO moderation_workspace(service_id,owner_key,revision,base_version,payload)
    VALUES ($1,'previous',$2,$3,$4) ON CONFLICT(service_id,owner_key) DO UPDATE SET
    revision=excluded.revision,base_version=excluded.base_version,payload=excluded.payload,touched=now()`,
    [row.id,randomUUID(),next.edit_version,JSON.stringify(previousContent(row))]);
  await db.query("DELETE FROM moderation_workspace WHERE service_id=$1 AND owner_key=$2",[row.id,"draft:"+actor]);
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function workspace(pool) {
  return async (req,res) => {
    res.set("Cache-Control","private, no-store");
    const {session,action,version,revision,snapshot,providerVersion} = req.body || {};
    const id = req.params.id, actor = req.user.id;
    if (!actor || !uuid.test(session) || !["open","pulse","save","discard","leave"].includes(action)
        || (revision != null && !uuid.test(revision))) return res.sendStatus(400);
    const key = "draft:"+actor, presence = "active:"+actor+":"+session;
    let db;
    try {
      await ensureWorkspace(pool);
      if (action === "leave") {
        await pool.query("DELETE FROM moderation_workspace WHERE service_id=$1 AND owner_key=$2",[id,presence]);
        return res.json({ok:true});
      }
      db = await pool.connect();
      await db.query("BEGIN");
      const {rows:[row]} = await db.query(`SELECT category,
        to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS version
        FROM services WHERE id=$1 AND deleted_at IS NULL FOR SHARE`,[id]);
      if (!row || !categories.has(row.category) || version !== row.version) {
        await db.query("ROLLBACK");
        return res.status(409).json({conflict:true});
      }
      let result = {};
      if (action==="save") {
        if (!snapshot?.form || snapshot.form.category!==row.category || !Array.isArray(snapshot.rows)
          || !Array.isArray(snapshot.images) || JSON.stringify(snapshot).length>500000) {
          await db.query("ROLLBACK"); return res.sendStatus(400);
        }
        const token=randomUUID();
        const saved=await db.query(`INSERT INTO moderation_workspace(service_id,owner_key,revision,base_version,payload)
          VALUES ($1,$2,$3,$4,$5) ON CONFLICT(service_id,owner_key) DO UPDATE SET
          revision=excluded.revision,base_version=excluded.base_version,payload=excluded.payload,touched=now()
          WHERE moderation_workspace.revision=$6 OR moderation_workspace.base_version IS DISTINCT FROM $4
          OR moderation_workspace.touched < now()-interval '24 hours'`,
          [id,key,token,version,JSON.stringify({snapshot,providerVersion}),revision||null]);
        result=saved.rowCount ? {revision:token} : {conflict:true};
      } else if (action==="discard") {
        const removed=await db.query("DELETE FROM moderation_workspace WHERE service_id=$1 AND owner_key=$2 AND revision=$3",[id,key,revision]);
        result={conflict:!removed.rowCount};
      } else {
        if (action==="open") {
          await db.query(`DELETE FROM moderation_workspace WHERE
            (owner_key LIKE 'active:%' AND touched < now()-interval '2 minutes')
            OR (owner_key LIKE 'draft:%' AND touched < now()-interval '24 hours')`);
          const {rows}=await db.query(`SELECT owner_key,revision,payload,touched FROM moderation_workspace
            WHERE service_id=$1 AND owner_key IN ($2,'previous') AND base_version IS NOT DISTINCT FROM $3
            AND (owner_key='previous' OR touched >= now()-interval '24 hours')`,[id,key,version]);
          result.draft=rows.find(r=>r.owner_key===key);
          result.previous=rows.find(r=>r.owner_key==="previous");
        }
        await db.query(`INSERT INTO moderation_workspace(service_id,owner_key,revision) VALUES ($1,$2,$3)
          ON CONFLICT(service_id,owner_key) DO UPDATE SET touched=now()`,[id,presence,session]);
        result.editors=(await db.query(`SELECT DISTINCT split_part(owner_key,':',2) AS actor
          FROM moderation_workspace WHERE service_id=$1 AND owner_key LIKE 'active:%' AND owner_key<>$2
          AND touched>now()-interval '65 seconds'`,[id,presence])).rows.map(r=>r.actor);
      }
      await db.query("COMMIT");
      res.status(result.conflict?409:200).json(result);
    } catch(error) {
      if(db) await db.query("ROLLBACK").catch(()=>{});
      console.error("[moderation workspace]",error.code);
      res.sendStatus(503);
    } finally { db?.release(); }
  };
}
module.exports={workspace,ensureWorkspace,recordPrevious,previousContent,categories};
