const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const {Fraction,convert,calculate}=require('../utils/donasRdCost');
const {version,portion}=require('../utils/donasRdValidation');
const {createStore}=require('../utils/donasRdStore');
const base={document_id:'1',bible_revision:1,section_key:'bible-03',product_key:'original',title:'Original',status:'rd',output_qty:'750',output_unit:'g',output_confirmed:true,change_note:'R&D test',components:[{label:'Chicken',ingredient_id:'1',qty:'1',unit:'kg'}]};
test('exact COGS arithmetic and compatible unit conversions',()=>{
  assert.equal(Fraction.from('0.1').add(Fraction.from('0.2')).fixed(),'0.300000');
  assert.equal(Fraction.from('1').div(Fraction.from('3')).mul(Fraction.from('3')).fixed(),'1.000000');
  assert.equal(convert('0.14','kg','g').fixed(),'140.000000');
  assert.equal(convert('250','ml','l').fixed(),'0.250000');
  assert.equal(convert('1','g','ml'),null);assert.equal(convert('1','pcs','g'),null);
});
test('drafts may contain unknown amounts, but invalid and approved-incomplete recipes are rejected',()=>{
  assert.equal(version({...base,output_qty:'',output_confirmed:false,components:[{label:'Unknown',qty:'',unit:'g'}]},true).components[0].qty,null);
  for(const change of [{components:[]},{components:[{label:'a',qty:'-1',unit:'g'}]},{components:[{label:'a',qty:'1',unit:'g',ingredient_id:1,child_recipe_id:2,child_revision:1}]},{output_qty:'0'},{output_confirmed:'yes'},{product_key:'Bad KEY'},{output_unit:'kg'},{components:[{label:'a',qty:'1e5',unit:'g'}]},{status:'approved',output_confirmed:false},{status:'approved',components:[{label:'Unknown',qty:'1',unit:'g'}]}])assert.throws(()=>version({...base,...change},true));
  assert.throws(()=>portion({portion_qty:'1',portion_unit:'oz'}));
});

