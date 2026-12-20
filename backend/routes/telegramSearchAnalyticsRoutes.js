const express=require('express');
const {randomBytes}=require('node:crypto');
const {safeTarget}=require('../services/telegramSearchAnalytics');
const robot=req=>/bot|crawler|spider|preview|prefetch|headless/i.test(req.get('user-agent')||'')||/prefetch/i.test(req.get('purpose')||req.get('sec-purpose')||'');
function createRouter(analytics,{authenticateToken,requireAdmin,replyLog,incomingLog}){
 const router=express.Router();router.use((_req,res,next)=>{res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'});next();});
 router.get('/go/:token',async(req,res)=>{
  try{const link=await analytics.resolve(req.params.token);if(!link||!safeTarget(link.target))return res.status(404).send('Ссылка не найдена. Откройте новую подборку в боте.');
   if(req.method!=='HEAD'&&!robot(req)){
    const saved=String(req.headers.cookie||'').match(/(?:^|;\s*)tg_search_visit=([a-f0-9]{32})(?:;|$)/)?.[1],visitor=saved||randomBytes(16).toString('hex');
    if(!saved)res.cookie('tg_search_visit',visitor,{maxAge:30*60*1000,httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/api/telegram-search'});
    await analytics.opened(link,visitor,Math.floor(Date.now()/30000)).catch(()=>{});
   }
   return res.redirect(302,link.target);
  }catch{return res.status(503).send('Не удалось открыть ссылку. Попробуйте ещё раз.');}
 });
 // authenticateToken resolves provider flags. The journal requires a full administrator,
 // unlike analytics reports which can also be read by moderators.
 const journalAdmin = (req,res,next)=>{
   if(req.user?.is_admin!==true || req.user.role==='client')return res.sendStatus(403);
   next();
 };
 if(replyLog)router.get('/auto-replies',authenticateToken,journalAdmin,requireAdmin,replyLog.report);
 if(incomingLog)router.get('/group-incoming',authenticateToken,journalAdmin,requireAdmin,incomingLog.report);
 router.get('/wishes',authenticateToken,requireAdmin,require('../services/offerWishes').report);
 router.get('/report',authenticateToken,requireAdmin,async(req,res)=>{
  const days=Number(req.query.days||30),groupId=req.query.group?Number(req.query.group):null;
  if(![7,30,90].includes(days)||(groupId!==null&&(!Number.isSafeInteger(groupId)||groupId>=0)))return res.status(400).json({error:'Некорректный фильтр'});
  try{return res.json(await analytics.report({days,groupId}));}catch{return res.status(503).json({error:'Не удалось загрузить статистику'});}
 });return router;
}
module.exports={createRouter,robot};
