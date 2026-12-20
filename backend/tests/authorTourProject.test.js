const test=require('node:test');
const assert=require('node:assert/strict');
const {normalizeProject,normalizeQuote,calculateProject,supplierView}=require('../utils/authorTourProject');
const project=()=>normalizeProject({title:'Seven Love Stories',currency:'USD',pax:14,days:[{city:'Delhi',daytime:'Gardens',evening:'Dinner'}],own_cost:100,reserve_cost:50,markup_type:'percent',markup_value:20});
const quote=(extra={})=>({id:'q1',component_key:'Transport',title:'Bus',selected:true,status:'quoted',confirmed:true,valid_until:'2099-01-01',net_price:500,price_basis:'group',...extra});
test('author tour calculation counts only chosen alternatives and applies per-person pricing',()=>{
  const c=calculateProject(project(),[quote(),quote({id:'other',selected:false,net_price:900}),quote({component_key:'Meals',net_price:10,price_basis:'person'})]);
  assert.equal(c.net,790);assert.equal(c.gross,948);assert.equal(c.ready,true);
});
test('estimate replaces stale quote once and risk must be accepted explicitly',()=>{
  const {launchSettings}=require('../utils/tourLaunch');
  const p=project(),rows=[quote({valid_until:'2020-01-01'})],cost={key:'Transport',amount:700};
  p.launch_options=launchSettings(p,rows,{costs:[cost]});
  assert.equal(calculateProject(p,rows).forecast,850);
  assert.equal(calculateProject(p,rows).ready,false);
  cost.guaranteed=true;cost.until='2098-01-01';
  assert.throws(()=>launchSettings(p,rows,{costs:[cost]}));
  p.launch_options=launchSettings(p,rows,{costs:[cost],accept_risk:true});
  assert.equal(calculateProject(p,rows).net,850);assert.equal(calculateProject(p,rows).ready,true);
  assert.equal(calculateProject(p,rows,'2098-01-02').ready,false);
  assert.equal(calculateProject(p,[quote()]).net,650);
  assert.equal(calculateProject({...p,pax:12},rows).ready,false);
  assert.equal(rows[0].net_price,500);
});
test('every component needs a confirmed and current quote, including DATE objects',()=>{
  assert.equal(calculateProject(project(),[]).ready,false);
  assert.equal(calculateProject(project(),[quote({selected:false})]).ready,false);
  assert.equal(calculateProject(project(),[quote({confirmed:false})]).ready,false);
  assert.equal(calculateProject(project(),[quote({valid_until:'2000-01-01'})]).ready,false);
  assert.equal(calculateProject(project(),[quote({valid_until:new Date('2099-01-01')})]).ready,true);
});
test('reject invalid money, image schemes, group sizes and impossible expiry dates',()=>{
  for(const input of [{pax:0},{own_cost:-1},{currency:'XYZ'},{images:['javascript:alert(1)']},{reserve_cost:Infinity}])assert.throws(()=>normalizeProject({...project(),...input}));
  assert.throws(()=>normalizeQuote({status:'quoted',net_price:1,price_basis:'group',valid_until:'2099-02-31'}));
  assert.throws(()=>normalizeQuote({status:'quoted',net_price:'',price_basis:'person',valid_until:'2099-01-01'}));
});
test('supplier response whitelist excludes all organiser commercial data',()=>{
  const view=supplierView({...quote(),markup_value:99,own_cost:500,publication_snapshot:{},other_suppliers:[],gross_total:1000});
  for(const k of ['markup_value','own_cost','publication_snapshot','other_suppliers','gross_total'])assert.equal(k in view,false);
});
test('Marketplace uploaded raster photos remain intact; invalid and oversized inline images are rejected',()=>{
  const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.alloc(4096,7)]);
  const image=`data:image/png;base64,${png.toString('base64')}`;
  assert.ok(image.length>2000);
  assert.equal(normalizeProject({...project(),images:[image]}).images[0],image,'Never truncate uploaded image content');
  for(const image of ['data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=','data:image/png;base64,aGVsbG8=','blob:https://example.com/temporary','https://','data:image/png;base64,a==='])assert.throws(()=>normalizeProject({...project(),images:[image]}));
  const large=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.alloc(6*1024*1024)]);
  assert.throws(()=>normalizeProject({...project(),images:[`data:image/png;base64,${large.toString('base64')}`]}));
  assert.throws(()=>normalizeProject({...project(),images:Array(11).fill('https://example.com/photo.png')}));
});

