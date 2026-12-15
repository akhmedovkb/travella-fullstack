// Keep queued updates and recover after rolling-deploy getUpdates conflicts.
async function startPollingWithRetry(bot,{
 retryDelaysMs=[5000,15000,30000,60000],
 wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),
 isStopping=()=>false,log=console,
}={}){
 let attempt=0;
 while(!isStopping()){
  try{
   await bot.launch({dropPendingUpdates:false},()=>log.info('[tg-bot] identity confirmed; starting polling'));
   if(isStopping())return {ok:true,reason:'STOPPING'};
  }catch(error){
   if(isStopping())return {ok:true,reason:'STOPPING'};
   const code=error?.response?.error_code||error?.code;
   if(Number(code)===401){log.error('[tg-bot] polling authentication failed',{code:401});return {ok:false,reason:'UNAUTHORIZED'};}
   log.warn('[tg-bot] polling interrupted; recovery scheduled',{code:code||'UNAVAILABLE'});
  }
  if(isStopping())break;
  const delay=retryDelaysMs[Math.min(attempt++,retryDelaysMs.length-1)]??60000;
  log.warn('[tg-bot] polling retry scheduled',{retryInMs:delay});
  await wait(delay);
 }
 return {ok:true,reason:'STOPPING'};
}
module.exports={startPollingWithRetry};