test('R&D SQL/API, immutable versions and price snapshots with read-only operational tables', {skip:!process.env.DONAS_TEST_PGLITE&&!process.env.DONAS_TEST_DATABASE_URL},async()=>{
  let engine,pool,server;
  if(process.env.DONAS_TEST_DATABASE_URL)pool=new(require('pg').Pool)({connectionString:process.env.DONAS_TEST_DATABASE_URL});
  else {
    engine=new(require('@electric-sql/pglite').PGlite)();let queue=Promise.resolve();
    pool={async connect(){const previous=queue;let release;queue=new Promise(r=>{release=r;});await previous;return{query:(sql,p)=>engine.query(sql,p),release};},async query(sql,p){const c=await this.connect();try{return await c.query(sql,p);}finally{c.release();}},end:()=>engine.close()};
  }
  const exec=sql=>engine?engine.exec(sql):pool.query(sql);
  const fixtures=`CREATE TABLE donas_ingredients(id integer PRIMARY KEY,slug text NOT NULL,name text NOT NULL,unit text NOT NULL,pack_size numeric NOT NULL,pack_price numeric NOT NULL,is_active boolean NOT NULL,is_archived boolean NOT NULL,updated_at timestamptz NOT NULL DEFAULT now());
    INSERT INTO donas_ingredients(id,slug,name,unit,pack_size,pack_price,is_active,is_archived) VALUES
      (1,'donas-dosas','Chicken','g',1000,30000,true,false),(2,'donas-dosas','Spice','g',100,5000,true,false),(3,'other','Other tenant','g',1,1,true,false),
      (4,'donas-dosas','Archived','g',100,5000,true,true),(5,'donas-dosas','Unknown price','g',100,0,true,false),(6,'donas-dosas','Oil','ml',1000,20000,true,false);
    CREATE TABLE donas_menu_items(id integer PRIMARY KEY,name text,category text,is_active boolean,price numeric,sell_price numeric);
    INSERT INTO donas_menu_items VALUES (1,'Existing dish','dosa',true,50000,50000);
    CREATE TABLE donas_menu_item_components(id serial PRIMARY KEY,menu_item_id integer,ingredient_id integer,qty numeric,unit text);
    INSERT INTO donas_menu_item_components(menu_item_id,ingredient_id,qty,unit) VALUES (1,1,200,'g');
    CREATE TABLE donas_sales(id integer,cogs_total numeric);INSERT INTO donas_sales VALUES (1,10000);
    CREATE TABLE donas_inventory_ledger(id integer,qty_out numeric);INSERT INTO donas_inventory_ledger VALUES (1,200);
    CREATE TABLE donas_finance_months(id integer,revenue numeric,cogs numeric);INSERT INTO donas_finance_months VALUES (1,50000,10000);
    CREATE TABLE donas_cogs(id integer,menu_item_id integer,total_cost numeric,created_at timestamptz DEFAULT now());INSERT INTO donas_cogs(id,menu_item_id,total_cost) VALUES (1,1,10000);`;
  try{
    await exec(fixtures);
    await exec(fs.readFileSync(path.join(__dirname,'../migrations/20261128_donas_knowledge.sql'),'utf8'));
    const knowledge=require('../utils/donasKnowledgeStore').createStore(pool);
    const bible=await knowledge.initialize('product-bible','tester');
    const concept=await knowledge.initialize('business-concept','tester');
    const rdSql=fs.readFileSync(path.join(__dirname,'../migrations/20261128_donas_rd.sql'),'utf8');
    await exec(rdSql);await exec(rdSql);
    const fixedSource={document_id:bible.document_id,bible_revision:bible.revision,section_key:'bible-03'};
    const make=(changes={})=>({...base,...fixedSource,...changes});
    const before={};const operational=['donas_menu_items','donas_menu_item_components','donas_sales','donas_inventory_ledger','donas_finance_months','donas_cogs'];
    for(const name of operational)before[name]=(await pool.query(`SELECT * FROM ${name}`)).rows;
    // Enforce the boundary in PostgreSQL, not merely by assertions on source text.
    await exec(`CREATE ROLE donas_rd_test;
      GRANT USAGE ON SCHEMA public TO donas_rd_test;
      GRANT SELECT ON ALL TABLES IN SCHEMA public TO donas_rd_test;
      GRANT INSERT,UPDATE,DELETE ON donas_rd_recipes,donas_rd_recipe_versions,donas_rd_recipe_components,donas_rd_cogs_previews TO donas_rd_test;
      GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO donas_rd_test;`);
    const leasedPool={async connect(){const c=await pool.connect();await c.query('SET ROLE donas_rd_test');return{query:(s,p)=>c.query(s,p),release:()=>{c.query('RESET ROLE').finally(()=>c.release());}};},async query(s,p){const c=await this.connect();try{return await c.query(s,p);}finally{c.release();}}};
    const store=createStore(leasedPool);
    assert.equal((await store.ingredients()).length,5);assert.equal((await store.sources()).length,1);
    assert.equal((await store.menuItems())[0].name,'Existing dish');
    assert.equal((await store.existingRecipe(1)).components[0].qty,'200');
    assert.equal((await store.existingRecipe(1)).latest_cogs.total_cost,'10000');
    await assert.rejects(store.create(make({document_id:concept.document_id}), 'a'),{status:404});
    await assert.rejects(store.create(make({section_key:'absent'}),'a'),{status:404});
    await assert.rejects(store.create(make({components:[{label:'wrong',ingredient_id:3,qty:'1',unit:'g'}]}),'a'),{status:400});
    const chicken=await store.create(make(),'a');assert.equal(chicken.revision,1);
    await assert.rejects(store.create(make(),'a'),{status:409});
    const p={portion_qty:'140',portion_unit:'g',selling_price:'35000'};
    const c1=await store.preview(chicken.recipe_id,1,p);
    assert.equal(c1.complete,true);assert.equal(c1.batch_cost,'30000.000000');assert.equal(c1.portion_cost,'5600.000000');assert.equal(c1.cost_percent,'16.000000');
    assert.equal((await store.preview(chicken.recipe_id,1,{...p,portion_unit:'ml'})).complete,false);
    const saved=await store.saveCalculation(chicken.recipe_id,1,{...p,expected_fingerprint:c1.fingerprint},'a');
    assert.equal(saved.snapshot.ingredient_prices[0].pack_price,'30000');
    assert.equal((await store.saveCalculation(chicken.recipe_id,1,{...p,expected_fingerprint:c1.fingerprint},'a')).id,saved.id);
    await pool.query("UPDATE donas_ingredients SET pack_price=40000,updated_at=now() WHERE id=1");
    await assert.rejects(store.saveCalculation(chicken.recipe_id,1,{...p,expected_fingerprint:c1.fingerprint},'a'),{status:409});
    assert.equal((await store.calculations(chicken.recipe_id,1))[0].snapshot.portion_cost,'5600.000000');
    const c2=await store.preview(chicken.recipe_id,1,p);assert.equal(c2.portion_cost,'7466.666667');
    assert.equal((await store.calculations(chicken.recipe_id,1)).length,1);
    await pool.query('UPDATE donas_ingredients SET pack_price=30000 WHERE id=1');
    const parent=await store.create(make({product_key:'roll',title:'Roll',output_qty:'300',menu_item_id:1,components:[
      {label:'Tikka',child_recipe_id:chicken.recipe_id,child_revision:1,qty:'140',unit:'g'},
      {label:'Spice',ingredient_id:2,qty:'10',unit:'g'},
    ]}),'a');
    const pc=await store.preview(parent.recipe_id,1,{portion_qty:'300',portion_unit:'g'});
    assert.equal(pc.portion_cost,'6100.000000');assert.equal(pc.recipes.length,2);
    const changed=await store.save(chicken.recipe_id,make({expectedRevision:1,output_qty:'500'}),'b');
    assert.equal(changed.revision,2);assert.equal((await store.preview(parent.recipe_id,1,{portion_qty:'300',portion_unit:'g'})).portion_cost,'6100.000000');
    const calls=await Promise.allSettled([store.save(chicken.recipe_id,make({expectedRevision:2}),'c'),store.save(chicken.recipe_id,make({expectedRevision:2}),'d')]);
    assert.equal(calls.filter(c=>c.status==='fulfilled').length,1);assert.equal(calls.find(c=>c.status==='rejected').reason.status,409);
    assert.equal((await store.history(chicken.recipe_id,3))[0].revision,2);
    const nextBible=await knowledge.save('product-bible',{...bible,expectedRevision:1,change_note:'New document version'},'a');
    const latest=await store.get(chicken.recipe_id);
    await store.save(chicken.recipe_id,make({expectedRevision:latest.current_revision,bible_revision:nextBible.revision}),'a');
    const originalLinks=await store.list({document_id:bible.document_id,bible_revision:1,section_key:'bible-03'});
    assert.equal(originalLinks.find(r=>r.id===chicken.recipe_id).bible_revision,1);
    assert.equal((await store.list({document_id:bible.document_id,bible_revision:2})).length,1);
    const approvedBible=await knowledge.save('product-bible',{...nextBible,status:'approved',sections:nextBible.sections.map(s=>({...s,status:'approved'})),expectedRevision:2,change_note:'Approved source'},'a');
    const approved=await store.create(make({product_key:'approved',status:'approved',bible_revision:approvedBible.revision}),'a');
    await assert.rejects(store.save(approved.recipe_id,make({status:'approved',bible_revision:approvedBible.revision,expectedRevision:1}),'a'),{status:409});
    assert.equal((await store.save(approved.recipe_id,make({status:'draft',expectedRevision:1}),'a')).revision,2);
    assert.equal((await store.get(approved.recipe_id,1)).status,'approved');
    await assert.rejects(store.create(make({product_key:'wrong-approval',status:'approved'}),'a'),{status:400});
    await assert.rejects(store.create(make({product_key:'wrong-unit-approval',status:'approved',bible_revision:approvedBible.revision,components:[{label:'Chicken',ingredient_id:1,qty:'1',unit:'ml'}]}),'a'),{status:400});
    // Missing quantities, yields, prices, inactive ingredients and unknown links cannot become a saved COGS.
    const cases=[
      {output_qty:null,output_confirmed:false,code:'unknown_yield'},
      {components:[{label:'Unknown amount',ingredient_id:1,qty:'',unit:'g'}],code:'unknown_quantity'},
      {components:[{label:'Unknown link',qty:'1',unit:'g'}],code:'unresolved'},
      {components:[{label:'Archived',ingredient_id:4,qty:'1',unit:'g'}],code:'inactive_ingredient'},
      {components:[{label:'Price',ingredient_id:5,qty:'1',unit:'g'}],code:'missing_price'},
      {components:[{label:'Oil mass',ingredient_id:6,qty:'1',unit:'g'}],code:'unit_mismatch'},
    ];
    for(let index=0;index<cases.length;index++){
      const {code,...changes}=cases[index];const r=await store.create(make({product_key:`incomplete-${index}`,...changes}),'a');
      const calculation=await store.preview(r.recipe_id,1,p);assert.equal(calculation.complete,false);assert.equal(calculation.portion_cost,null);assert.ok(calculation.blockers.some(b=>b.code===code));
      await assert.rejects(store.saveCalculation(r.recipe_id,1,{...p,expected_fingerprint:calculation.fingerprint},'a'),{status:400});
    }
    await assert.rejects(store.save(chicken.recipe_id,make({expectedRevision:4,components:[{label:'Self',child_recipe_id:chicken.recipe_id,child_revision:1,qty:'1',unit:'g'}]}),'a'),{status:400});
    // Immutable snapshots and no permission to mutate operational data.
    await assert.rejects(leasedPool.query("UPDATE donas_rd_recipe_versions SET title='tamper'"),/immutable/i);
    await assert.rejects(leasedPool.query('DELETE FROM donas_rd_recipe_components'),/immutable/i);
    await assert.rejects(leasedPool.query('UPDATE donas_rd_cogs_previews SET fingerprint=\'tamper\''),/immutable/i);
    await assert.rejects(leasedPool.query('UPDATE donas_ingredients SET pack_price=1'),/permission denied/i);
    await assert.rejects(leasedPool.query('UPDATE donas_finance_months SET cogs=0'),/permission denied/i);
    for(const name of operational)assert.deepEqual((await pool.query(`SELECT * FROM ${name}`)).rows,before[name]);
    // Exact graph cycle protection, even against a malformed external resolver.
    const fake={async query(sql){return{rows:sql.includes('components')?[{label:'loop',child_recipe_id:'1',child_revision:1,qty:'1',unit:'g'}]:[{title:'loop',status:'rd',output_qty:'1',output_unit:'g',output_confirmed:true}]};}};
    assert.ok((await calculate(fake,'1',1,p)).blockers.some(b=>b.code==='cycle'));
    // Route auth/validation and read/write response shape.
    const express=require('express');const {createRouter}=require('../routes/adminDonasRdRoutes');
    const app=express();app.use(express.json());app.use('/rd',createRouter(store,(req,res,next)=>req.headers['x-user']?(req.user={id:'api'},next()):res.sendStatus(401),(req,res,next)=>req.headers['x-admin']==='yes'?next():res.sendStatus(403)));
    server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const url=`http://127.0.0.1:${server.address().port}/rd`;
    const headers={'x-user':'1','x-admin':'yes','Content-Type':'application/json'};
    for(const [route,method] of [['/ingredients','GET'],['/sources','GET'],['/recipes','GET'],['/recipes','POST'],[`/recipes/${chicken.recipe_id}/versions`,'POST'],[`/recipes/${chicken.recipe_id}/versions/1/preview`,'POST'],[`/recipes/${chicken.recipe_id}/versions/1/calculations`,'POST']]){
      assert.equal((await fetch(url+route,{method})).status,401);assert.equal((await fetch(url+route,{method,headers:{'x-user':'1'}})).status,403);
    }
    assert.equal((await fetch(`${url}/recipes/abc`,{headers})).status,400);
    const apiPreview=await fetch(`${url}/recipes/${parent.recipe_id}/versions/1/preview`,{method:'POST',headers,body:JSON.stringify({portion_qty:'300',portion_unit:'g'})});
    assert.equal(apiPreview.status,200);assert.equal((await apiPreview.json()).calculation.portion_cost,'6100.000000');
    assert.equal((await fetch(`${url}/recipes/${parent.recipe_id}/versions/1/calculations`,{method:'POST',headers,body:'{}'})).status,400);
    const linked=await(await fetch(`${url}/recipes?document_id=${bible.document_id}&bible_revision=1&section_key=bible-03`,{headers})).json();assert.ok(linked.items.length>=2);
  }finally{if(server)await new Promise(r=>server.close(r));await pool.end();}
});
