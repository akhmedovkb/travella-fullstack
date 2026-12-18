const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { ensureSales, listOffers } = require('../utils/tourInventory');
const { departureInput } = require('../utils/authorTourSales');
const { fail } = require('./tourTestMode');

const cityNames = { tashkent: 'Ташкент', samarkand: 'Самарканд' };
const terms = 'Закрытый тестовый заезд. Организатор подтверждает места вручную. Оплата отключена. До окончания удержания заявку можно отменить бесплатно. Реальных услуг и билетов нет.';

// Whitelist only fields that buyers can see. Never spread a quote into a booking.
function makeProgramme({ plan, quote }) {
  const route = new Set();
  const days = plan.days.map((day, i) => {
    const stops = new Set([day.city]);
    const services = quote.items.filter(x => x.day === i + 1);
    const tickets = (quote.admissions || []).filter(x => x.day === i + 1);
    for (const s of services) stops.add(s.city);
    if (plan.days[i+1]) stops.add(plan.days[i+1].city);
    for (const city of stops) route.add(cityNames[city]);
    const events = services.map(s => s.title.replace(/^[^·]+ · /, ''));
    if (tickets.length) events.push('Входные билеты · ' + tickets.map(t => t.title).join(', '));
    return {city:[...stops].map(k=>cityNames[k]).join(' → '), daytime:events.join('\n')};
  });
  return {
    title: [...route].join(' — ')+' · '+days.length+' дн.',
    country:'Узбекистан', days, programDays:days.map(d=>({location:d.city,items:d.daytime.split('\n')})),
    images:[], included:'Услуги и входные билеты, указанные в программе.',
    excluded:'Личные расходы и услуги вне программы.',
    start_date:plan.start, currency:'UZS', price:quote.salePerPerson,
    pax:plan.pax, valid_until:plan.start, terms
  };
}

async function publish(pool, member, revision, pricePlan) {
  if (member.role!=='agent') fail('Только для турагента',403);
  if (!Number.isSafeInteger(revision)) fail('Нужна сохранённая версия');
  await ensureSales(pool);
  const db=await pool.connect();
  try {
    await db.query('BEGIN');
    const {rows:[draft]}=await db.query(
      'SELECT * FROM tour_test_drafts WHERE agent_id=$1 AND revision=$2 FOR UPDATE',[member.id,revision]);
    if (!draft?.sent) fail('Сохраните маршрут и отправьте заявки',409);
    const {rows:[exists]}=await db.query(
      'SELECT * FROM tour_test_publications WHERE agent_id=$1 AND start_date=$2',[member.id,draft.plan.start]);
    if (exists) {
      if (exists.revision!==revision) fail('На эту дату уже опубликована другая версия тура',409);
      await db.query('COMMIT');
      return exists;
    }
    const {quote}=await pricePlan(db,draft.plan);
    if (!quote.salePerPerson || !isDeepStrictEqual(quote,draft.quote))
      fail('Обновите цены и сохраните маршрут перед публикацией',409);
    const {rows:requests}=await db.query(
      'SELECT supplier_id,confirmed FROM tour_test_requests WHERE agent_id=$1 AND revision=$2 FOR SHARE',
      [member.id,revision]);
    const approved=new Set(requests.filter(r=>r.confirmed).map(r=>Number(r.supplier_id)));
    if (!requests.length||requests.some(r=>!r.confirmed)||quote.items.some(x=>!approved.has(x.supplierId)))
      fail('Нужны подтверждения всех поставщиков',409);
    const {rows:members}=await db.query(`
      SELECT kind||':'||account_id AS buyer FROM tour_test_members m WHERE
        (kind='provider' AND supplier_type='agent' AND EXISTS (
          SELECT 1 FROM providers p WHERE p.id=m.account_id AND lower(p.email)=m.email AND p.type='agent'))
        OR (kind='client' AND EXISTS (
          SELECT 1 FROM clients c WHERE c.id=m.account_id AND lower(c.email)=m.email))`);
    const buyers=members.map(x=>x.buyer);
    if(!buyers.includes('provider:'+member.id)) fail('Нет доступа',403);
    const snap=makeProgramme(draft);
    if(snap.start_date<new Date().toISOString().slice(0,10)) fail('Дата заезда прошла');
    const input=departureInput({start_date:snap.start_date,sales_until:snap.start_date,
      capacity:snap.pax,confirmed:true,terms,agent_price:quote.agentPerPerson,pair_only:quote.items.some(x=>x.unit==='стол на двоих')},snap);
    const project=randomUUID(),departure=randomUUID();
    const details={authorProjectId:project,programDays:snap.programDays,startDate:snap.start_date,
      endDate:quote.items.at(-1).date,currency:snap.currency,location:snap.days[0].city,
      tourTest:true,country:snap.country};
    // The card always stays a draft. Only inventorySql's rehearsal branch grants access.
    const {rows:[service]}=await db.query(`
      INSERT INTO services(provider_id,title,description,price,category,images,availability,details,
        status,moderation_status,updated_at)
      VALUES($1,$2,$3,$4,'author_tour','[]','[]',$5,'draft','draft',now()) RETURNING id`,
      [member.id,snap.title,terms,snap.price,details]);
    await db.query(`INSERT INTO author_tour_projects
      (id,owner_provider_id,title,country,currency,pax,days,included,excluded,marketplace_service_id,
       publication_snapshot,revision,published_revision)
      VALUES($1,$2,$3,$4,'UZS',$5,$6,$7,$8,$9,$10,$11,$11)`,
      [project,member.id,snap.title,snap.country,snap.pax,JSON.stringify(snap.days),snap.included,
        snap.excluded,service.id,snap,revision]);
    await db.query(`INSERT INTO author_tour_departures
      (id,project_id,owner_provider_id,start_date,capacity,snapshot,currency,unit_price,uzs_rate,
       unit_uzs,sales_until,terms,bank_details,rehearsal_buyers,rehearsal_until)
      VALUES($1,$2,$3,$4,$5,$6,'UZS',$7,1,$7,$4,$8,'',$9::text[],($4::date+1)::timestamp AT TIME ZONE 'Asia/Tashkent')`,
      [departure,project,member.id,input.start,input.capacity,{...snap,...input.commercial},input.unit,terms,buyers]);
    const {rows:[published]}=await db.query(`INSERT INTO tour_test_publications
      (agent_id,revision,start_date,service_id,departure_id) VALUES($1,$2,$3,$4,$5) RETURNING *`,
      [member.id,revision,input.start,service.id,departure]);
    await db.query('COMMIT');
    return published;
  }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
}

