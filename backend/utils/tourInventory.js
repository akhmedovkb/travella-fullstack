const fs = require('fs'),
  path = require('path');
const { activeSql } = require('./authorTourSales');
const schemas = new WeakMap();
function ensureSales(pool) {
  if (!schemas.has(pool))
    schemas.set(
      pool,
      (async () => {
        for (const file of [
          '20261130_author_tour_projects',
          '20261130_author_tour_sales',
          '20261203_author_tour_b2c',
          '20261210_author_sales_telegram',
          '20261217_tour_departure_terms',
        ]) {
          await pool.query(fs.readFileSync(path.join(__dirname, '../migrations', file + '.sql'), 'utf8'));
        }
      })().catch((e) => {
        schemas.delete(pool);
        throw e;
      }),
    );
  return schemas.get(pool);
}

function buyerKey(viewer) {
  return ['client', 'provider'].includes(viewer?.role) && Number.isSafeInteger(Number(viewer.id))
    ? viewer.role + ':' + Number(viewer.id)
    : null;
}
// The buyer expression is a bound SQL parameter from the authenticated identity.
// A rehearsal cannot be sold or appear to the public, even if its card is approved later.
const openSql = (buyer) => `d.active AND d.sales_until>=CURRENT_DATE AND d.start_date>=CURRENT_DATE
 AND s.deleted_at IS NULL AND s.category='author_tour'
 AND ((d.rehearsal_buyers IS NULL AND lower(s.status) IN ('published','active','approved')
 AND lower(s.moderation_status) IN ('approved','published','active')
 ) OR (s.status='draft' AND s.moderation_status='draft' AND d.rehearsal_until>NOW()
 AND ${buyer}=ANY(d.rehearsal_buyers) AND d.owner_provider_id=s.provider_id))
 AND COALESCE(s.details->>'isActive','true')<>'false'`;
const inventorySql = (buyer) => `SELECT d.*,pr.marketplace_service_id AS service_id,
 (d.start_date + GREATEST(0,jsonb_array_length(d.snapshot->'days')-1)) AS end_date,
 COALESCE((d.snapshot->>'pair_only')::boolean,false) AS pair_only,
 d.capacity-COALESCE((SELECT SUM(b.pax) FROM author_tour_sales_bookings b WHERE b.departure_id=d.id AND ${activeSql}),0)::int AS remaining
 FROM author_tour_departures d JOIN author_tour_projects pr ON pr.id=d.project_id
 JOIN services s ON s.id=pr.marketplace_service_id WHERE ${openSql(buyer)}`;

// Apply both date ranges and party size to one and the same departure before pagination.
function matchingDeparture(src, params, agency = false, viewer = null) {
  const bind = (value) => {
    params.push(value);
    return '$' + params.length;
  };
  const identity = buyerKey(viewer);
  const inventory = inventorySql(identity ? bind(identity) + '::text' : 'NULL::text');
  const clauses = ['i.service_id=s.id', 'i.remaining>=CASE WHEN i.pair_only THEN 2 ELSE 1 END'];
  for (const [key, col, op] of [
    ['start_date', 'start_date', '>='],
    ['end_date', 'start_date', '<='],
    ['return_from', 'end_date', '>='],
    ['return_to', 'end_date', '<='],
    ['period_from', 'end_date', '>='],
    ['period_to', 'start_date', '<='],
  ]) {
    if (src[key]) clauses.push('i.' + col + op + bind(src[key]) + '::date');
  }
  const size = Number(
    src.guests ?? Number(src.adults || 0) + Number(src.children || 0) + Number(src.infants || 0),
  );
  if (size > 1) clauses.push('i.remaining>=' + bind(size));
  if (size % 2 && (size > 1 || src.category === 'author_tour')) clauses.push('NOT i.pair_only');
  return `LEFT JOIN LATERAL (SELECT i.id,i.start_date,i.end_date,i.remaining,i.pair_only,i.guaranteed_at,${agency ? "COALESCE((i.snapshot->>'agent_price')::numeric,i.unit_price)" : 'i.unit_price'} AS unit_price,i.currency
 FROM (${inventory}) i WHERE s.category='author_tour' AND ${clauses.join(' AND ')}
 ORDER BY i.start_date,i.id LIMIT 1) trip ON TRUE`;
}
async function agentAccess(db, user) {
  if (user?.role !== 'provider') return false;
  return !!(
    await db.query("SELECT id FROM providers WHERE id=$1 AND lower(type::text) IN ('agent','tour_agent')", [
      user.id,
    ])
  ).rows.length;
}
function offer(d, agent) {
  const {
    id,
    project_id,
    service_id,
    organizer,
    start_date,
    end_date,
    capacity,
    remaining,
    currency,
    terms,
    pair_only,
    guaranteed_at,
    sales_until,
  } = d;
  const {
    title,
    country,
    days,
    programDays,
    images,
    included,
    excluded,
    translations,
    deposit_pct = 100,
    balance_due,
    minimum_pax = 0,
    video_url,
  } = d.snapshot;
  const retail = Number(d.unit_uzs);
  const unit = agent ? Number(d.snapshot.agent_uzs || retail) : retail;
  return {
    id,
    project_id,
    service_id,
    organizer,
    start_date,
    end_date,
    capacity,
    remaining,
    currency,
    terms,
    pair_only,
    guaranteed_at,
    sales_until,
    minimum_pax,
    deposit_pct,
    balance_due,
    video_url,
    unit_uzs: unit,
    unit_price: agent ? Number(d.snapshot.agent_price || d.unit_price) : Number(d.unit_price),
    ...(agent ? { retail_uzs: retail, commission_uzs: Math.round((retail - unit) * 100) / 100 } : {}),
    snapshot: { title, country, days, programDays, images, included, excluded, translations },
  };
}
function applyTrip(row) {
  const trip = row.matched_departure;
  delete row.matched_departure;
  if (!trip) return row;
  row.details = {
    ...row.details,
    matchedDeparture: trip,
    startDate: trip.start_date,
    endDate: trip.end_date,
    flexibleDates: false,
    netPrice: trip.unit_price,
    grossPrice: trip.unit_price,
    price: trip.unit_price,
    currency: trip.currency,
  };
  return row;
}
async function listOffers(db, service, agent = false, includeFull = false, viewer = null) {
  const result = await db.query(
    `SELECT i.*,i.start_date::text AS start_date,i.end_date::text AS end_date,p.name AS organizer FROM (${inventorySql('$3::text')}) i JOIN providers p ON p.id=i.owner_provider_id
 WHERE ($1::bigint IS NULL OR i.service_id=$1) AND ($2 OR i.remaining>=CASE WHEN i.pair_only THEN 2 ELSE 1 END)
 ORDER BY i.start_date,i.id`,
    [service || null, includeFull, buyerKey(viewer)],
  );
  return result.rows.map((d) => offer(d, agent));
}
module.exports = {
  ensureSales,
  buyerKey,
  openSql,
  inventorySql,
  matchingDeparture,
  applyTrip,
  agentAccess,
  listOffers,
};
