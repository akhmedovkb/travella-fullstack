const { published, versionSql, saveServiceRevision } = require('../utils/serviceRevisions');
const {requirementFor,supplierMatches,loadSuppliers,searchSuppliers}=require('../utils/authorTourSupplierMatching');
const {recordContent}=require('../utils/authorTourContentHistory');
const {validKey:validContentKey}=require('../ai/authorTourTranslation');
const {createAuthorTourTranslator}=require('../ai/authorTourTranslation');
const express = require('express');
const {randomUUID} = require('crypto');
const fs = require('fs');
const path = require('path');
const {normalizeProject,normalizeComponentItems,normalizeQuote,calculateProject,supplierView,line,fail,isoDate,money} = require('../utils/authorTourProject');
const {buildRequestPlan,stable,sourceContext}=require('../utils/authorTourRequestPlan');

function createAuthorTourRouter({pool, authenticate, translate=createAuthorTourTranslator()}) {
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
  const organizer = require('../utils/authorTourAccess').requireTourAgent(pool);
  // The calculation, sourcing and card-linking endpoints can also create projects.
  router.post(['/', '/calculation', '/sourcing-requests', '/for-service/:serviceId',
    '/:id/marketplace-draft','/:id/costing-mode','/:id/component-items','/:id/component-items/remove',
    '/:id/manual-quote','/:id/requests','/:id/requests/:requestId/select'], organizer);
  router.patch('/:id', organizer);
  router.delete('/:id/requests/:requestId', organizer);
  const run = fn => async(req,res,next)=>{try {await fn(req,res);}catch(e){next(e);}};
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  router.param('id',(req,res,next,id)=>(uuid.test(id)||(id==='programme-preview'&&req.method==='POST'&&/^\/programme-preview\/(?:hotel|service)-offers$/.test(req.path)))?next():res.status(400).json({message:'Invalid project ID'}));
  router.param('requestId',(req,res,next,id)=>uuid.test(id)?next():res.status(400).json({message:'Invalid request ID'}));
  const tx = async fn => {const c=await pool.connect();try{await c.query('BEGIN');const v=await fn(c);await c.query('COMMIT');return v;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}};
  async function owned(db,id,uid,lock=false,compact=false) {
    const columns=compact?"id,owner_provider_id,title,country,currency,pax,days,included,excluded,launch_options,own_cost,reserve_cost,markup_type,markup_value,commission_pct,revision,marketplace_service_id,published_revision,created_at,updated_at,sourcing_context,draft_state,component_items,'[]'::jsonb AS images,true AS images_in_service,(publication_snapshot-'images') AS publication_snapshot":"*";
    const r=await db.query(`SELECT ${columns} FROM author_tour_projects WHERE id=$1 AND owner_provider_id=$2 ${lock?'FOR UPDATE':''}`,[id,uid]);
    if(!r.rows[0]) {const e=new Error('Project not found');e.status=404;throw e;}return r.rows[0];
  }
  const rowsFor = async(db,id)=>(await db.query(`SELECT r.*,COALESCE(r.external_supplier_name,p.name) AS supplier_name FROM author_tour_requests r JOIN providers p ON p.id=r.supplier_provider_id WHERE project_id=$1 ORDER BY day_number,period,component_key,created_at`,[id])).rows;
  const bump = (db,id)=>db.query('UPDATE author_tour_projects SET revision=revision+1,updated_at=NOW() WHERE id=$1',[id]);
  const packageQuote=rows=>rows.find(r=>r.component_key==='__supplier_package_net__'||r.request_context?.kind==='package')||((rows.filter(r=>r.cost_included!==false).length===1&&rows.find(r=>r.cost_included!==false)?.entered_by_owner&&rows.find(r=>r.cost_included!==false)?.request_context?.source!=='tour_elements')?rows.find(r=>r.cost_included!==false):null);

  async function notifyRequest(db,id){await db.query(`INSERT INTO author_tour_notifications(recipient_provider_id,project_id,request_id,kind,event_key,title) SELECT supplier_provider_id,project_id,id,'request','request:'||id::text||':'||brief_revision::text,title FROM author_tour_requests WHERE id=$1 ON CONFLICT(event_key) DO NOTHING`,[id]);}
  router.get('/notifications',run(async(req,res)=>{await require('../utils/tourLaunch').reminders(pool,req.user.id);const rows=(await pool.query('SELECT n.id,n.project_id,n.request_id,n.kind,n.title,n.created_at,n.read_at,p.marketplace_service_id AS service_id FROM author_tour_notifications n JOIN author_tour_projects p ON p.id=n.project_id WHERE n.recipient_provider_id=$1 ORDER BY n.id DESC LIMIT 50',[req.user.id])).rows;const unread=Number((await pool.query('SELECT COUNT(*) AS n FROM author_tour_notifications WHERE recipient_provider_id=$1 AND read_at IS NULL',[req.user.id])).rows[0].n);res.json({items:rows,unread});}));
  router.post('/notifications/read-all',run(async(req,res)=>{await pool.query('UPDATE author_tour_notifications SET read_at=NOW() WHERE recipient_provider_id=$1 AND read_at IS NULL',[req.user.id]);res.json({ok:true});}));
  router.post('/notifications/:notificationId/read',run(async(req,res)=>{if(!/^\d+$/.test(req.params.notificationId))fail('Invalid notification');await pool.query('UPDATE author_tour_notifications SET read_at=COALESCE(read_at,NOW()) WHERE id=$1 AND recipient_provider_id=$2',[req.params.notificationId,req.user.id]);res.json({ok:true});}));
  router.post('/translate',run(async(req,res)=>{res.json(await translate(req.body,req.user.id));}));
  router.post('/supplier-matches',run(async(req,res)=>{
    const project=normalizeProject({...req.body.project,title:req.body.project?.title||'Авторский тур',images:[]}),details=req.body.card_details||{},keys=req.body.keys;
    if(!Array.isArray(keys)||!keys.length||keys.length>80)return res.json([]);
    const plan=buildRequestPlan(project,details),items=keys.map(key=>plan.find(item=>item.key===key));if(items.some(x=>!x))fail('Invalid tour service');
    const requirements=items.map(item=>requirementFor(item,project,details));
    if(req.body.provider_id){const candidate=(await loadSuppliers(pool,[Number(req.body.provider_id)])).find(x=>Number(x.id)!==Number(req.user.id));return res.json(candidate&&requirements.every(r=>supplierMatches(candidate,r))?[{id:candidate.id,name:candidate.name,type:candidate.type}]:[]);}
    res.json(await searchSuppliers(pool,req.user.id,req.body.q,requirements));
  }));
  router.post('/request-plan',run(async(req,res)=>{
    const p=normalizeProject({...req.body.project,title:req.body.project?.title||'Авторский тур',images:[]});
    if(req.body.project_id){if(!uuid.test(req.body.project_id))fail('Invalid project ID');p.component_items=(await owned(pool,req.body.project_id,req.user.id)).component_items||[];}
    res.json(buildRequestPlan(p,req.body.card_details||{}));
  }));
  router.post('/sourcing-requests',run(async(req,res)=>{
    const p=normalizeProject(req.body.project),id=req.body.project_id,assignments=req.body.assignments;
    if(!uuid.test(id||''))fail('Invalid project ID');
    if(!Array.isArray(assignments)||!assignments.length||assignments.length>80)fail('Выберите позиции и поставщиков для запросов (до 80 за один раз)');
    const plan=buildRequestPlan(p,req.body.card_details||{}),byKey=new Map(plan.map(x=>[x.key,x]));
    const checked=assignments.map(a=>{
      const item=byKey.get(a.key),supplier=Number(a.supplier_provider_id);
      if(!item||item.needs_program)fail('Заполните город и программу для выбранных услуг');
      if(!Number.isSafeInteger(supplier)||supplier<=0||supplier===Number(req.user.id))fail('Выберите внешнего поставщика для каждой позиции');
      const note=line(a.note,2000);
      return {item,supplier,context:{...item.context,organizer_note:note},brief:[item.brief,note&&`Уточнение организатора: ${note}`].filter(Boolean).join('\n\n')};
    });
    if(new Set(checked.map(x=>`${x.item.key}:${x.supplier}`)).size!==checked.length)fail('Одинаковый запрос одному поставщику выбран дважды');
    const result=await tx(async db=>{
      let current=(await db.query('SELECT * FROM author_tour_projects WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if(current&&Number(current.owner_provider_id)!==Number(req.user.id)){const e=Error('Project not found');e.status=404;throw e;}
      if(current&&stable(p.component_items)!==stable(current.component_items||[]))fail('Tour positions changed. Reload before requesting quotations');
      if(Number(req.body.revision)!==(current?.revision||0)){const e=Error('Данные тура изменились. Обновите расчёт перед созданием запросов.');e.status=409;throw e;}
      let serviceId=current?.marketplace_service_id||req.body.service_id||null;
      if(serviceId){
        if(!/^\d+$/.test(String(serviceId)))fail('Invalid service ID');
        const s=(await db.query("SELECT id FROM services WHERE id=$1 AND provider_id=$2 AND category='author_tour' AND deleted_at IS NULL FOR UPDATE",[serviceId,req.user.id])).rows[0];if(!s){const e=Error('Tour not found');e.status=404;throw e;}
        const linked=(await db.query('SELECT id FROM author_tour_projects WHERE marketplace_service_id=$1 AND owner_provider_id=$2',[serviceId,req.user.id])).rows[0];if(linked&&linked.id!==id)fail('У этой карточки уже есть другой расчёт');
      }
      const suppliers=await loadSuppliers(db,[...new Set(checked.map(x=>x.supplier))]);
      for(const assignment of checked){const supplier=suppliers.find(x=>Number(x.id)===assignment.supplier);if(!supplier||!supplierMatches(supplier,requirementFor(assignment.item,p,req.body.card_details||{})))fail('Поставщик не заявил нужные услуги или географию работы. Обновите подбор поставщиков.');}
      const before=current?await rowsFor(db,id):[];
      if(current&&p.days.length<current.days.length&&before.some(r=>r.day_number>p.days.length))fail('Сначала удалите запросы для удаляемых дней программы');
      const context=sourceContext(req.body.card_details||{});
      const changed=current&&(current.pax!==p.pax||current.currency!==p.currency||current.country!==p.country||current.included!==p.included||current.excluded!==p.excluded||JSON.stringify(current.days)!==JSON.stringify(p.days)||(current.sourcing_context&&stable(current.sourcing_context)!==stable(context)));
      if(changed)await db.query("UPDATE author_tour_requests SET status='requested',confirmed=FALSE,selected=FALSE,brief_revision=brief_revision+1,updated_at=NOW() WHERE project_id=$1",[id]);
      const values=[id,req.user.id,p.title,p.country,p.currency,p.pax,JSON.stringify(p.days),p.included,p.excluded,JSON.stringify(p.images),p.own_cost,p.reserve_cost,p.markup_type,p.markup_value,serviceId,req.body.project.commission_pct===undefined?current?.commission_pct??null:p.commission_pct];
      if(current)await db.query(`UPDATE author_tour_projects SET title=$3,country=$4,currency=$5,pax=$6,days=$7::jsonb,included=$8,excluded=$9,images=$10::jsonb,own_cost=$11,reserve_cost=$12,markup_type=$13,markup_value=$14,marketplace_service_id=$15,commission_pct=$16,revision=revision+1,updated_at=NOW() WHERE id=$1 AND owner_provider_id=$2`,values);
      else await db.query(`INSERT INTO author_tour_projects(id,owner_provider_id,title,country,currency,pax,days,included,excluded,images,own_cost,reserve_cost,markup_type,markup_value,marketplace_service_id,commission_pct) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10::jsonb,$11,$12,$13,$14,$15,$16)`,values);
      await db.query('UPDATE author_tour_projects SET sourcing_context=$2::jsonb WHERE id=$1',[id,JSON.stringify(context)]);
      for(const r of before.filter(r=>r.request_context?.source==='tour_elements'&&!byKey.has(r.component_key)))await db.query("UPDATE author_tour_requests SET selected=FALSE,confirmed=FALSE,cost_included=FALSE,request_context=request_context||'{\"obsolete\":true}'::jsonb WHERE id=$1",[r.id]);
      let created=0,updated=0,reused=0;
      if(changed)for(const old of before.filter(r=>r.request_context?.source==='tour_elements'&&byKey.has(r.component_key)&&!checked.some(x=>x.item.key===r.component_key&&x.supplier===Number(r.supplier_provider_id)))){
        const item=byKey.get(old.component_key),note=line(old.request_context.organizer_note,2000),context={...item.context,organizer_note:note};
        await db.query("UPDATE author_tour_requests SET title=$2,brief=$3,day_number=$4,period=$5,request_context=$6::jsonb,status='requested',confirmed=FALSE,selected=FALSE,brief_revision=brief_revision+1,updated_at=NOW() WHERE id=$1",[old.id,item.title,[item.brief,note&&`Уточнение организатора: ${note}`].filter(Boolean).join('\n\n'),item.day_number,item.period,JSON.stringify(context)]);updated++;await notifyRequest(db,old.id);
      }
      for(const {item,supplier,brief,context:requestContext} of checked){
        const old=before.find(r=>r.component_key===item.key&&Number(r.supplier_provider_id)===supplier),context=JSON.stringify(requestContext);
        if(old){
          if(old.brief===brief&&stable(old.request_context)===stable(requestContext)){reused++;continue;}
          await db.query("UPDATE author_tour_requests SET title=$2,brief=$3,day_number=$4,period=$5,request_context=$6::jsonb,status='requested',confirmed=FALSE,selected=FALSE,brief_revision=brief_revision+1,updated_at=NOW() WHERE id=$1",[old.id,item.title,brief,item.day_number,item.period,context]);updated++;await notifyRequest(db,old.id);
        }else{
          let requestId;await db.query(`INSERT INTO author_tour_requests(id,project_id,supplier_provider_id,component_key,title,brief,day_number,period,request_context,cost_included) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,FALSE)`,[(requestId=randomUUID()),id,supplier,item.key,item.title,brief,item.day_number,item.period,context]);created++;await notifyRequest(db,requestId);
        }
      }
      return {project_id:id,created,updated,reused};
    });res.json(result);
  }));
  router.post('/:id/costing-mode',run(async(req,res)=>{
    await tx(async db=>{
      const p=await owned(db,req.params.id,req.user.id,true),rows=await rowsFor(db,p.id),pack=packageQuote(rows);
      if(req.body.mode==='components'){
        if(pack)await db.query('UPDATE author_tour_requests SET cost_included=FALSE,selected=FALSE WHERE id=$1',[pack.id]);
        await db.query('UPDATE author_tour_requests SET cost_included=TRUE WHERE project_id=$1 AND ($2::uuid IS NULL OR id<>$2) AND COALESCE(request_context->>\'obsolete\',\'false\')<>\'true\'',[p.id,pack?.id||null]);
      }else if(req.body.mode==='package'&&pack){
        await db.query('UPDATE author_tour_requests SET cost_included=FALSE,selected=FALSE WHERE project_id=$1',[p.id]);
        await db.query('UPDATE author_tour_requests SET cost_included=TRUE WHERE id=$1',[pack.id]);
      }else fail('Выберите расчёт пакетом или по услугам');
      await bump(db,p.id);
    });res.json({ok:true});
  }));

  async function writeMarketplaceDraft(db,p,requests,calc,ownerId,cardDetails={}) {
      // Snapshot is immutable until organiser explicitly prepares a new draft. Never expose component costs.
      const formDays=Array.isArray(cardDetails.programDays)?cardDetails.programDays.slice(0,60).map((d,i)=>({day:i+1,location:line(d.location,120),...(Array.isArray(d.services)&&d.services.length?{services:d.services.map(r=>({id:r.id,category:r.category,label:line(r.label,180),period:r.period,selection:r.selection||null}))}:{}),items:(Array.isArray(d.items)?d.items:[]).slice(0,40).map(x=>line(x,5000))})):null;
      const sameProgram=formDays?.length===p.days.length&&formDays.every((d,i)=>d.location===p.days[i].city&&!p.days[i].evening&&[d.items.filter(Boolean).join('\\n'),d.items.filter(Boolean).join('\n')].includes(p.days[i].daytime));
      const programDays=sameProgram?formDays:p.days.map((d,i)=>({day:i+1,location:d.city,items:[d.daytime,d.evening].filter(Boolean),...(formDays?.[i]?.services?.length?{services:formDays[i].services}:{})}));
      const validity=calc.valid_until;
      const snapshot=calc.ready&&p.images.length?{title:p.title,country:p.country,currency:p.currency,pax:p.pax,days:p.days,images:p.images,included:p.included,excluded:p.excluded,price:calc.per_person,price_basis:'person',valid_until:validity,translations:cardDetails.authorTranslations||null,programDays}:null;
      const program=p.days.map((d,i)=>`Day ${i+1}: ${d.city}\nDaytime: ${d.daytime}\nEvening: ${d.evening}`).join('\n\n');
      const oldService=p.marketplace_service_id?(await db.query(`SELECT *, ${versionSql} AS edit_version FROM services WHERE id=$1 AND provider_id=$2 AND deleted_at IS NULL FOR UPDATE`,[p.marketplace_service_id,ownerId])).rows[0]:null;
      const oldDetails=oldService?.details||{};
      if(oldService)await recordContent(db,p,oldService,ownerId,{baseline:true});
      const sourceDescription=typeof cardDetails.authorRootDescription==='string'?cardDetails.authorRootDescription:program;
      const details={...oldDetails,...(cardDetails&&typeof cardDetails==='object'?cardDetails:{}),authorProjectId:p.id,authorProjectRevision:p.revision,program,programDaysText:program,programDays,
        directionCountry:p.country,directionFrom:cardDetails.directionFrom||oldDetails?.directionFrom||p.days[0]?.city||'',directionTo:cardDetails.directionTo||oldDetails?.directionTo||p.days[p.days.length-1]?.city||'',flexibleDates:cardDetails?.flexibleDates??oldDetails?.flexibleDates??true,durationDays:p.days.length,pax:p.pax,currency:p.currency,expire_at:validity?`${validity}T23:59:59Z`:null,
        // Marketplace NET is the organiser's supplier-facing selling tariff, not its private component costs.
        authorContentRestore:undefined,authorPriceStatus:calc.ready?'complete':'preliminary',authorMissingPriceCount:calc.missing.length,netPrice:calc.per_person,grossPrice:calc.per_person,price:calc.per_person,priceBasis:'person',includedText:p.included,notIncludedText:p.excluded};
      if (published(oldService)) {
        const serviceRevision = await saveServiceRevision(db, oldService, {
          ...oldService, title:p.title, description:sourceDescription, images:p.images, details,
        }, { draft:true, authorPublication:{ id:p.id, revision:p.revision, snapshot } });
        await recordContent(db,p,{title:p.title,description:sourceDescription,details},ownerId,{restore:cardDetails.authorContentRestore});
        return {service_id:oldService.id,status:oldService.status,revision:p.revision,service_revision:serviceRevision};
      }
      let serviceId=p.marketplace_service_id;
      if(serviceId){
        const updated=await db.query(`UPDATE services SET title=$3,description=$4,images=$5::jsonb,details=$6::jsonb,status='draft',moderation_status='draft',submitted_at=NULL,updated_at=NOW() WHERE id=$1 AND provider_id=$2 AND deleted_at IS NULL RETURNING id`,[serviceId,ownerId,p.title,sourceDescription,JSON.stringify(p.images),JSON.stringify(details)]);
        if(!updated.rowCount)fail('Marketplace card unavailable');
      }else{
        const r=await db.query(`INSERT INTO services(provider_id,title,description,price,category,images,availability,details,status,moderation_status,submitted_at,updated_at) VALUES($1,$2,$3,NULL,'author_tour',$4::jsonb,'[]'::jsonb,$5::jsonb,'draft','draft',NULL,NOW()) RETURNING id`,[ownerId,p.title,sourceDescription,JSON.stringify(p.images),JSON.stringify(details)]);serviceId=r.rows[0].id;
      }
      await recordContent(db,p,{title:p.title,description:sourceDescription,details},ownerId,{restore:cardDetails.authorContentRestore});
      await db.query(`UPDATE author_tour_projects SET marketplace_service_id=$2,publication_snapshot=$3::jsonb,published_revision=$4 WHERE id=$1`,[p.id,serviceId,snapshot?JSON.stringify(snapshot):null,snapshot?p.revision:null]);
      return {service_id:serviceId,status:'draft',revision:p.revision};
  }
  router.post('/calculation',run(async(req,res)=>{
    const draft=req.body.save_draft===true;
    let inputProject=req.body.project;
    if(Array.isArray(inputProject?.images)&&inputProject.images.some(x=>typeof x==='string'&&x.startsWith('saved-service-image:'))){
      const saved=(await pool.query("SELECT images FROM services WHERE id=$1 AND provider_id=$2 AND category='author_tour' AND deleted_at IS NULL",[req.body.service_id,req.user.id])).rows[0];if(!saved)fail('Saved tour images unavailable');
      inputProject={...inputProject,images:inputProject.images.map(x=>{if(typeof x!=='string'||!x.startsWith('saved-service-image:'))return x;const index=x.slice(20);if(!/^\d+$/.test(index)||!saved.images?.[Number(index)])fail('Saved tour image unavailable');return saved.images[Number(index)];})};
    }
    const input=normalizeProject({...inputProject,...(draft?{title:inputProject?.title||({en:'New author tour',uz:'Yangi mualliflik turi'}[req.body.card_details?.requestLanguage]||'Новый авторский тур')}:{})}),projectId=req.body.project_id;
    if(!uuid.test(projectId||''))fail('Invalid project ID');
    const result=await tx(async db=>{
      let serviceId=req.body.service_id||null;
      if(serviceId){
        if(!/^\d+$/.test(String(serviceId)))fail('Invalid service ID');
        const service=(await db.query("SELECT id FROM services WHERE id=$1 AND provider_id=$2 AND category='author_tour' AND deleted_at IS NULL",[serviceId,req.user.id])).rows[0];
        if(!service){const e=Error('Author tour not found');e.status=404;throw e;}
      }
      const current=(await db.query('SELECT * FROM author_tour_projects WHERE id=$1 FOR UPDATE',[projectId])).rows[0];
      if(current){
        if(Number(current.owner_provider_id)!==Number(req.user.id)){const e=Error('Project not found');e.status=404;throw e;}
        if(Number(req.body.revision)!==current.revision){const e=Error('Расчёт уже изменён. Обновите данные перед сохранением.');e.status=409;throw e;}
        if(current.marketplace_service_id&&serviceId&&Number(current.marketplace_service_id)!==Number(serviceId))fail('Calculation belongs to another tour');
        serviceId=current.marketplace_service_id||serviceId;
      }else if(Number(req.body.revision)!==0){const e=Error('Project not found');e.status=404;throw e;}
      if(serviceId){
        await db.query('SELECT id FROM services WHERE id=$1 FOR UPDATE',[serviceId]);
        const linked=(await db.query('SELECT id FROM author_tour_projects WHERE marketplace_service_id=$1 AND owner_provider_id=$2',[serviceId,req.user.id])).rows[0];
        if(linked&&linked.id!==projectId){const e=Error('Расчёт уже изменён. Откройте карточку заново.');e.status=409;throw e;}
      }
      const before=current?await rowsFor(db,projectId):[];
      if(current&&input.days.length<current.days.length&&before.some(r=>r.day_number>input.days.length))fail('Remove affected supplier requests before removing itinerary days');
      const requestSource=sourceContext(req.body.card_details||{});
      if(requestSource.programDays?.some(day=>day.services.length))requestSource.legacy_quote_keys=[...new Set([...(current?.sourcing_context?.legacy_quote_keys||[]),...before.filter(r=>r.selected&&r.cost_included!==false&&r.net_price!=null&&!r.request_context?.programme_service).map(r=>r.component_key)])];
      const scopeChanged=current&&(current.pax!==input.pax||current.currency!==input.currency||current.country!==input.country||current.included!==input.included||current.excluded!==input.excluded||JSON.stringify(current.days)!==JSON.stringify(input.days)||(current.sourcing_context&&stable({...current.sourcing_context,programDays:undefined,legacy_quote_keys:undefined})!==stable({...requestSource,programDays:undefined,legacy_quote_keys:undefined})));
      const oldPackage=packageQuote(before),draftQuote=req.body.supplier_quote;
      if(current&&inputProject?.commission_pct===undefined)input.commission_pct=current.commission_pct==null?null:Number(current.commission_pct);
      const unchangedDraft=draft&&current&&(current.commission_pct==null?null:Number(current.commission_pct))===input.commission_pct&&!scopeChanged&&['title','country','currency','included','excluded','markup_type'].every(k=>input[k]===current[k])&&['pax','own_cost','reserve_cost','markup_value'].every(k=>Number(input[k])===Number(current[k]))&&stable(input.images)===stable(current.images)&&(!draftQuote||(oldPackage&&Number(draftQuote.net_price)===Number(oldPackage.net_price)&&draftQuote.price_basis===oldPackage.price_basis&&(draftQuote.supplier_name||'')===(oldPackage.external_supplier_name||'')&&(draftQuote.terms||'')===(oldPackage.terms||'')&&(draftQuote.valid_until||'')===(isoDate(oldPackage.valid_until)||'')&&draftQuote.confirmed===oldPackage.confirmed));
      let quote=null;
      if(req.body.supplier_quote&&!draft){
        const b=req.body.supplier_quote,price=money(b.net_price),basis=b.price_basis;
        if(b.net_price==null||b.net_price===''||price<=0||!['group','person'].includes(basis))fail('Укажите NET поставщика и выберите: за человека или за группу');
        const selectedId=b.request_id||null,existing=selectedId?before.find(r=>r.id===selectedId):before.find(r=>r.component_key==='__supplier_package_net__'&&r.entered_by_owner);
        if(selectedId&&!existing)fail('Supplier quotation not found');
        if(existing&&(!existing.entered_by_owner||Number(existing.supplier_provider_id)!==Number(req.user.id)))fail('Edit this quotation through the supplier workflow');
        if(!existing&&before.some(r=>r.cost_included!==false))fail('Для этого тура уже есть предложения. Измените NET в подробной калькуляции, чтобы не посчитать услуги дважды');
        if(existing&&before.some(r=>r.id!==existing.id&&r.cost_included!==false))fail('Сначала переключите расчёт на пакет поставщика, чтобы не посчитать услуги дважды');
        const date=line(b.valid_until,10)||null,confirmed=b.confirmed===true,name=line(b.supplier_name,180),terms=line(b.terms,5000);
        if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date))fail('Укажите корректную дату действия предложения');
        if(confirmed&&(!name||terms.length<10||!date||date<new Date().toISOString().slice(0,10)))fail('Для подтверждения укажите поставщика, действующий срок цены и условия предложения');
        quote={existing,price,basis,date,confirmed,name,terms};
      }
      if(scopeChanged)await db.query("UPDATE author_tour_requests SET confirmed=FALSE,selected=FALSE,status='requested',brief_revision=brief_revision+1,updated_at=NOW() WHERE project_id=$1",[projectId]);
      const values=[projectId,req.user.id,input.title,input.country,input.currency,input.pax,JSON.stringify(input.days),input.included,input.excluded,JSON.stringify(input.images),input.own_cost,input.reserve_cost,input.markup_type,input.markup_value,serviceId,input.commission_pct];
      if(current)await db.query(`UPDATE author_tour_projects SET title=$3,country=$4,currency=$5,pax=$6,days=$7::jsonb,included=$8,excluded=$9,images=$10::jsonb,own_cost=$11,reserve_cost=$12,markup_type=$13,markup_value=$14,marketplace_service_id=$15,commission_pct=$16,revision=revision+1,updated_at=NOW() WHERE id=$1 AND owner_provider_id=$2`,values);
      else await db.query(`INSERT INTO author_tour_projects(id,owner_provider_id,title,country,currency,pax,days,included,excluded,images,own_cost,reserve_cost,markup_type,markup_value,marketplace_service_id,commission_pct) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10::jsonb,$11,$12,$13,$14,$15,$16)`,values);
      await db.query('UPDATE author_tour_projects SET sourcing_context=$2::jsonb WHERE id=$1',[projectId,JSON.stringify(requestSource)]);
      if(quote){
        if(quote.existing){
          await db.query('UPDATE author_tour_requests SET selected=FALSE WHERE project_id=$1 AND component_key=$2',[projectId,quote.existing.component_key]);
          await db.query("UPDATE author_tour_requests SET net_price=$2,price_basis=$3,external_supplier_name=$4,terms=$5,valid_until=$6,confirmed=$7,selected=TRUE,status='quoted',cost_included=TRUE,request_context=COALESCE(request_context,'{}'::jsonb)||'{\"kind\":\"package\"}'::jsonb,updated_at=NOW() WHERE id=$1",[quote.existing.id,quote.price,quote.basis,quote.name,quote.terms,quote.date,quote.confirmed]);
        }else await db.query(`INSERT INTO author_tour_requests(id,project_id,supplier_provider_id,component_key,title,brief,day_number,period,status,selected,net_price,price_basis,terms,valid_until,confirmed,entered_by_owner,external_supplier_name)
          VALUES($1,$2,$3,'__supplier_package_net__','Supplier package NET','NET entered in author tour form',1,'day','quoted',TRUE,$4,$5,$6,$7,$8,TRUE,$9)`,[randomUUID(),projectId,req.user.id,quote.price,quote.basis,quote.terms,quote.date,quote.confirmed,quote.name]);
      }
      if(requestSource.programDays?.some(day=>day.services.length)||current?.sourcing_context?.programDays?.some(day=>day.services.length))await require('../utils/syncProgrammeServices').syncProgrammeServices(db,{...input,component_items:current?.component_items||input.component_items,id:projectId,sourcing_context:requestSource},{...req.body.card_details,legacy_quote_keys:requestSource.legacy_quote_keys},req.user.id);
      const p=await owned(db,projectId,req.user.id),requests=await rowsFor(db,projectId),calculation=calculateProject(p,requests);
      if(!draft&&calculation.gross<=0&&(quote||!current))fail('Введите NET поставщика или выберите действующие предложения');
      if(draft){
        const b=req.body.supplier_quote||{};
        const picker=v=>v&&Number.isSafeInteger(Number(v.id))&&Number(v.id)>0?{id:Number(v.id),name:line(v.name,180)}:null;
        const sourcing=req.body.draft_sourcing;const choices=sourcing?.choices&&typeof sourcing.choices==='object'?Object.fromEntries(Object.entries(sourcing.choices).slice(0,80).filter(([k])=>/^tour:(?:[a-z_]+:[0-9]+-[0-9]+:[a-f0-9]+|item:[0-9a-f-]{36})$/.test(k)).map(([k,v])=>[k,{checked:!!v?.checked,supplier:picker(v?.supplier),note:line(v?.note,2000)}])):{};
        const draftState={sourcing:{choices,bulk:picker(sourcing?.bulk)},step:Math.max(1,Math.min(7,Number(req.body.draft_step)||1)),supplier_quote:{request_id:uuid.test(b.request_id||'')?b.request_id:null,net_price:b.net_price===''?'':money(b.net_price),price_basis:['group','person'].includes(b.price_basis)?b.price_basis:'',supplier_name:line(b.supplier_name,180),valid_until:line(b.valid_until,10),terms:line(b.terms,5000),confirmed:!!(unchangedDraft&&b.confirmed)}};
        await db.query('UPDATE author_tour_projects SET draft_state=$2::jsonb WHERE id=$1',[projectId,JSON.stringify(draftState)]);
      }else await db.query('UPDATE author_tour_projects SET draft_state=NULL WHERE id=$1',[projectId]);
      const card=await writeMarketplaceDraft(db,p,requests,draft&&!unchangedDraft?{...calculation,ready:false,per_person:0}:calculation,req.user.id,{...req.body.card_details,...(draft?{authorDraftStep:Math.max(1,Math.min(7,Number(req.body.draft_step)||1))}:{authorDraftStep:4})});
      return {...card,project_id:projectId,calculation};
    });res.json(result);
  }));
  router.get('/:id/content-history-fields',run(async(req,res)=>{
    await owned(pool,req.params.id,req.user.id);
    const rows=(await pool.query("SELECT DISTINCT jsonb_object_keys(content->'fields') AS field FROM author_tour_content_versions WHERE project_id=$1 ORDER BY field",[req.params.id])).rows;res.json(rows.map(x=>x.field));
  }));
  router.get('/:id/content-history',run(async(req,res)=>{
    await owned(pool,req.params.id,req.user.id);const field=String(req.query.field||''),language=String(req.query.language||'ru'),before=req.query.before||null;
    if(!validContentKey(field)||!['ru','en','uz'].includes(language)||(before&&!/^[1-9]\d{0,17}$/.test(before)))fail('Invalid history query');
    const rows=(await pool.query(`WITH changes AS (
      SELECT v.*,jsonb_build_object('source',content->'fields'->$2,'text',COALESCE(content->'translations'->'fields'->$2->'manual'->$3->'text',content->'translations'->'fields'->$2->'translations'->$3),'manual',content->'translations'->'fields'->$2->'manual'->$3) AS value,
      LAG(jsonb_build_object('source',content->'fields'->$2,'text',COALESCE(content->'translations'->'fields'->$2->'manual'->$3->'text',content->'translations'->'fields'->$2->'translations'->$3),'manual',content->'translations'->'fields'->$2->'manual'->$3)) OVER(ORDER BY id) AS previous
      FROM author_tour_content_versions v WHERE project_id=$1)
      SELECT c.id,c.created_at,c.kind,c.restored_from,c.project_revision,c.content,p.name AS actor FROM changes c JOIN providers p ON p.id=c.actor_provider_id
      WHERE c.value IS DISTINCT FROM c.previous AND EXISTS(SELECT 1 FROM author_tour_content_versions h WHERE h.project_id=$1 AND (h.content->'fields' ? $2 OR h.content->'translations'->'fields' ? $2)) AND ($4::bigint IS NULL OR c.id<$4::bigint) ORDER BY c.id DESC LIMIT 31`,[req.params.id,field,language,before])).rows;
    const hasMore=rows.length>30,versions=rows.slice(0,30).map(row=>{const e=row.content.translations?.fields?.[field];return {id:String(row.id),project_id:req.params.id,created_at:row.created_at,kind:row.kind,restored_from:row.restored_from,revision:row.project_revision,actor:row.actor,source:row.content.fields?.[field]??'',source_language:e?.sourceLanguage||e?.editedLanguage||null,translation:e?.manual?.[language]?.text??e?.translations?.[language]??null,manual:!!e?.manual?.[language],baseline_source:e?.manual?.[language]?.sourceText??row.content.fields?.[field]??''};});
    res.json({versions,next:hasMore?versions.at(-1)?.id:null});
  }));
  router.get('/for-service/:serviceId',run(async(req,res)=>{
    if(!/^\d+$/.test(req.params.serviceId))fail('Invalid service ID');
    const s=await pool.query("SELECT id FROM services WHERE id=$1 AND provider_id=$2 AND category='author_tour' AND deleted_at IS NULL",[req.params.serviceId,req.user.id]);
    if(!s.rowCount)return res.status(404).json({message:'Author tour not found'});
    const p=await pool.query('SELECT id FROM author_tour_projects WHERE marketplace_service_id=$1 AND owner_provider_id=$2',[req.params.serviceId,req.user.id]);res.json(p.rows[0]||null);
  }));
  router.post('/for-service/:serviceId',run(async(req,res)=>{
    if(!/^\d+$/.test(req.params.serviceId))fail('Invalid service ID');
    const result=await tx(async db=>{
      const requestedProject=req.body.project_id?(uuid.test(req.body.project_id)?await owned(db,req.body.project_id,req.user.id,true):fail('Invalid project ID')):null;
      const service=(await db.query("SELECT * FROM services WHERE id=$1 AND provider_id=$2 AND category='author_tour' AND deleted_at IS NULL FOR UPDATE",[req.params.serviceId,req.user.id])).rows[0];
      if(!service){const e=Error('Author tour not found');e.status=404;throw e;}
      const existing=(await db.query('SELECT id FROM author_tour_projects WHERE marketplace_service_id=$1 AND owner_provider_id=$2',[service.id,req.user.id])).rows[0];if(existing){if(req.body.project_id&&req.body.project_id!==existing.id)fail('This tour already has another calculation');return existing;}
      if(req.body.project_id){
        if(!uuid.test(req.body.project_id))fail('Invalid project ID');
        const p=requestedProject;
        if(p.marketplace_service_id&&Number(p.marketplace_service_id)!==Number(service.id))fail('Project already belongs to another tour');
        await db.query('UPDATE author_tour_projects SET marketplace_service_id=$2 WHERE id=$1',[p.id,service.id]);return {id:p.id};
      }
      const p=normalizeProject(req.body),id=randomUUID();
      await db.query(`INSERT INTO author_tour_projects(id,owner_provider_id,title,country,currency,pax,days,included,excluded,images,own_cost,reserve_cost,markup_type,markup_value,marketplace_service_id,commission_pct)
        VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10::jsonb,$11,$12,$13,$14,$15,$16)`,[id,req.user.id,p.title,p.country,p.currency,p.pax,JSON.stringify(p.days),p.included,p.excluded,JSON.stringify(p.images),p.own_cost,p.reserve_cost,p.markup_type,p.markup_value,service.id,p.commission_pct]);return {id};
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
    const city=line(req.query.city,120),kind=line(req.query.kind,30);if(!city||!kind)return res.json([]);
    const request=requirementFor({kind,city,context:{kind,city,selected_values:req.query.value?[line(req.query.value,180)]:[]}}, {country:line(req.query.country,100)});
    res.json(await searchSuppliers(pool,req.user.id,req.query.q,[request]));
  }));
  router.get('/',run(async(req,res)=>{
    const r=await pool.query(`SELECT id,title,country,currency,pax,revision,published_revision,marketplace_service_id,updated_at FROM author_tour_projects WHERE owner_provider_id=$1 ORDER BY updated_at DESC`,[req.user.id]);res.json(r.rows);
  }));
  router.post('/',run(async(req,res)=>{
    const p=normalizeProject(req.body),id=randomUUID();
    const r=await pool.query(`INSERT INTO author_tour_projects(id,owner_provider_id,title,country,currency,pax,days,included,excluded,images,own_cost,reserve_cost,markup_type,markup_value,commission_pct)
      VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10::jsonb,$11,$12,$13,$14,$15) RETURNING *`,
      [id,req.user.id,p.title,p.country,p.currency,p.pax,JSON.stringify(p.days),p.included,p.excluded,JSON.stringify(p.images),p.own_cost,p.reserve_cost,p.markup_type,p.markup_value,p.commission_pct]);res.status(201).json(r.rows[0]);
  }));
  router.post('/:id/hotel-offers',run(async(req,res)=>{
    const stored=req.params.id==='programme-preview'?{}:await owned(pool,req.params.id,req.user.id);
    const p=normalizeProject({...stored,...req.body.project,component_items:stored.component_items||[],images:[]}),details=req.body.card_details||stored.sourcing_context||{};
    const item=buildRequestPlan(p,details).find(x=>x.key===req.body.element_key);
    if(!item||item.kind!=='hotel'||item.needs_program)fail('Choose a current accommodation component');
    const {hotelOffers,hotelSelection}=require('../utils/authorTourHotelOffers');
    if(req.body.selection){const result=await hotelSelection(pool,item,p,details,req.body.selection,require('../utils/hotelQuote').quoteHotelWithDb);return res.json(result);}
    res.json(await hotelOffers(pool,item,p,details));
  }));
  router.post('/:id/service-offers',run(async(req,res)=>{
    const stored=req.params.id==='programme-preview'?{}:await owned(pool,req.params.id,req.user.id);
    const p=normalizeProject({...stored,...req.body.project,component_items:stored.component_items||[],images:[]}),details=req.body.card_details||stored.sourcing_context||{};
    const item=buildRequestPlan(p,details).find(x=>x.key===req.body.element_key);
    if(!item||item.needs_program)fail('Choose a current tour component');
    const rows=(await pool.query(`SELECT s.id,s.provider_id,s.category,s.title,s.price,s.currency,s.is_active,s.details,p.name,p.type,to_jsonb(p)->'location' AS location,to_jsonb(p)->'city_slugs' AS city_slugs FROM provider_services s JOIN providers p ON p.id=s.provider_id WHERE s.is_active=TRUE ORDER BY p.name,s.id`)).rows;
    const {tariffOffer}=require('../utils/authorTourTariffOffers');
    res.json(rows.filter(s=>!item.context.service_category||((require('../config/providerServiceAliases.json')[s.category]||s.category)===item.context.service_category)).map(s=>tariffOffer({id:s.provider_id,name:s.name,type:s.type,location:s.location,city_slugs:s.city_slugs},s,item,p,details)).filter(Boolean).slice(0,200));
  }));
  router.get('/:id/live',run(async(req,res)=>{const row=(await pool.query('SELECT id,revision,updated_at FROM author_tour_projects WHERE id=$1 AND owner_provider_id=$2',[req.params.id,req.user.id])).rows[0];if(!row){const e=Error('Project not found');e.status=404;throw e;}res.json(row);}));
  router.get('/:id',run(async(req,res)=>{
    const p=await owned(pool,req.params.id,req.user.id,false,req.query.compact==='1'),requests=await rowsFor(pool,p.id);
    res.set('Cache-Control','private, no-store');
    const view=req.query.compact==='1'?{...p,images:[],images_in_service:true,publication_snapshot:p.publication_snapshot?{...p.publication_snapshot,images:[]}:null}:p;
    res.json({...view,requests,calculation:calculateProject(p,requests)});
  }));
  router.patch('/:id',run(async(req,res)=>{
    const result=await tx(async db=>{
      const current=await owned(db,req.params.id,req.user.id,true),p=normalizeProject({...current,...req.body});
      if(Number(req.body.revision)!==current.revision){const e=new Error('Project changed. Reload before saving.');e.status=409;throw e;}
      const requests=await rowsFor(db,current.id);
      if(requests.some(r=>r.day_number>p.days.length))fail('Remove affected supplier requests before removing itinerary days');
      const invalidate=current.pax!==p.pax||current.currency!==p.currency||current.country!==p.country||current.included!==p.included||current.excluded!==p.excluded||JSON.stringify(current.days)!==JSON.stringify(p.days);
      if(invalidate) await db.query(`UPDATE author_tour_requests SET confirmed=FALSE,selected=FALSE,status='requested',brief_revision=brief_revision+1,updated_at=NOW() WHERE project_id=$1`,[current.id]);
      const r=await db.query(`UPDATE author_tour_projects SET title=$3,country=$4,currency=$5,pax=$6,days=$7::jsonb,included=$8,excluded=$9,images=$10::jsonb,own_cost=$11,reserve_cost=$12,markup_type=$13,markup_value=$14,commission_pct=$15,revision=revision+1,updated_at=NOW() WHERE id=$1 AND owner_provider_id=$2 RETURNING *`,
        [current.id,req.user.id,p.title,p.country,p.currency,p.pax,JSON.stringify(p.days),p.included,p.excluded,JSON.stringify(p.images),p.own_cost,p.reserve_cost,p.markup_type,p.markup_value,p.commission_pct]);return r.rows[0];
    });res.json(result);
  }));
  router.post('/:id/component-items',run(async(req,res)=>{
    res.json(await tx(async db=>{const p=await owned(db,req.params.id,req.user.id,true),b=req.body;
      if(Number(b.revision)!==p.revision){const e=Error('Project changed. Reload before editing positions.');e.status=409;throw e;}
      if(b.new_item_id&&!uuid.test(b.new_item_id))fail('Invalid new position ID');
      if(b.net_price!==undefined&&b.net_price!==null&&b.net_price!=='')fail('Use Save NET to enter a price');
      const saved=p.marketplace_service_id?(await db.query('SELECT details FROM services WHERE id=$1 AND provider_id=$2',[p.marketplace_service_id,req.user.id])).rows[0]?.details:{};
      const original=buildRequestPlan(p,b.card_details||saved||p.sourcing_context||{}).find(x=>x.key===b.element_key);
      if(!original||original.needs_program)fail('Choose a current tour component');
      const key=b.new_item_id?'tour:item:'+b.new_item_id:original.key;
      const quotes=await rowsFor(db,p.id);if(quotes.some(q=>q.component_key===key&&q.net_price!=null&&!q.request_context?.obsolete)){const e=Error('This position already has a NET price. Edit its quotation instead.');e.status=409;throw e;}
      const entry={key,parent_key:original.context.parent_key||original.key,label:line(b.item_label,180),period:b.item_period||original.period,coverage_keys:b.coverage_keys??(p.component_items||[]).find(x=>x.key===key)?.coverage_keys,draft_quote:{supplier_name:line(b.supplier_name,180),terms:line(b.terms,5000),valid_until:line(b.valid_until,10),price_basis:b.price_basis==='person'?'person':'group'}};
      const items=normalizeComponentItems([...(p.component_items||[]).filter(x=>x.key!==key),entry]);
      buildRequestPlan({...p,component_items:items},b.card_details||saved||p.sourcing_context||{});
      await db.query('UPDATE author_tour_projects SET component_items=$2::jsonb WHERE id=$1',[p.id,JSON.stringify(items)]);
      if(entry.coverage_keys?.length)await db.query('UPDATE author_tour_requests SET selected=FALSE,cost_included=FALSE WHERE project_id=$1 AND component_key=ANY($2::text[]) AND component_key<>$3',[p.id,entry.coverage_keys,entry.key]);await bump(db,p.id);return {key,price_pending:true};
    }));
  }));
  router.post('/:id/component-items/remove' ,run(async(req,res)=>{
    res.json(await tx(async db=>{const p=await owned(db,req.params.id,req.user.id,true);
      if(Number(req.body.revision)!==p.revision){const e=Error('Project changed. Reload before editing positions.');e.status=409;throw e;}
      const key=line(req.body.key,100),entry=(p.component_items||[]).find(x=>x.key===key&&x.key!==x.parent_key);if(!entry)fail('Choose an additional tour position');
      await db.query('UPDATE author_tour_projects SET component_items=$2::jsonb WHERE id=$1',[p.id,JSON.stringify(p.component_items.filter(x=>x.key!==key))]);
      await db.query(`UPDATE author_tour_requests SET selected=FALSE,confirmed=FALSE,cost_included=FALSE,request_context=request_context||'{"obsolete":true}'::jsonb WHERE project_id=$1 AND component_key=$2`,[p.id,key]);await bump(db,p.id);return {ok:true};
    }));
  }));
  router.post('/:id/manual-quote',run(async(req,res)=>{
    const b=req.body,unknownValidity=b.validity_unconfirmed===true,q=normalizeQuote({...b,status:'quoted',confirmed:true,...(unknownValidity?{valid_until:new Date().toISOString().slice(0,10)}:{})});
    if(unknownValidity)q.valid_until=null;
    if(b.confirmed!==true)fail('Confirm that this quote was received from the supplier');
    const name=line(b.supplier_name,180);if(!name||q.terms.length<10)fail('Supplier, source and conditions required');
    const result=await tx(async db=>{const p=await owned(db,req.params.id,req.user.id,true);
      if(Number(b.revision)!==p.revision||b.currency!==p.currency){const e=Error('Project changed. Reload before entering a supplier price.');e.status=409;throw e;}
      let key=line(b.component_key,100),title=line(b.title,180),day=Number(b.day_number),period=b.period,context={},include=true,select=false;
      if(b.element_key){
        const existingItems=p.component_items||[];
        if(b.new_item_id&&!uuid.test(b.new_item_id))fail('Invalid new position ID');
        if(b.new_item_id||b.item_label!==undefined||b.item_period!==undefined){
          const original=buildRequestPlan(p,b.card_details||p.sourcing_context||{}).find(x=>x.key===b.element_key);
          if(!original||original.needs_program)fail('Choose a current tour component');
          const target=b.new_item_id?'tour:item:'+b.new_item_id:original.key;
          const parent=original.context.parent_key||original.key;
          const entry={key:target,parent_key:parent,label:line(b.item_label,180),period:b.item_period||original.period,coverage_keys:b.coverage_keys??existingItems.find(x=>x.key===target)?.coverage_keys};
          const items=normalizeComponentItems([...existingItems.filter(x=>x.key!==target),entry]);
          buildRequestPlan({...p,component_items:items},b.card_details||p.sourcing_context||{});
      await db.query('UPDATE author_tour_projects SET component_items=$2::jsonb WHERE id=$1',[p.id,JSON.stringify(items)]);
      if(entry.coverage_keys?.length)await db.query('UPDATE author_tour_requests SET selected=FALSE,cost_included=FALSE WHERE project_id=$1 AND component_key=ANY($2::text[]) AND component_key<>$3',[p.id,entry.coverage_keys,entry.key]);p.component_items=items;b.element_key=target;
        }
        const saved=p.marketplace_service_id?(await db.query('SELECT details FROM services WHERE id=$1 AND provider_id=$2',[p.marketplace_service_id,req.user.id])).rows[0]?.details:{};
        const details=b.card_details||saved||p.sourcing_context||{};const item=buildRequestPlan(p,details).find(item=>item.key===b.element_key);
        if(!item||item.needs_program)fail('Выберите актуальный элемент тура с заполненной программой');
        if(item.context.covered_by)fail('Эта услуга уже включена в единый пакет');
        key=item.key;title=item.title;day=item.day_number;period=item.period;context={...item.context,entered_via:'manual'};
        select=b.include_in_calculation===true;include=select;
        const pack=packageQuote(await rowsFor(db,p.id));if(select&&pack?.cost_included!==false&&pack){const e=Error('Сначала переключите калькуляцию с пакета на отдельные услуги');e.status=409;throw e;}
        if(select)await db.query('UPDATE author_tour_requests SET selected=FALSE WHERE project_id=$1 AND component_key=$2',[p.id,key]);
      }
      if(b.hotel_selection){
        if(!b.element_key||b.new_item_id)fail('Select an existing accommodation component');
        const hotelItem=buildRequestPlan(p,b.card_details||p.sourcing_context||{}).find(x=>x.key===key);
        if(hotelItem?.kind!=='hotel')fail('Hotel rates can only be used for accommodation');
        const {hotelSelection}=require('../utils/authorTourHotelOffers');
        const result=await hotelSelection(db,hotelItem,p,b.card_details||p.sourcing_context||{},b.hotel_selection,require('../utils/hotelQuote').quoteHotelWithDb);
        if(Math.abs(q.net_price-result.total)>0.01||q.price_basis!=='group')fail('Hotel price changed. Calculate the hotel rate again before saving');
        context.hotel_quote=result.quote;context.hotel_selection=result.selection;context.hotel_provider_id=result.offer.provider_id;
        context.taxes_unconfirmed=!result.taxesConfirmed;context.net_unconfirmed=result.offer.terms?.is_net!==true;context.availability_checked_at=result.quote.quoted_at;
      }
      if(unknownValidity)context.validity_unconfirmed=true;
      if(!key||!title||!Number.isInteger(day)||day<1||day>p.days.length||!['day','evening'].includes(period))fail('Valid tour element, day and period required');
      const existing=b.element_key?(await db.query('SELECT id FROM author_tour_requests WHERE project_id=$1 AND component_key=$2 AND supplier_provider_id=$3 AND entered_by_owner AND LOWER(TRIM(external_supplier_name))=LOWER(TRIM($4))',[p.id,key,req.user.id,name])).rows[0]:null;
      let row;if(existing){row=(await db.query("UPDATE author_tour_requests SET title=$2,day_number=$3,period=$4,status='quoted',net_price=$5,price_basis=$6,terms=$7,valid_until=$8,confirmed=TRUE,external_supplier_name=$9,request_context=$10::jsonb,cost_included=$11,selected=$12,updated_at=NOW() WHERE id=$1 RETURNING *",[existing.id,title,day,period,q.net_price,q.price_basis,q.terms,q.valid_until,name,JSON.stringify(context),include,select])).rows[0];}else row=(await db.query(`INSERT INTO author_tour_requests(id,project_id,supplier_provider_id,component_key,title,brief,day_number,period,status,net_price,price_basis,terms,valid_until,confirmed,entered_by_owner,external_supplier_name,request_context,cost_included,selected) VALUES($1,$2,$3,$4,$5,'Entered from supplier quotation',$6,$7,'quoted',$8,$9,$10,$11,TRUE,TRUE,$12,$13::jsonb,$14,$15) RETURNING *`,[randomUUID(),p.id,req.user.id,key,title,day,period,q.net_price,q.price_basis,q.terms,q.valid_until,name,JSON.stringify(context),include,select])).rows[0];await bump(db,p.id);return row;});res.status(201).json(result);
  }));
  router.post('/:id/requests',run(async(req,res)=>{
    const result=await tx(async db=>{
      const p=await owned(db,req.params.id,req.user.id,true),b=req.body;
      const supplier=Number(b.supplier_provider_id),day=Number(b.day_number);
      const key=line(b.component_key,100),title=line(b.title,180);
      if(!Number.isSafeInteger(supplier)||supplier<=0)fail('Valid supplier ID is required');
      if(!key||!title||!Number.isInteger(day)||day<1||day>p.days.length||!['day','evening'].includes(b.period))fail('Service, itinerary day and period are required');
      if(supplier===Number(req.user.id))fail('Use own costs for organiser services');
      const suppliers=await loadSuppliers(db,[supplier]);const kind=require('../utils/authorTourRequestPlan').kindOf(key+' '+title);const requirement=requirementFor({kind,city:p.days[day-1].city,context:{kind,city:p.days[day-1].city,selected_values:[]}},p);if(!suppliers[0]||!supplierMatches(suppliers[0],requirement))fail('Поставщик не заявил нужные услуги или географию работы');
      const r=await db.query(`INSERT INTO author_tour_requests(id,project_id,supplier_provider_id,component_key,title,brief,day_number,period) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[randomUUID(),p.id,supplier,key,title,line(b.brief,5000),day,b.period]);
      await notifyRequest(db,r.rows[0].id);await bump(db,p.id);return r.rows[0];
    });res.status(201).json(result);
  }));
  router.patch('/:id/requests/:requestId/quote',run(async(req,res)=>{
    const quote=normalizeQuote(req.body);
    const result=await tx(async db=>{
      // All mutations lock the project first, so publication cannot race with a supplier response.
      const p=(await db.query('SELECT * FROM author_tour_projects WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
      if(!p){const e=new Error('Request not found');e.status=404;throw e;}
      const before=(await db.query('SELECT * FROM author_tour_requests WHERE id=$1 AND project_id=$2 AND supplier_provider_id=$3',[req.params.requestId,p.id,req.user.id])).rows[0];
      if(!before){const e=new Error('Request not found');e.status=404;throw e;}
      if(before.request_context?.obsolete)fail('Эта услуга исключена из актуального состава тура');
      if(Number(req.body.brief_revision)!==before.brief_revision || req.body.currency!==p.currency){const e=new Error('The brief changed. Reload the request before responding.');e.status=409;throw e;}
      const changed=before.status!==quote.status||Number(before.net_price)!==Number(quote.net_price)||before.price_basis!==quote.price_basis||before.terms!==quote.terms||isoDate(before.valid_until)!==isoDate(quote.valid_until)||before.confirmed!==quote.confirmed;
      if(!changed)return supplierView(before);
      const r=await db.query(`UPDATE author_tour_requests SET status=$4,net_price=$5,price_basis=$6,terms=$7,valid_until=$8,confirmed=$9,selected=FALSE,updated_at=NOW()
        WHERE id=$1 AND project_id=$2 AND supplier_provider_id=$3 RETURNING *`,[req.params.requestId,p.id,req.user.id,quote.status,quote.net_price,quote.price_basis,quote.terms,quote.valid_until,quote.confirmed]);
      if(!r.rowCount){const e=new Error('Request not found');e.status=404;throw e;}
      if(changed)await db.query('INSERT INTO author_tour_notifications(recipient_provider_id,project_id,request_id,kind,event_key,title) VALUES($1,$2,$3,$4,$5,$6)',[p.owner_provider_id,p.id,r.rows[0].id,quote.status==='quoted'?'quote':'declined',randomUUID(),r.rows[0].title]);
      await bump(db,p.id);return supplierView(r.rows[0]);
    });res.json(result);
  }));
  router.post('/:id/requests/:requestId/select',run(async(req,res)=>{
    await tx(async db=>{
      const p=await owned(db,req.params.id,req.user.id,true);
      const r=(await db.query('SELECT * FROM author_tour_requests WHERE id=$1 AND project_id=$2',[req.params.requestId,p.id])).rows[0];
      if(!r||r.status!=='quoted'||!r.confirmed||!r.valid_until||isoDate(r.valid_until)<new Date().toISOString().slice(0,10))fail('Select a confirmed, unexpired quote');
      if(r.request_context?.obsolete)fail('Эта услуга исключена из актуального состава тура');
      const planned=buildRequestPlan(p,p.sourcing_context||{}).find(x=>x.key===r.component_key);if(planned?.context.covered_by)fail('Эта услуга уже включена в единый пакет');
      const rows=await rowsFor(db,p.id),pack=packageQuote(rows);
      if(pack?.id===r.id&&r.cost_included===false)fail('Сначала переключите калькуляцию на NET пакета');
      if(pack?.cost_included!==false&&pack&&pack.id!==r.id&&r.request_context?.source==='tour_elements'){const e=Error('Сейчас рассчитан пакет поставщика. Переключите калькуляцию на отдельные услуги, чтобы не считать их дважды.');e.status=409;throw e;}
      if(r.cost_included===false){
        await db.query('UPDATE author_tour_requests SET cost_included=TRUE WHERE project_id=$1 AND ($2::uuid IS NULL OR id<>$2) AND COALESCE(request_context->>\'obsolete\',\'false\')<>\'true\'',[p.id,pack?.id||null]);
      }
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
      return writeMarketplaceDraft(db,p,requests,calc,req.user.id,req.body.card_details||{});
    });res.json(result);
  }));
  router.use((e,req,res,next)=>{if(res.headersSent)return next(e);res.status(e.status|| (e.code==='23505'?409:500)).json({message:e.status?e.message:e.code==='23505'?'This supplier already has a request for this service':'Unable to update author tour project'});});
  return router;
}
module.exports={createAuthorTourRouter};
