const {PGlite}=require('@electric-sql/pglite');
const assert=require('node:assert/strict');
const {searchLeads}=require('../services/searchLeads');
(async()=>{
 const pg=new PGlite();
 try{
 await pg.exec(`CREATE TABLE services(id int,provider_id int,title text,details jsonb);
 CREATE TABLE providers(id int,name text);
 INSERT INTO providers VALUES(1,'Example');
 INSERT INTO services VALUES(12,1,'Tour','{"directionTo":"Phuket"}'),(13,1,'Offer','{"directionTo":"Dubai"}');
 CREATE TABLE activity_events(event_name text,source text,created_at timestamptz,service_id bigint,provider_id bigint,meta jsonb);`);
 const add=(visit,channel,event,id=null,age=0)=>pg.query("INSERT INTO activity_events VALUES($1,'web_seo',now()-$2::int*interval '1 day',$3,NULL,$4)",['seo_'+event,age,id,JSON.stringify({visit,channel,landing:'/ru/services/12',phone:'HIDDEN'})]);
 const visit='visit001';
 for(const name of ['visit','service_view','contact_phone','contact_phone','lead_submit','booking_submit'])await add(visit,'organic_google',name,12);
 await add(visit,'organic_google','service_view',13);
 await add('visit002','paid_yandex','contact_telegram',13);
 await add('visit003','direct','lead_submit');
 await add('visit004','paid_google','visit',null,8);
 await add(null,'organic_google','lead_submit');
 const {rows}=await searchLeads(pg,7);
 const current=rows.find(r=>r.channel==='all'&&r.kind==='total'&&!r.previous);
 assert.deepEqual([current.visits,current.views,current.contacts,current.converted,current.phone,current.telegram,current.leads,current.bookings],[2,1,2,1,2,1,1,1]);
 assert.equal(rows.find(r=>r.channel==='all'&&r.previous).visits,1);
 assert.equal(rows.find(r=>r.channel==='organic_google'&&r.kind==='provider').label,'Example');
 assert.equal(rows.find(r=>r.kind==='destination'&&r.channel==='all').label,'Phuket');
 assert.equal(rows.find(r=>r.kind==='service'&&r.channel==='paid_yandex').label,'Offer');
 assert.ok(!JSON.stringify(rows).includes('HIDDEN'));
 assert.equal((await searchLeads(pg,'bad')).days,30);
 console.log('SEO lead SQL PASS');
 }finally{await pg.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
