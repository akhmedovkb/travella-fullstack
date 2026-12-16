const {ensureServiceModerationEvents}=require("./serviceModerationEvents");
const {ensureWorkspace}=require("./moderationWorkspace");
let init;
async function ensureOps(pool){
  if(!init)init=pool.query(`CREATE TABLE IF NOT EXISTS moderation_activity(
    actor_id bigint NOT NULL, service_id bigint, operation text NOT NULL,
    code text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
  )`).catch(e=>{init=null;throw e});
  return init;
}
const norm=v=>String(v||"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
function fingerprint(s){
  const d=s.details||{};
  const flight=s.category==="refused_flight",hotel=s.category==="refused_hotel";
  const date=v=>String(v||"").slice(0,10);
  const start=date(d.startDate||d.departureFlightDate||d.departureDate||d.checkInDate||d.checkIn);
  const end=date(d.endDate||d.returnFlightDate||d.endFlightDate||d.checkOutDate||d.checkOut);
  const from=hotel?"":norm(d.directionFrom||d.fromCity||d.departureCity);
  const to=norm(d.directionTo||d.toCity||d.direction||d.city);
  const stay=flight?"":norm(d.hotel||d.hotelName);
  if(!/^\d{4}-\d\d-\d\d$/.test(start)||(!hotel&&(!from||!to))||(!flight&&(!stay||!end)))return null;
  return JSON.stringify([s.category,from,to,start,end,stay]);
}
function priceDifference(other,current){
  const a=other.details||{},b=current.details||{};
  if(other.provider_id==null||other.provider_id!==current.provider_id)return {};
  const currency=other.currency||a.currency||'USD';
  if(currency!==(current.currency||b.currency||'USD'))return {};
  for(const key of ['priceBasis','pricePeriod','roomCategory','food','accommodation','adt','chd','inf']){
    if(norm(a[key])!==norm(b[key]))return {};
  }
  const changes=[];
  for(const role of ['gross','net']){
    const read=(s)=>Number(String(s.details[role+'Price']||s.details[role+'_price']||s[role+'_price']||'').replace(/\s/g,'').replace(',','.'));
    const previous=read(other),value=read(current);
    if(previous>0&&value>0&&previous!==value&&Number.isFinite(previous+value))changes.push({role,previous,value,currency});
  }
  return changes.length?{changes}:{};
}
function matches(rows,ids){
  const byKey=new Map(),result={};
  for(const row of rows){
    const key=fingerprint(row);
    if(!key)continue;
    if(!byKey.has(key))byKey.set(key,[]);
    byKey.get(key).push(row);
  }
  for(const row of rows){
    if(!ids.has(String(row.id)))continue;
    const key=fingerprint(row);
    result[row.id]={providerId:row.provider_id,broadcasted:!!row.broadcasted,checked:!!key,version:row.version,busy:row.busy,duplicates:(byKey.get(key)||[])
      .filter(x=>x.id!==row.id).map(x=>({id:x.id,sameProvider:x.provider_id===row.provider_id,...priceDifference(x,row)}))
      .sort((a,b)=>Number(b.sameProvider)-Number(a.sameProvider))};
  }
  return result;
}
async function scan(pool,ids){
  await ensureServiceModerationEvents(pool);
  await ensureWorkspace(pool);
  const {rows}=await pool.query(`SELECT s.id,s.provider_id,s.category,EXISTS(SELECT 1 FROM service_moderation_events e WHERE e.service_id=s.id AND e.action='telegram_sent') AS broadcasted,
    s.net_price,s.gross_price,s.currency,
    to_char(s.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') version,
    EXISTS(SELECT 1 FROM moderation_workspace w WHERE w.service_id=s.id AND
      ((w.owner_key LIKE 'active:%' AND w.touched>now()-interval '65 seconds') OR
       (w.owner_key LIKE 'draft:%' AND w.touched>now()-interval '24 hours'))) busy,
    (SELECT jsonb_object_agg(k,s.details->k) FROM unnest(ARRAY['startDate','endDate','departureFlightDate',
    'departureDate','checkInDate','checkIn','returnFlightDate','endFlightDate','checkOutDate','checkOut',
    'directionFrom','fromCity','departureCity','directionTo','toCity','direction','city','hotel','hotelName','grossPrice','netPrice','gross_price','net_price','currency',
    'priceBasis','pricePeriod','roomCategory','food','accommodation','adt','chd','inf']) k) details
    FROM services s WHERE deleted_at IS NULL AND category IN ('refused_tour','refused_hotel','refused_flight')
    AND (COALESCE(moderation_status,status)='pending' OR (status IN ('active','approved','published')
    AND COALESCE(moderation_status,'approved') IN ('approved','active','published')))`);
  return matches(rows,ids);
}
async function report(pool,days){
  await ensureServiceModerationEvents(pool);
  await ensureOps(pool);
  const stats=await pool.query(`WITH actions AS (
    SELECT actor_id, service_id,created_at,action FROM service_moderation_events
    WHERE actor_id IS NOT NULL AND actor_role IN ('admin','moderator')
    AND action IN ('approved','approved_clean','approved_with_warnings','correction_requested','rejected','service_edited')
    AND created_at>=now()-$1::int*interval '1 day'
  ), work AS (
    SELECT actor_id,service_id,created_at,'open' AS action FROM moderation_activity
    WHERE operation='open' AND created_at>=now()-$1::int*interval '1 day'
    UNION ALL SELECT * FROM actions
  ), timed AS (
    SELECT *,lag(created_at) OVER win AS started,lag(action) OVER win AS preceding
    FROM work WHERE action<>'service_edited' WINDOW win AS (PARTITION BY actor_id,service_id ORDER BY created_at)
  )
  SELECT actor_id,count(DISTINCT service_id) FILTER(WHERE action='open') AS opened,
    count(*) FILTER(WHERE action LIKE 'approved%') AS approved,
    count(*) FILTER(WHERE action IN ('rejected','correction_requested')) AS returned,
    count(*) FILTER(WHERE action<>'open' AND preceding='open' AND created_at-started<interval '2 hours') AS samples,
    sum(extract(epoch FROM created_at-started)) FILTER(WHERE action<>'open' AND preceding='open' AND created_at-started<interval '2 hours') AS duration,
    round(avg(extract(epoch FROM created_at-started)) FILTER(WHERE action<>'open' AND preceding='open'
      AND created_at-started<interval '2 hours')) AS seconds
    FROM timed GROUP BY actor_id ORDER BY approved DESC,actor_id`,[days]);
  const errors=await pool.query(`SELECT actor_id,service_id,operation,code,created_at FROM moderation_activity
    WHERE operation<>'open' AND created_at>=now()-$1::int*interval '1 day'
    UNION ALL SELECT actor_id,service_id,'broadcast','delivery',created_at FROM service_moderation_events
    WHERE action='telegram_failed' AND created_at>=now()-$1::int*interval '1 day' ORDER BY created_at DESC LIMIT 50`,[days]);
  const suppliers=await pool.query(`WITH decisions AS (
    SELECT e.id,e.service_id,s.provider_id,e.reason_code,e.created_at,
      e.action IN ('correction_requested','rejected') AS returned
    FROM service_moderation_events e JOIN services s ON s.id=e.service_id
    WHERE e.created_at>=now()-$1::int*interval '1 day'
      AND e.action IN ('approved','approved_clean','approved_with_warnings','correction_requested','rejected')
  ), recent AS (
    SELECT *,row_number() OVER(PARTITION BY provider_id ORDER BY created_at DESC,id DESC) AS rn,
      count(*) OVER(PARTITION BY provider_id,reason_code) AS repeats FROM decisions WHERE returned
  ), replies AS (
    SELECT service_id,meta->>'requestId' AS request_id,min(created_at) AS submitted
    FROM service_moderation_events WHERE action='correction_resubmitted'
      AND created_at>=now()-$1::int*interval '1 day'
    GROUP BY service_id,meta->>'requestId'
  )
  SELECT d.provider_id,p.name,
    (SELECT json_agg(json_build_object('id',service_id,'reason',reason_code,'date',created_at,'count',repeats) ORDER BY rn) FROM recent WHERE provider_id=d.provider_id AND rn<=5) AS recent,
    count(DISTINCT d.service_id) AS reviewed,
    count(*) FILTER(WHERE returned) AS returns,
    count(DISTINCT d.service_id) FILTER(WHERE returned) AS affected,
    round(100.0*(count(DISTINCT d.service_id)-count(DISTINCT d.service_id) FILTER(WHERE returned))
      /count(DISTINCT d.service_id),1) AS quality,
    mode() WITHIN GROUP (ORDER BY reason_code) FILTER(WHERE returned) AS common_reason,
    round(avg(extract(epoch FROM r.submitted-d.created_at)/3600) FILTER(WHERE returned AND r.submitted>=d.created_at),1) AS hours
  FROM decisions d JOIN providers p ON p.id=d.provider_id
  LEFT JOIN replies r ON d.service_id=r.service_id AND d.id::text=r.request_id
  GROUP BY d.provider_id,p.name ORDER BY quality DESC,reviewed DESC,d.provider_id`,[days]);
  const daily=await pool.query(`WITH days AS (
    SELECT (now() AT TIME ZONE 'Asia/Tashkent')::date - i AS day FROM generate_series(0,$1::int-1) i
  ), approved AS (
    SELECT (created_at AT TIME ZONE 'Asia/Tashkent')::date AS day,count(DISTINCT service_id) AS n
    FROM service_moderation_events WHERE action IN ('approved','approved_clean','approved_with_warnings')
      AND created_at>=now()-($1::int+1)*interval '1 day' GROUP BY 1
  ), expired AS (
    SELECT (s.expiration_at AT TIME ZONE 'Asia/Tashkent')::date AS day,count(*) AS n
    FROM services s WHERE s.expiration_at BETWEEN now()-($1::int+1)*interval '1 day' AND now()
      AND s.submitted_at<=s.expiration_at AND s.deleted_at IS NULL
      AND (COALESCE(s.moderation_status,s.status)='pending' OR s.approved_at>=s.expiration_at OR s.rejected_at>=s.expiration_at)
      AND NOT EXISTS(SELECT 1 FROM service_moderation_events e WHERE e.service_id=s.id
        AND e.created_at BETWEEN s.submitted_at AND s.expiration_at
        AND e.action IN ('approved','approved_clean','approved_with_warnings','correction_requested','rejected'))
    GROUP BY 1
  ) SELECT to_char(days.day,'DD.MM.YYYY') AS date,coalesce(approved.n,0) AS approved,coalesce(expired.n,0) AS expired
    FROM days LEFT JOIN approved USING(day) LEFT JOIN expired USING(day) ORDER BY days.day DESC`,[days]);
  const reasons=await pool.query(`SELECT code,count(*) AS n FROM (
    SELECT DISTINCT e.id,coalesce(c.code,e.reason_code,'OTHER') AS code
    FROM service_moderation_events e LEFT JOIN LATERAL jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(e.meta->'correction'->'reasonCodes')='array' THEN e.meta->'correction'->'reasonCodes' ELSE '[]'::jsonb END
    ) c(code) ON true WHERE e.created_at>=now()-$1::int*interval '1 day'
    AND e.action IN ('correction_requested','rejected')
  ) issues GROUP BY code ORDER BY n DESC,code LIMIT 5`,[days]);
  return {daily:daily.rows,reasons:reasons.rows,stats:stats.rows,errors:errors.rows,suppliers:suppliers.rows};
}
function register(router,pool,auth,admin){
  const route=fn=>async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    try{await fn(req,res)}catch(e){console.error("[moderation operations]",e.code);res.sendStatus(503)}
  };
  router.get("/moderation/report",auth,admin,route(async(req,res)=>{
    res.json(await report(pool,[1,7,30].includes(+req.query.days)?+req.query.days:7));
  }));
  router.get("/moderation/check",auth,admin,route(async(req,res)=>{
    const ids=String(req.query.ids||"").split(",");
    if(ids.length>48||ids.some(id=>!/^\d{1,15}$/.test(id)))return res.sendStatus(400);
    res.json(await scan(pool,new Set(ids)));
  }));
  router.post("/moderation/activity",auth,admin,route(async(req,res)=>{
    const {operation,code,id}=req.body||{};
    if(!["open","queue","load","save","publish","broadcast","draft"].includes(operation)
      ||! /^(?:[45]\d\d|network|timeout|response|ok)$/.test(String(code))
      ||(id!=null&&!/^\d{1,15}$/.test(String(id))))return res.sendStatus(400);
    await ensureOps(pool);
    await pool.query("INSERT INTO moderation_activity(actor_id,service_id,operation,code) VALUES($1,$2,$3,$4)",
      [req.user.id,id||null,operation,code]);
    if(operation==="open")await pool.query("DELETE FROM moderation_activity WHERE created_at<now()-interval '31 days'");
    res.sendStatus(204);
  }));
}
module.exports={register,scan,matches,report,ensureOps};
