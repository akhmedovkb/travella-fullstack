// Run from backend/scripts with @electric-sql/pglite installed. Uses an in-memory database only.
const {PGlite}=require('@electric-sql/pglite');
const {workspace,recordPrevious}=require('../utils/moderationWorkspace');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
(async()=>{
 const pg=new PGlite();
 await pg.exec("CREATE TABLE services(id serial primary key, category text, updated_at timestamptz,deleted_at timestamptz); INSERT INTO services(category,updated_at) VALUES ('refused_tour','2026-12-16T10:00:00Z')");
 const db={query:async(sql,args)=>{const r=await pg.query(sql,args);return {...r,rowCount:r.affectedRows}},release(){}};
 const handler=workspace({...db,connect:async()=>db});
 const sessions=[randomUUID(),randomUUID(),randomUUID()];
 const version='2026-12-16T10:00:00.000000Z';
 async function call(action,user=1,extra={},expected=200){
 let status=200,data;
 await handler({user:{id:user},params:{id:'1'},body:{action,version,session:sessions[user],...extra}},
 {set(){},status(n){status=n;return this},json(d){data=d},sendStatus(n){status=n}});
 assert.equal(status,expected,action+' status '+status);return data;
 }
 const snapshot={form:{category:'refused_tour',title:'Draft'},rows:[],images:[]};
 assert.deepEqual((await call('open')).editors,[]);
 const {revision}=await call('save',1,{snapshot});
 const other=await call('open',2);
 assert.deepEqual(other.editors,['1']);assert.equal(other.draft,undefined);
 assert.deepEqual((await call('open',1,{session:sessions[0]})).draft.payload.snapshot,snapshot);
 await call('save',1,{snapshot},409);
 await call('discard',2,{revision},409);
 await call('save',1,{snapshot,revision});
 await call('discard',1,{revision},409);
 await call('leave',2);
 assert.deepEqual((await call('pulse')).editors,['1']);
 await recordPrevious(db,{id:1,category:'refused_tour',title:'BEFORE',status:'active'},{category:'refused_tour',edit_version:version},1);
 const next=await call('open');
 assert.equal(next.previous.payload.title,'BEFORE');assert.equal(next.previous.payload.status,undefined);assert.equal(next.draft,undefined);
 await call('save',1,{snapshot,version:'old'},409);
 await call('save',1,{snapshot});
 await pg.exec("UPDATE moderation_workspace SET touched=now()-interval '25 hours'");
 assert.equal((await call('open')).draft,undefined);
 await pg.close(); console.log('SQL PASS');
})().catch(e=>{console.error(e.message);process.exitCode=1})