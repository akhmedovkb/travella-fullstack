const { randomUUID } = require('crypto');
const { fail, money, line, isoDate, calculateProject, projectImages } = require('./authorTourProject');
const validDate = require('./marketplaceSearchFilters').validDate;
const today = () => new Date().toISOString().slice(0, 10);
const types = ['approved', 'published', 'active'];
function deadline(v) {
  if (!validDate(v) || v < today()) fail('Проверьте срок действия');
  return v;
}
function launchSettings(p, rows, b) {
  const raw = calculateProject({ ...p, launch_options: {} }, rows);
  const costs = [];
  for (const x of b.costs || []) {
    const existing = raw.estimates.find((y) => y.key === x.key);
    if (!existing || costs.some((y) => y.key === x.key)) fail('Обновите список услуг');
    const guaranteed = x.guaranteed === true;
    const amount = money(x.amount);
    if (guaranteed && (!amount || b.accept_risk !== true))
      fail('Подтвердите цену и ответственность за разницу');
    costs.push({
      key: x.key,
      amount,
      quote: existing.quote,
      pax: Number(p.pax),
      currency: p.currency,
      guaranteed,
      until: guaranteed ? deadline(x.until) : null,
    });
  }
  const fixed_price = money(b.fixed_price);
  const flight_due = b.flight_due ? deadline(b.flight_due) : null;
  if (flight_due && flight_due > p.sourcing_context?.startDate)
    fail('Авиабронь должна быть подтверждена до выезда');
  return { fixed_price, flight_due, costs, currency: p.currency };
}
async function reminders(db, owner) {
  // One durable bell entry per date and subject, including missed reminders.
  await db.query(
    `WITH due AS (
 SELECT p.id,p.owner_provider_id,'air' AS topic, p.launch_options->>'flight_due' AS until_day,'Авиабронь · '||p.title AS label
 FROM author_tour_projects p WHERE p.owner_provider_id=$1
 UNION ALL
 SELECT p.id,p.owner_provider_id,'quote:'||r.id::text,r.valid_until::text,COALESCE(NULLIF(r.external_supplier_name,''),r.title)
 FROM author_tour_projects p JOIN author_tour_requests r ON r.project_id=p.id
 WHERE p.owner_provider_id=$1 AND r.selected AND r.cost_included AND r.valid_until IS NOT NULL
 UNION ALL
 SELECT p.id,p.owner_provider_id,'guarantee:'||(x->>'key'),x->>'until','Гарантия организатора · '||p.title
 FROM author_tour_projects p CROSS JOIN LATERAL jsonb_array_elements(p.launch_options->'costs') x WHERE p.owner_provider_id=$1 AND x->>'guaranteed'='true')
 INSERT INTO author_tour_notifications (recipient_provider_id,project_id,kind,event_key,title)
 SELECT owner_provider_id,id,'deadline','due:'||id||':'||topic||':'||until_day||':'||days,label||' · '||until_day
 FROM due CROSS JOIN (VALUES (7),(2),(0)) AS thresholds(days)
 WHERE until_day BETWEEN (CURRENT_DATE+CASE days WHEN 7 THEN 3 WHEN 2 THEN 1 ELSE 0 END)::text AND (CURRENT_DATE+days)::text ON CONFLICT(event_key) DO NOTHING`,
    [owner],
  );
}
async function openInterest(db, p, card, b) {
  const start = deadline(card.details.startDate),
    until = deadline(b.until);
  const price = money(b.price),
    air = money(b.air),
    pair = b.pair === true;
  if (
    !price ||
    until > start ||
    !p.days.length ||
    !p.days.every((x) => x.city && (x.daytime || x.evening)) ||
    (pair && p.pax % 2) ||
    b.accept !== true ||
    !p.images.length
  )
    fail('Проверьте цену, программу, даты и вместимость');
  const ownerAdmin =
    (await db.query('SELECT is_admin FROM providers WHERE id=$1', [p.owner_provider_id])).rows[0]
      ?.is_admin === true;
  const approved = types.includes(card.status) && types.includes(card.moderation_status);
  if (!approved && !(ownerAdmin && card.status === 'draft' && card.moderation_status === 'draft'))
    fail('Сначала отправьте карточку на модерацию');
  if (!ownerAdmin && (Number(card.details.authorProjectRevision)!==p.revision || b.public_copy)) fail('Нужна модерация');
  const copy = (ownerAdmin && b.public_copy) || {};
  const images = projectImages(copy.images || p.images);
  const video_url = line(b.video_url, 1800);
  if (video_url && !/^https:\/\/[^\s]+$/i.test(video_url)) fail('HTTPS video required');
  const snap = {
    mode: 'interest',
    admin_preview: ownerAdmin && !approved,
    revision: p.revision,
    title: copy.title || p.title,
    country: p.country,
    days: copy.days || p.days,
    images,
    included: copy.included ?? p.included,
    excluded: copy.excluded ?? p.excluded,
    translations: copy.translations || card.details.authorTranslations,
    programDays: copy.programDays || card.details.programDays,
    origin: card.details.directionFrom,
    destination: card.details.directionTo,
    air_extra: air,
    video_url,
    pair_only: pair,
    price,
    currency: p.currency,
    start_date: start,
  };
  if (!images.length || snap.days.length !== p.days.length) fail('Invalid preview');
  if (
    (
      await db.query(
        "SELECT 1 FROM author_tour_departures WHERE project_id=$1 AND active AND sales_until>=CURRENT_DATE AND rehearsal_buyers IS NULL AND start_date=$2 AND COALESCE(snapshot->>'mode','sale')<>'interest'",
        [p.id, start],
      )
    ).rowCount
  )
    fail('Продажи уже открыты');
  await db.query(
    "UPDATE author_tour_departures SET active=false WHERE project_id=$1 AND active AND snapshot->>'mode'='interest'",
    [p.id],
  );
  const id = randomUUID();
  // Monetary columns are not a checkout quote. No payable price is exposed for enquiries.
  await db.query(
    `INSERT INTO author_tour_departures(id,project_id,owner_provider_id,start_date,capacity,snapshot,currency,unit_price,uzs_rate,unit_uzs,sales_until,terms)
 VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,NULL,NULL,$9,$10)`,
    [
      id,
      p.id,
      p.owner_provider_id,
      start,
      p.pax,
      JSON.stringify(snap),
      p.currency,
      price,
      until,
      'Предварительная заявка без оплаты и резервирования мест. Цена и программа уточняются.',
    ],
  );
  return { id };
}
module.exports = { launchSettings, reminders, openInterest };
