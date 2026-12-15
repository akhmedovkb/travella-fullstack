const test=require('node:test'),assert=require('node:assert/strict');
const {startPollingWithRetry}=require('../utils/telegramPolling');
const log={info(){},warn(){},error(){}};
test('rolling deploy conflict recovers without dropping pending updates',async()=>{
 let stopping=false;const options=[],waits=[];
 const bot={launch:async(config,onLaunch)=>{options.push(config);onLaunch();if(options.length===1)throw {response:{error_code:409}};stopping=true;}};
 const result=await startPollingWithRetry(bot,{retryDelaysMs:[5],wait:async ms=>waits.push(ms),isStopping:()=>stopping,log});assert.equal(result.ok,true);assert.deepEqual(options,[{dropPendingUpdates:false},{dropPendingUpdates:false}]);assert.deepEqual(waits,[5]);
});
test('long conflicts keep retrying with capped backoff rather than leaving bot disabled',async()=>{
 let stopping=false,count=0;const waits=[];
 await startPollingWithRetry({launch:async()=>{count++;throw {response:{error_code:409}};}},{retryDelaysMs:[1,2],wait:async ms=>{waits.push(ms);if(count===5)stopping=true;},isStopping:()=>stopping,log});assert.equal(count,5);assert.deepEqual(waits,[1,2,2,2,2]);
});
test('shutdown during recovery prevents another launch',async()=>{
 let stopping=false,count=0;await startPollingWithRetry({launch:async()=>{count++;throw Error('network');}},{wait:async()=>{stopping=true;},isStopping:()=>stopping,log});assert.equal(count,1);
});
test('invalid credentials fail explicitly instead of retrying indefinitely',async()=>{
 const result=await startPollingWithRetry({launch:async()=>{throw {response:{error_code:401}};}},{wait:async()=>assert.fail(),log});assert.equal(result.reason,'UNAUTHORIZED');
});
