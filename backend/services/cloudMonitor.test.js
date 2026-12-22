const test=require('node:test');
const assert=require('node:assert/strict');
const {advance,deliver,destination}=require('./cloudMonitor');
function series(...statuses){
  let monitor;
  return statuses.flatMap(status=>{
    const r=advance(monitor,status?{status}:null,new Date().toISOString());
    monitor=r.state;
    return r.events.map(e=>[e.kind,e.bad]);
  });
}
test('no duplicates across failures and builds',()=>{
  assert.deepEqual(series('READY','ERROR','FAILED','BUILDING','READY','READY'),[['deploy',true],['deploy',false]]);
  assert.deepEqual(series('CRASHED','DEPLOYING','SUCCESS','SUCCESS'),[['deploy',true],['deploy',false]]);
});
test('API outage must persist and cannot clear a deployment failure',()=>{
  assert.deepEqual(series(null,'READY'),[]);
  assert.deepEqual(series('ERROR',null,null,null,'ERROR','READY'),[['deploy',true],['api',true],['api',false],['deploy',false]]);
});
test('no group or multiple recipients',()=>{
  for(const id of ['-100','1,2',''])assert.equal(destination({TELEGRAM_ADMIN_CHAT_IDS:id,TELEGRAM_BOT_TOKEN:'fixture'}),null);
});
test('unknown delivery is not requeued',async()=>{
  let calls=0;
  await deliver({query:async()=>{calls++;return {rows:[{payload:{kind:'api',bad:true}}]}}},'railway',
    {TELEGRAM_ADMIN_CHAT_IDS:'12345',TELEGRAM_BOT_TOKEN:'fixture'},async()=>{throw Error('timeout')});
  assert.equal(calls,1);
});