// Optional isolated HTTP + PostgreSQL test: requires @electric-sql/pglite in NODE_PATH.
// No environment credentials or external services are used.
test('collaborative project lifecycle, role isolation, moderation and snapshot integrity', {skip:process.env.AUTHOR_TOUR_TEST_DB!=='1'},async()=>{
  const {PGlite}=require('@electric-sql/pglite');
  const express=require('express');
  const {createAuthorTourRouter}=require('../routes/authorTourProjectRoutes');
  const db=new PGlite();
  await db.exec(`CREATE TABLE IF NOT EXISTS clients(id BIGINT PRIMARY KEY,name TEXT); CREATE TABLE providers(id BIGINT PRIMARY KEY,name TEXT,type TEXT);
    INSERT INTO providers VALUES(1,'Travella','agent'),(2,'Guide Delhi','guide'),(3,'Transport Delhi','transport'),(4,'Other Agency','agent');
    CREATE TABLE services(id BIGSERIAL PRIMARY KEY,provider_id BIGINT,title TEXT,description TEXT,price NUMERIC,category TEXT,images JSONB,availability JSONB,details JSONB,status TEXT,moderation_status TEXT,submitted_at TIMESTAMPTZ,updated_at TIMESTAMPTZ,deleted_at TIMESTAMPTZ);`);
  await db.exec(`ALTER TABLE providers ADD COLUMN location TEXT[] DEFAULT ARRAY['Delhi','Agra']; ALTER TABLE providers ADD COLUMN city_slugs TEXT[] DEFAULT ARRAY['delhi','agra']; CREATE TABLE provider_services(id BIGSERIAL PRIMARY KEY,provider_id BIGINT,category TEXT,is_active BOOLEAN DEFAULT TRUE,details JSONB);`);
  for(const supplier of [2,3])for(const city of ['delhi','agra'])for(const service of require('../utils/providerServiceCatalog').AUTHOR_SUPPLIER_SERVICES)await db.query('INSERT INTO provider_services(provider_id,category,details) VALUES($1,$2,$3)',[supplier,service.id,JSON.stringify({city_slug:city})]);
  const pool={query:async(sql,params)=>{
    if(!params && sql.includes('CREATE TABLE')){await db.exec(sql);return {rows:[],rowCount:0};}
    const r=await db.query(sql,params);return {...r,rowCount:r.rows.length || r.affectedRows || 0};
  }};pool.connect=async()=>({...pool,release(){}});
  const app=express();app.use(express.json());
  app.use('/api/author-tour-projects',createAuthorTourRouter({pool,authenticate:(req,res,next)=>{
    if(!req.headers['x-test-user'])return res.sendStatus(401);
    req.user={id:Number(req.headers['x-test-user']),role:req.headers['x-test-role']||'provider'};next();
  }}));
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const base=`http://127.0.0.1:${server.address().port}/api/author-tour-projects`;
  async function call(user,path='',method='GET',body,expected=200,role='provider'){
    const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(user?{'x-test-user':String(user),'x-test-role':role}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    const t=await r.text();assert.equal(r.status,expected,`${method} ${path}: ${t}`);try{return JSON.parse(t);}catch{return t;}
  }
  try{
    await call(null,'','GET',undefined,401);await call(1,'','GET',undefined,403,'client');
    await db.exec("INSERT INTO providers(id,name,type) VALUES (5,'Hotel','hotel'),(6,'Cafe','restaurant')");
    for(const id of [2,3,5,6]){
      for(const route of ['', '/calculation', '/sourcing-requests', '/for-service/1']){
        const error=await call(id,route,'POST',{...project(),type:'agent'},403);
        assert.equal(error.code,'TOUR_AGENT_REQUIRED');
      }
      assert.deepEqual(await call(id,'/inbox'),[]);
    }
    const image=`data:image/png;base64,${Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.alloc(4096,7)]).toString('base64')}`;
    const p=await call(1,'','POST',{...project(),country:'India',images:[image]},201);
    assert.equal(p.images[0],image);const stamp=await call(1,`/${p.id}/live`);assert.deepEqual(Object.keys(stamp).sort(),['id','revision','updated_at']);await call(2,`/${p.id}/live`,'GET',undefined,404);
    await call(2,`/${p.id}`,'GET',undefined,404);
    const a=await call(1,`/${p.id}/requests`,'POST',{supplier_provider_id:2,component_key:'guide',title:'Guide',day_number:1,period:'day',brief:'14 guests, February'},201);
    const b=await call(1,`/${p.id}/requests`,'POST',{supplier_provider_id:3,component_key:'guide',title:'Alternative',day_number:1,period:'day',brief:'14 guests, February'},201);
    assert.equal((await call(2,'/inbox')).length,1);assert.equal((await call(4,'/inbox')).length,0);
    const inbox=(await call(2,'/inbox'))[0];assert.equal(inbox.program,'Gardens');assert.equal(inbox.markup_value,undefined);
    const q={status:'quoted',net_price:500,price_basis:'group',terms:'Guide only',valid_until:'2099-01-01',confirmed:true,brief_revision:1,currency:'USD'};
    await call(4,`/${p.id}/requests/${a.id}/quote`,'PATCH',q,404);
    await call(2,`/${p.id}/requests/${a.id}/quote`,'PATCH',{...q,brief_revision:0},409);
    await call(2,`/${p.id}/requests/${a.id}/quote`,'PATCH',q);
    const supplierNotifications=await call(2,'/notifications');assert.equal(supplierNotifications.unread,1);assert.equal(supplierNotifications.items[0].kind,'request');assert.equal((await call(4,'/notifications')).unread,0);
    const ownerNotifications=await call(1,'/notifications');assert.equal(ownerNotifications.unread,1);assert.equal(ownerNotifications.items[0].kind,'quote');
    await call(4,'/notifications/'+ownerNotifications.items[0].id+'/read','POST',{});assert.equal((await call(1,'/notifications')).unread,1,'Another account cannot acknowledge owner notifications');
    await call(1,'/notifications/'+ownerNotifications.items[0].id+'/read','POST',{});assert.equal((await call(1,'/notifications')).unread,0);await call(2,'/notifications/read-all','POST',{});assert.equal((await call(2,'/notifications')).unread,0);
    await call(2,`/${p.id}/requests/${a.id}/quote`,'PATCH',q);assert.equal((await call(1,'/notifications')).items.length,1,'Identical replies do not create duplicate notifications');

    await call(3,`/${p.id}/requests/${b.id}/quote`,'PATCH',{...q,net_price:400});
    await call(1,`/${p.id}/requests/${a.id}/select`,'POST',{});
    await call(2,`/${p.id}/requests/${a.id}/quote`,'PATCH',q);assert.equal((await call(1,`/${p.id}`)).requests.find(r=>r.id===a.id).selected,true,'Identical supplier retry preserves organiser selection');
    await call(1,`/${p.id}/requests/${b.id}/select`,'POST',{});
    let detail=await call(1,`/${p.id}`);assert.equal(detail.requests.filter(r=>r.selected).length,1);assert.equal(detail.calculation.net,550);
    await call(2,`/${p.id}/marketplace-draft`,'POST',{},403);
    await call(4,`/${p.id}/marketplace-draft`,'POST',{},404);
    const card=await call(1,`/${p.id}/marketplace-draft`,'POST',{});
    assert.equal((await call(1,'/catalog')).length,0);
    const service=(await db.query('SELECT * FROM services WHERE id=$1',[card.service_id])).rows[0];
    assert.equal(service.status,'draft');assert.equal(service.details.netPrice,detail.calculation.per_person);assert.equal(service.details.markup_value,undefined);
    assert.equal(service.images[0],image,'Uploaded photo survives applying calculation to Marketplace card');
    // Saving the total uses saved image references, keeping the HTTP request small
    // without removing photographs, supplier conditions or manual translations.
    detail=await call(1,`/${p.id}`);
    const translations={fields:{title:{sourceText:'Seven Love Stories',sourceLanguage:'en',translations:{en:'Seven Love Stories',ru:'Семь историй любви',uz:'Yetti sevgi hikoyasi'},manual:{ru:{text:'Семь историй любви',sourceText:'Seven Love Stories'}}}}};
    const priceBody={project_id:p.id,service_id:card.service_id,revision:detail.revision,project:{...project(),country:detail.country,images:['saved-service-image:0'],markup_value:21},card_details:{authorTranslations:translations}};
    assert.ok(Buffer.byteLength(JSON.stringify(priceBody))<4096);
    const repriced=await call(1,'/calculation','POST',priceBody);
    const repricedService=(await db.query('SELECT * FROM services WHERE id=$1',[card.service_id])).rows[0];
    assert.equal(repricedService.details.netPrice,repriced.calculation.per_person);
    assert.equal(repricedService.details.grossPrice,repriced.calculation.per_person);
    assert.deepEqual(repricedService.images,service.images);
    assert.deepEqual(repricedService.details.authorTranslations,translations);
    const preserved=await call(1,`/${p.id}`);
    assert.deepEqual(preserved.requests,detail.requests,'Repricing never rewrites supplier NET, terms or selections');
    assert.equal(preserved.pax,14);
    assert.deepEqual(preserved.days,detail.days);
    await call(4,'/calculation','POST',{...priceBody,revision:preserved.revision},400);
    await call(1,'/calculation','POST',{...priceBody,revision:preserved.revision,project:{...priceBody.project,images:['saved-service-image:99']}},400);
    await db.query("UPDATE services SET status='published',moderation_status='approved' WHERE id=$1",[card.service_id]);
    let catalog=await call(4,'/catalog');assert.equal(catalog.length,1);assert.equal(catalog[0].own_cost,undefined);
    const oldPrice=catalog[0].price;
    // A metadata-only draft autosave must preserve a ready price snapshot.
    const unchanged=await call(1,'/'+p.id);const meta=await call(1,'/calculation','POST',{save_draft:true,project_id:p.id,service_id:card.service_id,revision:unchanged.revision,draft_step:6,project:unchanged,card_details:{}});const stillReady=await call(1,'/'+p.id);assert.ok(stillReady.publication_snapshot);assert.equal(stillReady.publication_snapshot.price,oldPrice);
    await db.query("UPDATE services SET status='published',moderation_status='approved' WHERE id=$1",[meta.service_id]);
    detail=await call(1,`/${p.id}`);
    await call(1,`/${p.id}`,'PATCH',{...detail,own_cost:1000});
    assert.equal((await call(4,'/catalog'))[0].price,oldPrice,'Published snapshot must not drift');
    await call(1,`/${p.id}`,'PATCH',{...detail,title:'stale'},409);
    detail=await call(1,`/${p.id}`);
    await call(1,`/${p.id}`,'PATCH',{...detail,pax:12,currency:'INR'});
    detail=await call(1,`/${p.id}`);assert.equal(detail.calculation.ready,false);assert.equal(detail.requests.some(r=>r.selected),false);
    await call(2,`/${p.id}/requests/${a.id}/quote`,'PATCH',q,409);
    await call(1,`/${p.id}/marketplace-draft`,'POST',{},400);
    // Revocation/archival of existing marketplace card immediately removes catalog entry.
    await db.query("UPDATE services SET deleted_at=NOW() WHERE id=$1",[card.service_id]);assert.equal((await call(4,'/catalog')).length,0);
    // Incomplete drafts retain private pricing inputs without publishing a tariff.
    const draftId=require('crypto').randomUUID();
    const draftBody={save_draft:true,draft_step:3,project_id:draftId,revision:0,project:{title:'',currency:'USD',pax:14,days:[],images:[],markup_value:17},supplier_quote:{net_price:1200,price_basis:'',supplier_name:'Private supplier'},draft_sourcing:{bulk:{id:2,name:'Supplier B'},choices:{'tour:hotel:1-1:ae2b8a32b89b':{checked:true,supplier:{id:2,name:'Supplier B'},note:'Private sourcing note'}}},card_details:{description:'Work in progress'}};
    const draft=await call(1,'/calculation','POST',draftBody);
    let savedDraft=await call(1,'/'+draftId);assert.equal(savedDraft.draft_state.step,3);assert.equal(savedDraft.draft_state.supplier_quote.net_price,1200);assert.equal(savedDraft.draft_state.supplier_quote.price_basis,'');assert.equal(savedDraft.requests.length,0);assert.equal(savedDraft.draft_state.sourcing.choices['tour:hotel:1-1:ae2b8a32b89b'].note,'Private sourcing note');assert.equal(savedDraft.publication_snapshot,null);
    const draftCard=(await db.query('SELECT * FROM services WHERE id=$1',[draft.service_id])).rows[0];assert.equal(draftCard.status,'draft');assert.equal(draftCard.details.authorDraftStep,3);assert.equal(draftCard.details.supplier_quote,undefined);assert.equal(draftCard.details.draft_state,undefined);assert.equal(draftCard.details.netPrice,0);
    await call(4,'/calculation','POST',{...draftBody,revision:savedDraft.revision},404);
    const again=await call(1,'/calculation','POST',{...draftBody,revision:savedDraft.revision,service_id:draft.service_id,draft_step:4});assert.equal(again.service_id,draft.service_id);
    await call(1,'/calculation','POST',{...draftBody,revision:0},409);
    savedDraft=await call(1,'/'+draftId);
    await call(1,'/calculation','POST',{...draftBody,save_draft:false,revision:savedDraft.revision,project:{...draftBody.project,title:'Complete estimate'},supplier_quote:{net_price:1200,price_basis:'group'}});
    savedDraft=await call(1,'/'+draftId);assert.equal(savedDraft.draft_state,null);assert.equal(savedDraft.requests.length,1);assert.equal(savedDraft.publication_snapshot,null);
    const structuredId=require('crypto').randomUUID(),structuredDays=[{day:1,location:'Delhi',items:['Morning walk','Evening dinner']}];
    const structured=await call(1,'/calculation','POST',{save_draft:true,project_id:structuredId,revision:0,project:{title:'Structured programme',currency:'USD',pax:14,days:[{city:'Delhi',daytime:'Morning walk\\nEvening dinner',evening:''}]},card_details:{programDays:structuredDays,authorTranslations:{fields:{'program.0.item.0':{sourceText:'Morning walk',translations:{ru:'Утренняя прогулка',en:'Morning walk',uz:'Ertalabki sayr'}}}}}});
    const structuredCard=(await db.query('SELECT details FROM services WHERE id=$1',[structured.service_id])).rows[0];assert.deepEqual(structuredCard.details.programDays,structuredDays);assert.equal(structuredCard.details.authorTranslations.fields['program.0.item.0'].translations.uz,'Ertalabki sayr');
    // Private, append-only content history keeps originals and individual language versions.
    const saveContent=async(title,text,restore)=>{const now=await call(1,'/'+structuredId);return call(1,'/calculation','POST',{save_draft:true,project_id:structuredId,service_id:structured.service_id,revision:now.revision,project:{...now,title},card_details:{programDays:structuredDays,authorRootDescription:'Public card description',authorContentRestore:restore,authorTranslations:{fields:{title:{sourceText:title,sourceLanguage:'ru',translations:{ru:title,en:text},manual:{en:{text,sourceText:title}}}}}}});};
    await saveContent('Version A','English A');await saveContent('Version B','English B');
    let history=await call(1,'/'+structuredId+'/content-history?field=title&language=en');assert.equal(history.versions[0].source,'Version B');assert.equal(history.versions[0].translation,'English B');const versionA=history.versions.find(x=>x.source==='Version A');assert.ok(versionA);assert.equal(versionA.project_id,structuredId);
    const historyCount=Number((await db.query('SELECT COUNT(*) AS n FROM author_tour_content_versions WHERE project_id=$1',[structuredId])).rows[0].n);await saveContent('Version B','English B');assert.equal(Number((await db.query('SELECT COUNT(*) AS n FROM author_tour_content_versions WHERE project_id=$1',[structuredId])).rows[0].n),historyCount);
    await call(2,'/'+structuredId+'/content-history?field=title&language=en','GET',undefined,404);await call(1,'/'+structuredId+'/content-history?field=own_cost&language=en','GET',undefined,400);assert.ok((await call(1,'/'+structuredId+'/content-history-fields')).includes('program.0.item.0'));
    const token=require('crypto').randomUUID();await saveContent('Version A','English B',{id:versionA.id,field:'title',kind:'source',language:'en',token});history=await call(1,'/'+structuredId+'/content-history?field=title&language=en');assert.equal(history.versions[0].kind,'restore_source');assert.equal(String(history.versions[0].restored_from),versionA.id);assert.ok(history.versions.some(x=>x.source==='Version B'));
    const noopToken=require('crypto').randomUUID(),noopMarker={id:versionA.id,field:'title',kind:'source',language:'en',token:noopToken};await saveContent('Version A','English B',noopMarker);const noOpCount=Number((await db.query('SELECT COUNT(*) AS n FROM author_tour_content_versions WHERE project_id=$1',[structuredId])).rows[0].n);await saveContent('Version A','English B',noopMarker);assert.equal(Number((await db.query('SELECT COUNT(*) AS n FROM author_tour_content_versions WHERE project_id=$1',[structuredId])).rows[0].n),noOpCount);
    await saveContent('Version B','English A',{id:versionA.id,field:'title',kind:'translation',language:'en',token:require('crypto').randomUUID()});history=await call(1,'/'+structuredId+'/content-history?field=title&language=en');assert.equal(history.versions[0].kind,'restore_translation');assert.equal(history.versions[0].source,'Version B');assert.equal(history.versions[0].translation,'English A');assert.equal(history.versions[0].manual,true);
    const rawHistory=(await db.query('SELECT content FROM author_tour_content_versions WHERE project_id=$1 ORDER BY id DESC LIMIT 1',[structuredId])).rows[0].content;assert.equal(rawHistory.fields.own_cost,undefined);assert.equal(rawHistory.fields.markup_value,undefined);
    for(let i=0;i<32;i++)await saveContent('Page '+i,'EN '+i);history=await call(1,'/'+structuredId+'/content-history?field=title&language=en');assert.equal(history.versions.length,30);assert.ok(history.next);const earlier=await call(1,'/'+structuredId+'/content-history?field=title&language=en&before='+history.next);assert.ok(earlier.versions.length>0);assert.ok(BigInt(earlier.versions[0].id)<BigInt(history.next));
  }finally{await new Promise(r=>server.close(r));await db.close();}
});

test('incomplete element calculation lists named missing meals and keeps fourteen-guest totals',()=>{
 const p={...project(),own_cost:0,reserve_cost:0,included:'Входные билеты; Обеды и ужины',sourcing_context:{startDate:'2027-02-11'}};
 const plan=require('../utils/authorTourRequestPlan').buildRequestPlan(p,p.sourcing_context);
 const entry=plan.find(x=>x.kind==='entry_fees');
 const c=calculateProject(p,[quote({component_key:entry.key,net_price:2,price_basis:'person',request_context:{source:'tour_elements'}})]);
 assert.equal(c.supplier_net,28);assert.equal(c.ready,false);
 assert.ok(c.missing_details.some(x=>/Обеды|ужины|Питание/.test(x.title)));
 assert.ok(c.missing_details.every(x=>x.key&&x.title&&!x.title.startsWith('tour:')));
 assert.equal(c.missing_details.length,c.missing.length);
 const complete=calculateProject(p,plan.filter(x=>x.selected).map((x,i)=>quote({id:String(i),component_key:x.key,net_price:2,price_basis:'person',request_context:{source:'tour_elements'}})));
 assert.equal(complete.ready,true);assert.deepEqual(complete.missing_details,[]);
});
