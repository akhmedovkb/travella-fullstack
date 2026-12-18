const express = require('express');
const {publish,testDepartures,reprice}=require('../services/tourTestPublication');
const {isDeepStrictEqual} = require('node:util');
const {catalogue,entrySites,publicOffer,forBuilder,calculate,fail}=require('../services/tourTestMode');

async function pricePlan(db,plan){
  const withTickets=Array.isArray(plan?.days)&&plan.days.some(day=>day?.siteIds?.length);
  return calculate(await catalogue(db),plan,withTickets?await entrySites(db):[]);
}

// A separate namespace, storage and inbox. No writes to bookings, allotment,
// billing, notification queues or live tour packages.
module.exports = function createRouter(pool,auth) {
  const router=express.Router();
  const wrap=handler=>(req,res,next)=>Promise.resolve(handler(req,res,next)).catch(next);
  router.use((req,res,next)=>{res.set('Cache-Control','private, no-store');next();},auth,wrap(async(req,res,next)=>{
    const {id,role,email}=req.user;
    if(!['provider','client'].includes(role)||!email) fail('Нет доступа',403);
    const {rows:[member]}=await pool.query(`
      SELECT m.supplier_type FROM tour_test_members m
      WHERE kind=$1 AND account_id=$2 AND email=lower($3)
        AND ((kind='client' AND EXISTS(SELECT FROM clients WHERE id=m.account_id AND lower(email)=m.email))
         OR (kind='provider' AND EXISTS(SELECT FROM providers WHERE id=m.account_id AND lower(email)=m.email AND type=m.supplier_type)))`,
      [role,id,email]);
    if(!member) fail('Нет доступа',403);
    req.member={id:Number(id),role:member.supplier_type||'client'};
    next();
  }));
  const agent=(req,res,next)=>req.member.role==='agent'?next():res.status(403).json({message:'Только для тестового турагента'});
  router.get('/',wrap(async(req,res)=>{
    const {id,role}=req.member;
    const offers=await catalogue(pool);
    const {rows:[draft]}=role==='agent'?await pool.query(
      'SELECT revision,plan,quote,sent FROM tour_test_drafts WHERE agent_id=$1',[id]):{rows:[]};
    const inbox=role==='client'?[]:(await pool.query(`
      SELECT r.agent_id,r.revision,r.items,r.confirmed,d.plan->'pax' AS pax
      FROM tour_test_requests r JOIN tour_test_drafts d USING(agent_id,revision)
      WHERE r.supplier_id=$1 AND d.sent ORDER BY r.agent_id`,[id])).rows;
    const replies=draft?.sent?(await pool.query(
      'SELECT supplier_id,confirmed FROM tour_test_requests WHERE agent_id=$1 AND revision=$2 ORDER BY supplier_id',
      [id,draft.revision])).rows:[];
    const sites=role==='agent'?await entrySites(pool):[];
    const tours=await testDepartures(pool,req.member,req.user);
    res.json({member:req.member,tours,sites,marketplace:offers.filter(o=>o.source==='mp').map(publicOffer),
      builder:offers.filter(forBuilder).map(publicOffer),draft,inbox,replies});
  }));
  router.post('/publish',agent,wrap(async(req,res)=>{
    res.json(await publish(pool,req.member,req.body.revision,pricePlan));
  }));
  router.post('/reprice',agent,wrap(async(req,res)=>{
    res.json(await reprice(pool,req.member,req.body,pricePlan));
  }));
  // Change only the B2B settlement for future bookings on an owned rehearsal.
  // One atomic write shares the departure row lock with checkout.
  router.post('/commission',agent,wrap(async(req,res)=>{
    const {departure,commission,previous}=req.body;
    if(typeof departure!=='string'||!/^[-a-f0-9]{36}$/i.test(departure)||
       !Number.isSafeInteger(commission)||commission<0||!Number.isSafeInteger(previous)||previous<=0)
      fail('Проверьте сумму комиссии в сумах');
    const result=await pool.query(`
      UPDATE author_tour_departures d SET snapshot=d.snapshot||jsonb_build_object(
        'agent_uzs',d.unit_uzs-$3::numeric,'agent_price',d.unit_uzs-$3::numeric)
      FROM tour_test_publications t
      WHERE d.id=t.departure_id AND t.agent_id=$1 AND d.owner_provider_id=$1
        AND NOT EXISTS(SELECT 1 FROM tour_test_drafts td WHERE td.agent_id=$1 AND td.plan ? 'commissionPercent')
        AND d.id::text=$2 AND d.rehearsal_buyers IS NOT NULL AND d.rehearsal_until>NOW()
        AND d.active AND d.currency='UZS' AND d.uzs_rate=1 AND d.unit_uzs>$3::numeric
        AND COALESCE((d.snapshot->>'agent_uzs')::numeric,d.unit_uzs)=$4
      RETURNING d.unit_uzs-$3::numeric AS agent_uzs`,[req.member.id,departure,commission,previous]);
    if(!result.rowCount)fail('Заезд недоступен или тариф изменился. Обновите страницу и проверьте комиссию.',409);
    res.json({agent_uzs:Number(result.rows[0].agent_uzs)});
  }));
  router.post('/quote',agent,wrap(async(req,res)=>{
    res.json((await pricePlan(pool,req.body)).quote);
  }));
  router.post('/draft',agent,wrap(async(req,res)=>{
    const {plan,quote}=await pricePlan(pool,req.body.plan);
    if(quote.errors.length) fail(quote.errors[0]);
    if(!isDeepStrictEqual(quote,req.body.quote)) fail('Изменились цены или условия. Обновите расчёт.',409);
    const {revision}=req.body;
    if(!Number.isSafeInteger(revision)||revision<0) fail('Проверьте версию');
    const values=[req.member.id,plan,quote];
    const saved=revision===0
      ? await pool.query(`INSERT INTO tour_test_drafts(agent_id,revision,plan,quote)
          VALUES($1,1,$2,$3) ON CONFLICT DO NOTHING RETURNING revision`,values)
      // Moving only private expenses or the selling price must not create
      // new supplier requests or invalidate unchanged confirmations.
      : await pool.query(`WITH saved AS (
          UPDATE tour_test_drafts SET plan=$2,quote=$3,revision=revision+1,updated_at=now(),
            sent=sent AND quote->'items'=$3::jsonb->'items'
              AND plan->'pax'=$2::jsonb->'pax' AND plan->'language'=$2::jsonb->'language'
          WHERE agent_id=$1 AND revision=$4 RETURNING agent_id,revision,sent
        ), carried AS (
          UPDATE tour_test_requests r SET revision=saved.revision FROM saved
          WHERE saved.sent AND r.agent_id=saved.agent_id AND r.revision=$4
        ) SELECT revision,sent FROM saved`,[...values,revision]);
    if(!saved.rowCount) fail('Этот маршрут уже изменён. Обновите страницу.',409);
    res.json({sent:false,...saved.rows[0],plan,quote});
  }));
  router.post('/send',agent,wrap(async(req,res)=>{
    const db=await pool.connect();
    try {
      await db.query('BEGIN');
      const args=[req.member.id,req.body.revision];
      const {rows:[draft]}=await db.query(
        'SELECT * FROM tour_test_drafts WHERE agent_id=$1 AND revision=$2 FOR UPDATE',args);
      if(!draft) fail('Сохраните актуальную версию маршрута',409);
      if(!draft.sent) {
        const {quote}=await pricePlan(db,draft.plan);
        if(!isDeepStrictEqual(quote,draft.quote)) fail('Тарифы изменились, повторите расчёт',409);
        await db.query(`INSERT INTO tour_test_requests(agent_id,revision,supplier_id,items)
          SELECT agent_id,revision,(item->>'supplierId')::bigint,jsonb_agg(item ORDER BY n)
          FROM tour_test_drafts, jsonb_array_elements(quote->'items') WITH ORDINALITY AS x(item,n)
          WHERE agent_id=$1 AND revision=$2 GROUP BY agent_id,revision,(item->>'supplierId')::bigint`,args);
        await db.query('UPDATE tour_test_drafts SET sent=true WHERE agent_id=$1 AND revision=$2',args);
      }
      await db.query('COMMIT');
      res.json({sent:true});
    } catch(e) {await db.query('ROLLBACK');throw e;} finally {db.release();}
  }));
  router.post('/confirm',wrap(async(req,res)=>{
    if(req.member.role==='client') fail('Нет доступа',403);
    const r=await pool.query(`UPDATE tour_test_requests r SET confirmed=true FROM tour_test_drafts d
      WHERE d.agent_id=r.agent_id AND d.revision=r.revision AND d.sent
        AND r.agent_id=$1 AND r.revision=$2 AND r.supplier_id=$3`,
      [req.body.agentId,req.body.revision,req.member.id]);
    if(!r.rowCount) fail('Заявка не найдена',404);
    res.json({confirmed:true});
  }));
  router.use((err,req,res,next)=>{
    if(!err.publicStatus) console.error('tour test mode',err.message);
    res.status(err.publicStatus||500).json({message:err.publicStatus?err.message:'Ошибка тестового режима'});
  });
  return router;
};
