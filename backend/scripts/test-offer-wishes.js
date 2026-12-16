const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const pg=new PGlite();
require.cache[require.resolve('../db')]={exports:{query:(sql,args)=>sql.includes('CREATE TABLE IF NOT EXISTS offer_wishes')?pg.exec(sql):pg.query(sql,args)}};
const {handle,scan,parse,matches}=require('../services/offerWishes');
process.env.TELEGRAM_CLIENT_BOT_TOKEN='test';
async function call(role,id,body,status=200){
 let result;const res={set(){return this},json(obj){assert.equal(status,200);result=obj},sendStatus(code){assert.equal(code,status)}};
 await handle({method:body?'POST':'GET',user:{id,role},body},res);return result;
}
(async()=>{
 try{
 await pg.exec(`CREATE TABLE clients(id int,telegram_chat_id text);
 CREATE TABLE providers(id int,telegram_refused_chat_id text);
 INSERT INTO clients VALUES(1,'555');
 INSERT INTO providers VALUES(1,'777'),(2,'888');
 CREATE TABLE services(id bigint primary key,provider_id int,title text,category text,details jsonb,currency text,expiration_at timestamptz,deleted_at timestamptz,status text,moderation_status text);`);
 const start=new Date(Date.now()+864000000).toISOString().slice(0,10);
 const b={category:'refused_tour',origin:'Ташкент',destination:'Фукуок',start,end:start};
 assert.equal(parse({...b,end:'2027-02-31'}),null);
 const route={category:b.category,w_from:'TAS',w_to:'PQC',matched_start:start};
 const wish={...b,origin:'ташкент',destination:'фукуок'};
 assert.ok(matches(wish,route));
 assert.ok(matches({...wish,destination:'pqc'},{...route,w_to:'Фукуок'}));
 assert.ok(!matches(wish,{...route,w_to:'MLE'}));
 assert.ok(!matches(wish,{...route,matched_start:'2000-01-01'}));
 assert.ok(!matches(wish,{...route,category:'refused_hotel'}));
 await call('client',1,b);
 await call('client',1,b,409);
 await call('client',1,{...b,origin:''});
 await call('provider',1,b);
 await call('provider',2,b);
 const board=await call('provider',2);
 assert.equal(board.demand[0].amount,2);
 assert.equal(board.demand[0].owner_id,undefined);
 assert.deepEqual((await call('client',1)).demand,[]);
 const calls=[],send=async chat=>calls.push(chat);
 await pg.query("INSERT INTO services VALUES(12,1,'Tour','refused_tour',$1,'USD',NULL,NULL,'active','pending')",[JSON.stringify({directionFrom:'Ташкент',directionTo:'Фукуок',startDate:start})]);
 await scan(pg,send);assert.equal(calls.length,0);
 await pg.exec("UPDATE services SET moderation_status='approved'");
 await scan(pg,send);await scan(pg,send);
 assert.deepEqual(calls.sort(),['555','888']);
 const mine=await call('client',1);
 assert.equal(mine.wishes[0].offers.length,1);
 const close=mine.wishes[0].id;
 await call('provider',1,{close});
 assert.equal((await call('client',1)).wishes.length,2);
 await call('client',1,{close});
 assert.equal((await call('client',1)).wishes.length,1);
 await pg.exec("INSERT INTO clients VALUES(3,NULL)");
 await call('client',3,b);
 await scan(pg,send);
 assert.equal(calls.length,2);
 assert.equal((await call('client',3)).wishes[0].offers.length,1);
 await pg.exec("UPDATE services SET deleted_at=now()");
 assert.equal((await call('client',1)).wishes[0].offers.length,0);
 console.log('Wishes PASS');
 }finally{await pg.close()}
})().catch(e=>{console.error(e.message,e.stack?.slice(0,300));process.exitCode=1});
