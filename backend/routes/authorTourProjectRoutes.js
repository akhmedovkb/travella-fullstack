const express = require('express');
const {randomUUID} = require('crypto');
const fs = require('fs');
const path = require('path');
const {normalizeProject,normalizeQuote,calculateProject,supplierView,line,fail,isoDate} = require('../utils/authorTourProject');

function createAuthorTourRouter({pool, authenticate}) {
  const router=express.Router();
  let schema;
  function ensure() {
    if (!schema) schema=pool.query(fs.readFileSync(path.join(__dirname,'../migrations/20261130_author_tour_projects.sql'),'utf8')).catch(e=>{schema=null;throw e;});
    return schema;
  }
  router.use(authenticate);
  router.use(async(req,res,next)=>{
    if (req.user?.role!=='provider' || !Number.isSafeInteger(Number(req.user.id))) return res.status(403).json({message:'Provider account required'});
    try {await ensure();next();}catch(e){next(e);}
  });
  const run = fn => async(req,res,next)=>{try {await fn(req,res);}catch(e){next(e);}};
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  router.param('id',(req,res,next,id)=>uuid.test(id)?next():res.status(400).json({message:'Invalid project ID'}));
  router.param('requestId',(req,res,next,id)=>uuid.test(id)?next():res.status(400).json({message:'Invalid request ID'}));
  const tx = async fn => {const c=await pool.connect();try{await c.query('BEGIN');const v=await fn(c);await c.query('COMMIT');return v;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}};
  async function owned(db,id,uid,lock=false) {
    const r=await db.query(`SELECT * FROM author_tour_projects WHERE id=$1 AND owner_provider_id=$2 ${lock?'FOR UPDATE':''}`,[id,uid]);
    if(!r.rows[0]) {const e=new Error('Project not found');e.status=404;throw e;}return r.rows[0];
  }
  const rowsFor = async(db,id)=>(await db.query(`SELECT r.*,COALESCE(r.external_supplier_name,p.name) AS supplier_name FROM author_tour_requests r JOIN providers p ON p.id=r.supplier_provider_id WHERE project_id=$1 ORDER BY day_number,period,component_key,created_at`,[id])).rows;
  const bump = (db,id)=>db.query('UPDATE author_tour_projects SET revision=revision+1,updated_at=NOW() WHERE id=$1',[id]);

  router.get('/for-service/:serviceId',run(async(req,res)=>{
    if(!/^\d+$/.test(req.params.serviceId))fail('Invalid service ID');
    const s=await pool.query("SELECT id FROM services WHERE id=$1 AND provider_id=$2 AND category='author_tour' AND deleted_at IS NULL",[req.params.serviceId,req.user.id]);
    if(!s.rowCount)return res.status(404).json({message:'Author tour not found'});
    const p=await pool.query('SELECT id FROM author_tour_projects WHERE marketplace_service_id=$1 AND owner_provider_id=$2',[req.params.serviceId,req.user.id]);res.json(p.rows[0]||null);
  }));
  router.post('/for-service/:serviceId',run(async(req,res)=>{
    if(!/^\d+$/.test(req.params.serviceId))fail('Invalid service ID');
    const result=await tx(async db=>{
      const service=(await db.query("SELECT * FROM services WHERE id=$1 AND provider_id=$2 AND category='author_tour' AND deleted_at IS NULL FOR UPDATE",[req.params.serviceId,req.user.id])).rows[0];
      if(!service){const e=Error('Author tour not found');e.status=404;throw e;}
      const existing=(await db.query('SELECT id FROM author_tour_projects WHERE marketplace_service_id=$1 AND owner_provider_id=$2',[service.id,req.user.id])).rows[0];if(existing){if(req.body.project_id&&req.body.project_id!==existing.id)fail('This tour already has another calculation');return existing;}
      if(req.body.project_id){
        if(!uuid.test(req.body.project_id))fail('Invalid project ID');
        const p=await owned(db,req.body.project_id,req.user.id,true);
        if(p.marketplace_service_id&&Number(p.marketplace_service_id)!==Number(service.id))fail('Project already belongs to another tour');
        await db.query('UPDATE author_tour_projects SET marketplace_service_id=$2 WHERE id=$1',[p.id,service.id]);return {id:p.id};
      }
      const p=normalizeProject(req.body),id=randomUUID();
      await db.query(`INSERT INTO author_tour_projects(id,owner_provider_id,title,country,currency,pax,days,included,excluded,images,own_cost,reserve_cost,markup_type,markup_value,marketplace_service_id)
        VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10::jsonb,$11,$12,$13,$14,$15)`,[id,req.user.id,p.title,p.country,p.currency,p.pax,JSON.stringify(p.days),p.included,p.excluded,JSON.stringify(p.images),p.own_cost,p.reserve_cost,p.markup_type,p.markup_value,service.id]);return {id};
    });res.status(201).json(result);
  }));

  router.get('/catalog',run(async(req,res)=>{
    const r=await pool.query(`SELECT p.id,p.published_revision,p.publication_snapshot,s.id AS service_id,pr.name AS author
      FROM author_tour_projects p JOIN services s ON s.id=p.marketplace_service_id JOIN providers pr ON pr.id=p.owner_provider_id
      WHERE s.deleted_at IS NULL AND lower(s.status) IN ('published','active','approved')
      AND lower(s.moderation_status) IN ('approved','published','active')
      AND p.publication_snapshot->>'valid_until' >= CURRENT_DATE::text
      ORDER BY p.updated_at DESC LIMIT 100`);
    res.json(r.rows.map(x=>({id:x.id,revision:x.published_revision,service_id:x.service_id,author:x.author,...x.publication_snapshot})));
  }));
  router.get('/inbox',run(async(req,res)=>{
    const r=await pool.query(`SELECT r.*,p.title AS project_title,p.currency,p.pax,owner.name AS organizer_name,
      p.days->(r.day_number-1)->>'city' AS city,
      p.days->(r.day_number-1)->>(CASE WHEN r.period='day' THEN 'daytime' ELSE 'evening' END) AS program FROM author_tour_requests r
      JOIN author_tour_projects p ON p.id=r.project_id JOIN providers owner ON owner.id=p.owner_provider_id
      WHERE r.supplier_provider_id=$1 AND NOT r.entered_by_owner ORDER BY r.updated_at DESC`,[req.user.id]);
    res.json(r.rows.map(supplierView));
  }));
  router.get('/suppliers',run(async(req,res)=>{
    const q=line(req.query.q,100);if(q.length<2)return res.json([]);
    const r=await pool.query(`SELECT id,name,type FROM providers WHERE id<>$1 AND name ILIKE $2 ORDER BY name LIMIT 20`,[req.user.id,`%${q}%`]);res.json(r.rows);
  }));
  router.get('/',run(async(req,res)=>{
    const r=await pool.query(`SELECT id,title,country,currency,pax,revision,published_revision,marketplace_service_id,updated_at FROM author_tour_projects WHERE owner_provider_id=$1 ORDER BY updated_at DESC`,[req.user.id]);res.json(r.rows);
  }));
  router.post('/',run(async(req,res)=>{
    const p=normalizeProject(req.body),id=randomUUID();
    const r=await pool.query(`INSERT INTO author_tour_projects(id,owner_provider_id,title,country,currency,pax,days,included,excluded,images,own_cost,reserve_cost,markup_type,markup_value)
      VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10::jsonb,$11,$12,$13,$14) RETURNING *`,
      [id,req.user.id,p.title,p.country,p.currency,p.pax,JSON.stringify(p.days),p.included,p.excluded,JSON.stringify(p.images),p.own_cost,p.reserve_cost,p.markup_type,p.markup_value]);res.status(201).json(r.rows[0]);
  }));
  router.get('/:id',run(async(req,res)=>{
    const p=await owned(pool,req.params.id,req.user.id),requests=await rowsFor(pool,p.id);
    res.json({...p,requests,calculation:calculateProject(p,requests)});
  }));
  router.patch('/:id',run(async(req,res)=>{
    const result=await tx(async db=>{
      const current=await owned(db,req.params.id,req.user.id,true),p=normalizeProject({...current,...req.body});
      if(Number(req.body.revision)!==current.revision){const e=new Error('Project changed. Reload before saving.');e.status=409;throw e;}
      const requests=await rowsFor(db,current.id);
      if(requests.some(r=>r.day_number>p.days.length))fail('Remove affected supplier requests before removing itinerary days');
      const invalidate=current.pax!==p.pax||current.currency!==p.currency||current.country!==p.country||current.included!==p.included||current.excluded!==p.excluded||JSON.stringify(current.days)!==JSON.stringify(p.days);
      if(invalidate) await db.query(`UPDATE author_tour_requests SET confirmed=FALSE,selected=FALSE,status='requested',brief_revision=brief_revision+1,updated_at=NOW() WHERE project_id=$1`,[current.id]);
      const r=await db.query(`UPDATE author_tour_projects SET title=$3,country=$4,currency=$5,pax=$6,days=$7::jsonb,included=$8,excluded=$9,images=$10::jsonb,own_cost=$11,reserve_cost=$12,markup_type=$13,markup_value=$14,revision=revision+1,updated_at=NOW() WHERE id=$1 AND owner_provider_id=$2 RETURNING *`,
        [current.id,req.user.id,p.title,p.country,p.currency,p.pax,JSON.stringify(p.days),p.included,p.excluded,JSON.stringify(p.images),p.own_cost,p.reserve_cost,p.markup_type,p.markup_value]);return r.rows[0];
    });res.json(result);
  }));
  router.post('/:id/manual-quote',run(async(req,res)=>{
    const q=normalizeQuote({...req.body,status:'quoted',confirmed:true});
    if(req.body.confirmed!==true)fail('Confirm that this quote was received from the supplier');
    const name=line(req.body.supplier_name,180),key=line(req.body.component_key,100),title=line(req.body.title,180),day=Number(req.body.day_number);
    if(!name||!key||!title||q.terms.length<10)fail('Supplier, service, source and conditions required');
    const r=await tx(async db=>{const p=await owned(db,req.params.id,req.user.id,true);
      if(Number(req.body.revision)!==p.revision||req.body.currency!==p.currency){const e=Error('Project changed. Reload before entering a supplier price.');e.status=409;throw e;}
      if(!Number.isInteger(day)||day<1||day>p.days.length||!['day','evening'].includes(req.body.period))fail('Valid itinerary day and period required');
      const r=await db.query(`INSERT INTO author_tour_requests(id,project_id,supplier_provider_id,component_key,title,brief,day_number,period,status,net_price,price_basis,terms,valid_until,confirmed,entered_by_owner,external_supplier_name)
        VALUES($1,$2,$3,$4,$5,'Entered from supplier quotation',$6,$7,'quoted',$8,$9,$10,$11,TRUE,TRUE,$12) RETURNING *`,[randomUUID(),p.id,req.user.id,key,title,day,req.body.period,q.net_price,q.price_basis,q.terms,q.valid_until,name]);await bump(db,p.id);return r.rows[0];});res.status(201).json(r);
  }));
  router.post('/:id/requests',run(async(req,res)=>{
    const result=await tx(async db=>{
      const p=await owned(db,req.params.id,req.user.id,true),b=req.body;
      const supplier=Number(b.supplier_provider_id),day=Number(b.day_number);
      const key=line(b.component_key,100),title=line(b.title,180);
      if(!Number.isSafeInteger(supplier)||supplier<=0)fail('Valid supplier ID is required');
      if(!key||!title||!Number.isInteger(day)||day<1||day>p.days.length||!['day','evening'].includes(b.period))fail('Service, itinerary day and period are required');
      if(supplier===Number(req.user.id))fail('Use own costs for organiser services');
      const exists=await db.query('SELECT id FROM providers WHERE id=$1',[supplier]);if(!exists.rowCount)fail('Supplier not found');
      const r=await db.query(`INSERT INTO author_tour_requests(id,project_id,supplier_provider_id,component_key,title,brief,day_number,period) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[randomUUID(),p.id,supplier,key,title,line(b.brief,5000),day,b.period]);
      await bump(db,p.id);return r.rows[0];
    });res.status(201).json(result);
  }));
  router.patch('/:id/requests/:requestId/quote',run(async(req,res)=>{
    const quote=normalizeQuote(req.body);
    const result=await tx(async db=>{
      // All mutations lock the project first, so publication cannot race with a supplier response.
      const p=(await db.query('SELECT * FROM author_tour_projects WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
      if(!p){const e=new Error('Request not found');e.status=404;throw e;}
      const before=(await db.query('SELECT brief_revision FROM author_tour_requests WHERE id=$1 AND project_id=$2 AND supplier_provider_id=$3',[req.params.requestId,p.id,req.user.id])).rows[0];
      if(!before){const e=new Error('Request not found');e.status=404;throw e;}
      if(Number(req.body.brief_revision)!==before.brief_revision || req.body.currency!==p.currency){const e=new Error('The brief changed. Reload the request before responding.');e.status=409;throw e;}
      const r=await db.query(`UPDATE author_tour_requests SET status=$4,net_price=$5,price_basis=$6,terms=$7,valid_until=$8,confirmed=$9,selected=FALSE,updated_at=NOW()
        WHERE id=$1 AND project_id=$2 AND supplier_provider_id=$3 RETURNING *`,[req.params.requestId,p.id,req.user.id,quote.status,quote.net_price,quote.price_basis,quote.terms,quote.valid_until,quote.confirmed]);
      if(!r.rowCount){const e=new Error('Request not found');e.status=404;throw e;}
      await bump(db,p.id);return supplierView(r.rows[0]);
    });res.json(result);
  }));
  router.post('/:id/requests/:requestId/select',run(async(req,res)=>{
    await tx(async db=>{
      const p=await owned(db,req.params.id,req.user.id,true);
      const r=(await db.query('SELECT * FROM author_tour_requests WHERE id=$1 AND project_id=$2',[req.params.requestId,p.id])).rows[0];
      if(!r||r.status!=='quoted'||!r.confirmed||!r.valid_until||isoDate(r.valid_until)<new Date().toISOString().slice(0,10))fail('Select a confirmed, unexpired quote');
      await db.query('UPDATE author_tour_requests SET selected=FALSE WHERE project_id=$1 AND component_key=$2',[p.id,r.component_key]);
      await db.query('UPDATE author_tour_requests SET selected=TRUE WHERE id=$1',[r.id]);await bump(db,p.id);
    });res.json({ok:true});
  }));
  router.delete('/:id/requests/:requestId',run(async(req,res)=>{
    await tx(async db=>{const p=await owned(db,req.params.id,req.user.id,true);await db.query('DELETE FROM author_tour_requests WHERE id=$1 AND project_id=$2',[req.params.requestId,p.id]);await bump(db,p.id);});res.json({ok:true});
  }));
  router.post('/:id/marketplace-draft',run(async(req,res)=>{
    const result=await tx(async db=>{
      const p=await owned(db,req.params.id,req.user.id,true),requests=await rowsFor(db,p.id),calc=calculateProject(p,requests);
      if(!calc.ready)fail('Complete the itinerary and select a confirmed, valid quote for each service');
      if(!p.images.length)fail('Add at least one image before preparing the marketplace card');
      // Snapshot is immutable until organiser explicitly prepares a new draft. Never expose component costs.
      const validity=requests.filter(r=>r.selected).map(r=>isoDate(r.valid_until)).sort()[0];
      const snapshot={title:p.title,country:p.country,currency:p.currency,pax:p.pax,days:p.days,images:p.images,included:p.included,excluded:p.excluded,price:calc.per_person,price_basis:'person',valid_until:validity};
      const program=p.days.map((d,i)=>`Day ${i+1}: ${d.city}\nDaytime: ${d.daytime}\nEvening: ${d.evening}`).join('\n\n');
      const oldDetails=p.marketplace_service_id?(await db.query('SELECT details FROM services WHERE id=$1 AND provider_id=$2',[p.marketplace_service_id,req.user.id])).rows[0]?.details:{};
      const details={...oldDetails,...(req.body.card_details&&typeof req.body.card_details==='object'?req.body.card_details:{}),authorProjectId:p.id,authorProjectRevision:p.revision,program,programDaysText:program,programDays:p.days.map((d,i)=>({day:i+1,location:d.city,items:[d.daytime,d.evening].filter(Boolean)})),
        directionCountry:p.country,directionFrom:p.days[0].city,directionTo:p.days[p.days.length-1].city,flexibleDates:req.body.card_details?.flexibleDates??oldDetails?.flexibleDates??true,durationDays:p.days.length,pax:p.pax,currency:p.currency,expire_at:`${validity}T23:59:59Z`,
        // Marketplace NET is the organiser's supplier-facing selling tariff, not its private component costs.
        netPrice:calc.per_person,grossPrice:calc.per_person,price:calc.per_person,priceBasis:'person',includedText:p.included,notIncludedText:p.excluded};
      let serviceId=p.marketplace_service_id;
      if(serviceId){
        const updated=await db.query(`UPDATE services SET title=$3,description=$4,images=$5::jsonb,details=$6::jsonb,status='draft',moderation_status='draft',submitted_at=NULL,updated_at=NOW() WHERE id=$1 AND provider_id=$2 AND deleted_at IS NULL RETURNING id`,[serviceId,req.user.id,p.title,program,JSON.stringify(p.images),JSON.stringify(details)]);
        if(!updated.rowCount)fail('Marketplace card unavailable');
      }else{
        const r=await db.query(`INSERT INTO services(provider_id,title,description,price,category,images,availability,details,status,moderation_status,submitted_at,updated_at) VALUES($1,$2,$3,NULL,'author_tour',$4::jsonb,'[]'::jsonb,$5::jsonb,'draft','draft',NULL,NOW()) RETURNING id`,[req.user.id,p.title,program,JSON.stringify(p.images),JSON.stringify(details)]);serviceId=r.rows[0].id;
      }
      await db.query(`UPDATE author_tour_projects SET marketplace_service_id=$2,publication_snapshot=$3::jsonb,published_revision=revision WHERE id=$1`,[p.id,serviceId,JSON.stringify(snapshot)]);
      return {service_id:serviceId,status:'draft',revision:p.revision};
    });res.json(result);
  }));
  router.use((e,req,res,next)=>{if(res.headersSent)return next(e);res.status(e.status|| (e.code==='23505'?409:500)).json({message:e.status?e.message:e.code==='23505'?'This supplier already has a request for this service':'Unable to update author tour project'});});
  return router;
}
module.exports={createAuthorTourRouter};