async function testDepartures(pool,member,user){
  if(!['agent','client'].includes(member.role))return [];
  const {rows}=await pool.query('SELECT * FROM tour_test_publications ORDER BY start_date');
  const result=[];
  for(const row of rows){
    const departures=await listOffers(pool,row.service_id,member.role==='agent',true,user);
    const offer=departures.find(d=>d.id===row.departure_id);
    if(offer)result.push({...offer,own:member.role==='agent'&&Number(row.agent_id)===member.id,revision:row.revision});
  }
  return result;
}

// Reprice a published rehearsal without creating another departure or rewriting orders.
async function reprice(pool,member,body,pricePlan){
  const {revision,previous,markupPercent,commissionPercent,departure}=body;
  if(!Number.isSafeInteger(revision)||!Number.isSafeInteger(previous)||
     !Number.isFinite(markupPercent)||!Number.isFinite(commissionPercent)||typeof departure!=='string')
    fail('Проверьте параметры цены');
  const db=await pool.connect();
  try{
    await db.query('BEGIN');
    const args=[member.id,revision];
    const {rows:[draft]}=await db.query(`SELECT plan,quote FROM tour_test_drafts
      WHERE agent_id=$1 AND revision=$2 AND sent FOR UPDATE`,args);
    if(!draft)fail('Обновите сохранённый маршрут',409);
    const {plan,quote}=await pricePlan(db,{...draft.plan,markupPercent,commissionPercent});
    if(!quote.agentPerPerson||quote.errors.length||quote.total!==draft.quote.total||
      !isDeepStrictEqual(quote.items,draft.quote.items)||
      !isDeepStrictEqual(quote.admissions,draft.quote.admissions||[])||!isDeepStrictEqual(quote,body.quote))
      fail('Стоимость или состав услуг изменились. Обновите расчёт.',409);
    const {rows:[row]}=await db.query(`SELECT d.id,d.project_id,t.service_id
      FROM tour_test_publications t JOIN author_tour_departures d ON d.id=t.departure_id
      JOIN services s ON s.id=t.service_id
      WHERE t.agent_id=$1 AND t.revision=$2 AND d.owner_provider_id=$1 AND d.id::text=$3
        AND d.rehearsal_buyers IS NOT NULL AND d.rehearsal_until>now() AND d.active
        AND d.currency='UZS' AND d.uzs_rate=1 AND d.capacity=$4 AND d.unit_uzs=$5
        AND COALESCE((d.snapshot->>'agent_uzs')::numeric,d.unit_uzs)=$6
        AND s.provider_id=$1 AND s.status='draft' AND s.moderation_status='draft' AND s.deleted_at IS NULL
      FOR UPDATE OF d,t,s`,[...args,departure,plan.pax,draft.quote.salePerPerson,previous]);
    if(!row)fail('Тариф уже изменён или заезд недоступен. Обновите страницу.',409);
    const price=quote.salePerPerson;
    const project=await db.query(`UPDATE author_tour_projects SET
      publication_snapshot=publication_snapshot||$3::jsonb,revision=revision+1,published_revision=published_revision+1
      WHERE id=$1 AND marketplace_service_id=$2 AND owner_provider_id=$4 AND revision=$5 AND published_revision=$5`,
      [row.project_id,row.service_id,{price},member.id,revision]);
    if(!project.rowCount)fail('Проверьте версию опубликованного тура',409);
    await db.query('UPDATE services SET price=$2,updated_at=now() WHERE id=$1',[row.service_id,price]);
    await db.query(`UPDATE author_tour_departures SET unit_price=$2,unit_uzs=$2,snapshot=snapshot||$3::jsonb
      WHERE id=$1`,[row.id,price,{price,agent_price:quote.agentPerPerson,agent_uzs:quote.agentPerPerson}]);
    await db.query(`UPDATE tour_test_drafts SET revision=revision+1,plan=$3,quote=$4,updated_at=now()
      WHERE agent_id=$1 AND revision=$2`,[...args,plan,quote]);
    await db.query('UPDATE tour_test_requests SET revision=revision+1 WHERE agent_id=$1 AND revision=$2',args);
    await db.query('UPDATE tour_test_publications SET revision=revision+1 WHERE agent_id=$1 AND revision=$2',args);
    await db.query('COMMIT');
    return {plan,quote,revision:revision+1,sent:true};
  }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release()}
}
module.exports={publish,testDepartures,reprice};
