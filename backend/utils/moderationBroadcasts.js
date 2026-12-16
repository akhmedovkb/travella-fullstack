// Only failed recipient IDs are retained, never exposed to the dashboard.
let setup;
async function ensure(pool){
  if(!setup)setup=pool.query(`CREATE TABLE IF NOT EXISTS moderation_broadcasts(
    id bigserial PRIMARY KEY,service_id bigint NOT NULL,started_at timestamptz DEFAULT now(),
    finished_at timestamptz, retry_of bigint UNIQUE, recipients int NOT NULL,
    delivered int DEFAULT 0,failed_ids text[] NOT NULL DEFAULT '{}',failed int DEFAULT 0
  )`).then(()=>pool.query(`CREATE INDEX IF NOT EXISTS moderation_broadcasts_service ON moderation_broadcasts(service_id,id DESC)`)).catch(e=>{setup=null;throw e});
  return setup;
}
async function claim(pool,serviceId,jobs,retryId){
  await ensure(pool);
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1::bigint)',[serviceId]);
    const last=(await client.query('SELECT *,started_at>now()-interval \'2 hours\' AS recent FROM moderation_broadcasts WHERE service_id=$1 ORDER BY id DESC LIMIT 1',[serviceId])).rows[0];
    if(last&&!last.finished_at&&last.recent)throw Error("BROADCAST_BUSY");
    if(retryId!=null){
      if(!last?.finished_at||String(last.id)!==String(retryId))throw Error('STALE_BROADCAST');
      const failed=new Set(last.failed_ids);
      jobs=jobs.filter(j=>failed.has(String(j.chatId)));
      if(!jobs.length)throw Error('NO_FAILED_RECIPIENTS');
    }
    const {rows}=await client.query('INSERT INTO moderation_broadcasts(service_id,recipients,retry_of) VALUES($1,$2,$3) RETURNING id',[serviceId,jobs.length,retryId??null]);
    await client.query('COMMIT');
    return {id:rows[0].id,jobs};
  }catch(e){await client.query('ROLLBACK');throw e}
  finally{client.release()}
}
async function finish(pool,id,delivered,failed){
  await pool.query('UPDATE moderation_broadcasts SET finished_at=now(),delivered=$2,failed_ids=$3::text[],failed=cardinality($3::text[]) WHERE id=$1 AND finished_at IS NULL',[id,delivered,failed.map(String)]);
}
async function overview(pool,id,getAudience){
  await ensure(pool);
  const audience=await getAudience(pool);
  const providers=new Set(audience.providerChatIds);
  const history=id?(await pool.query(`SELECT id,started_at,finished_at,recipients,delivered,failed,retry_of,
     (SELECT count(*) FROM unnest(failed_ids) f WHERE f=ANY($2::text[]))::int eligible
     FROM moderation_broadcasts WHERE service_id=$1 ORDER BY id DESC LIMIT 20`,[id,audience.chatIds.map(String)])).rows:[];
  const previous=id?(await pool.query(`SELECT created_at AS started_at,meta->'broadcast'->>'recipients' AS recipients,
    meta->'broadcast'->>'delivered' AS delivered,meta->'broadcast'->>'failed' AS failed,action
    FROM service_moderation_events WHERE service_id=$1 AND action IN ('telegram_sent','telegram_failed')
      AND meta->'broadcast'->>'runId' IS NULL ORDER BY created_at DESC LIMIT 20`,[id])).rows:[];
  return {total:audience.chatIds.length,providers:providers.size,clients:audience.chatIds.filter(c=>!providers.has(c)).length,history,previous};
}
module.exports={claim,finish,overview};
