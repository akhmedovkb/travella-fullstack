const {PGlite}=require('@electric-sql/pglite');
const {scan,report,ensureOps}=require('../utils/moderationOperations');
const assert=require('node:assert/strict');
(async()=>{
 const pg=new PGlite();
 await pg.exec(`CREATE TABLE providers(id serial primary key,name text,updated_at timestamptz DEFAULT now());
 INSERT INTO providers DEFAULT VALUES;
 CREATE TABLE services(id serial primary key,provider_id int default 1,net_price numeric,gross_price numeric,currency text,category text,updated_at timestamptz default now(),submitted_at timestamptz,deleted_at timestamptz,details jsonb,status text default 'pending', moderation_status text,expiration_at timestamptz,approved_at timestamptz,approved_by int,published_at timestamptz,rejected_at timestamptz,rejected_by int,rejected_reason text);
 INSERT INTO services(category,details) VALUES ('refused_tour','{"proofReviewStatus":"approved","hotel":"Test","directionFrom":"TAS","directionTo":"MLE","startDate":"2027-03-10","endDate":"2027-03-17"}');
 INSERT INTO services(category,details) SELECT category,details FROM services;`);
 const db={query:async(sql,args)=>{const r=await pg.query(sql,args);return {...r,rowCount:r.affectedRows}}};
 const ids=new Set(['1']);
 assert.equal((await scan(db,ids))[1].duplicates.length,1);
 await pg.exec("UPDATE services SET gross_price=1000+id,net_price=900+id,currency='USD'");
 const checkPrices=(await scan(db,ids))[1];
 assert.equal(checkPrices.providerId,1);
 assert.deepEqual(checkPrices.duplicates[0].changes.map(c=>[c.role,c.previous,c.value]),[['gross',1002,1001],['net',902,901]]);
 await pg.exec('UPDATE services SET deleted_at=now() WHERE id=2');
 const check=(await scan(db,ids))[1];
 assert.deepEqual(check.duplicates,[]);
 await ensureOps(db);
 await report(db,7);
 await pg.exec(`INSERT INTO moderation_activity(actor_id,service_id,operation,code,created_at) VALUES (4,1,'open','ok',now()-interval '90 seconds'),(4,1,'save','409',now());
 INSERT INTO service_moderation_events(actor_id,service_id,action) VALUES (4,1,'approved_clean');`);
 const data=await report(db,7);
 assert.equal(data.errors.length,1);assert.equal(+data.stats[0].seconds,90);assert.equal(+data.stats[0].approved,1);
 assert.equal(+data.suppliers[0].quality,100);
 await pg.exec(`WITH request AS (
 INSERT INTO service_moderation_events(service_id,action,reason_code,created_at)
 VALUES(2,'correction_requested','BAD_PRICE',now()-interval '3 hours') RETURNING id)
 INSERT INTO service_moderation_events(service_id,action,meta)
 SELECT 2,'correction_resubmitted',jsonb_build_object('requestId',id) FROM request;
 INSERT INTO service_moderation_events(service_id,action) VALUES(2,'approved');`);
 const [supplier]=(await report(db,7)).suppliers;
 assert.equal(+supplier.quality,50);
 assert.equal(+supplier.hours,3);
 assert.equal(supplier.common_reason,'BAD_PRICE');
 await pg.exec("INSERT INTO services(submitted_at,expiration_at) VALUES(now()-interval '2 days',now()-interval '1 hour'),(now(),now()-interval '1 hour')");
 const summary=await report(db,7);
 assert.equal(summary.daily.length,7);
 assert.equal(summary.daily.reduce((n,d)=>n+Number(d.expired),0),1);
 assert.equal(summary.daily.reduce((n,d)=>n+Number(d.approved),0),2);
 assert.equal(summary.reasons[0].code,'BAD_PRICE');
 assert.equal(+data.stats[0].samples,1);
 const ledger=require('../utils/moderationBroadcasts');
 db.connect=async()=>({...db,release(){}});
 const jobs=[{chatId:11},{chatId:22}];
 const first=await ledger.claim(db,1,jobs);
 await ledger.finish(db,first.id,1,[22]);
 const info=await ledger.overview(db,1,async()=>({chatIds:[11,22],providerChatIds:[22]}));
 assert.equal(info.clients,1);
 assert.equal(info.history[0].eligible,1);
 assert.equal(info.history[0].failed_ids,undefined);
 const retry=await ledger.claim(db,1,jobs,first.id);
 assert.deepEqual(retry.jobs,[jobs[1]]);
 await ledger.finish(db,retry.id,1,[]);
 await assert.rejects(ledger.claim(db,1,jobs,first.id),/STALE/);
 await assert.rejects(ledger.claim(db,1,jobs,retry.id),/NO_FAILED/);
 const src=require('fs').readFileSync(require.resolve('../routes/adminRoutes'),'utf8');
 const start=src.indexOf('`UPDATE services',src.indexOf('const batch = body.batch'));
 const query=src.slice(start+1,src.indexOf('`',start+1));
 const provider=(await db.query(`SELECT to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') v FROM providers`)).rows[0].v;
 for(const [v,p,n] of [['stale',provider,0],[check.version,'stale',0],[check.version,provider,1],[check.version,provider,0]]){
   assert.equal((await db.query(query,[1,4,v,p])).rows.length,n);
 }
 await pg.close();console.log("Operations SQL PASS");
})().catch(e=>{console.error(e.message);process.exitCode=1});