// One visit can include several services or contact attempts. Do not add
// per-service totals to calculate the overall conversion denominator.
const channels=['organic_google','organic_yandex','paid_google','paid_yandex'];
const actions=['seo_visit','seo_service_view','seo_contact_phone','seo_contact_telegram','seo_lead_submit','seo_booking_submit'];
async function searchLeads(pool,input){
 const days=[7,30,90].includes(Number(input))?Number(input):30;
 const {rows}=await pool.query(`
 WITH boundary AS (
   SELECT ((now() AT TIME ZONE 'Asia/Tashkent')::date + 1 - $1::int)::timestamp AT TIME ZONE 'Asia/Tashkent' AS since
 ), events AS (
   SELECT a.event_name,a.meta->>'visit' AS visit,a.meta->>'channel' AS channel,
    a.created_at<b.since AS previous,
    CASE WHEN a.meta->>'landing' ~ '^/[A-Za-z0-9/_-]{0,200}$' THEN a.meta->>'landing' END AS landing,
    a.service_id,coalesce(a.provider_id,s.provider_id) AS provider_id,
    left(coalesce(nullif(s.details->>'directionTo',''),nullif(s.details->>'toCity',''),nullif(s.details->>'city',''),nullif(s.details->>'directionCountry','')),80) AS destination
   FROM activity_events a CROSS JOIN boundary b
   LEFT JOIN services s ON s.id=a.service_id
   WHERE a.source='web_seo' AND a.event_name=ANY($2::text[])
     AND a.meta->>'channel'=ANY($3::text[]) AND length(a.meta->>'visit') BETWEEN 8 AND 80
     AND a.created_at>=b.since-$1::int*interval '1 day' AND a.created_at<=now()
 ), dimensions AS (
   SELECT e.*,d.kind,d.key FROM events e
   CROSS JOIN LATERAL (VALUES ('total','all'),('landing',landing),('service',service_id::text),
     ('destination',destination),('provider',provider_id::text)) d(kind,key)
   WHERE d.key IS NOT NULL AND (NOT previous OR d.kind='total')
 ), stats AS (
   SELECT previous,coalesce(channel,'all') AS channel,kind,key,
     count(DISTINCT visit)::int AS visits,
     count(DISTINCT visit) FILTER(WHERE event_name='seo_service_view')::int AS views,
     count(*) FILTER(WHERE event_name='seo_contact_phone')::int AS phone,
     count(*) FILTER(WHERE event_name='seo_contact_telegram')::int AS telegram,
     count(DISTINCT visit) FILTER(WHERE event_name IN ('seo_contact_phone','seo_contact_telegram'))::int AS contacts,
     count(*) FILTER(WHERE event_name='seo_lead_submit')::int AS leads,
     count(*) FILTER(WHERE event_name='seo_booking_submit')::int AS bookings,
     count(DISTINCT visit) FILTER(WHERE event_name IN ('seo_lead_submit','seo_booking_submit'))::int AS converted
   FROM dimensions GROUP BY previous,kind,key,ROLLUP(channel)
 ), ranked AS (
   SELECT *,row_number() OVER(PARTITION BY previous,channel,kind ORDER BY converted DESC,contacts DESC,visits DESC,key) AS pos
   FROM stats
 )
 SELECT r.*,left(coalesce(s.title,p.name,r.key),120) AS label
 FROM ranked r
 LEFT JOIN services s ON s.id=CASE WHEN r.kind='service' THEN r.key::bigint END
 LEFT JOIN providers p ON p.id=CASE WHEN r.kind='provider' THEN r.key::bigint END
 WHERE pos<=10 ORDER BY pos`,[days,actions,channels]);
 return {days,rows,asOf:new Date().toISOString()};
}
module.exports={searchLeads};
