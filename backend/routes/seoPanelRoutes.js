const express = require('express');
function createRouter(service, { authenticateToken, requireAdmin }) {
  const router = express.Router();
  router.get('/oauth/google/callback',async(req,res)=>{
    res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'});
    try{const result=await service.completeGoogleOAuth(req.query);res.redirect(303,'https://travella.uz/'+result.language+'/admin/operations?tab=seo&google=authorized');}
    catch(e){res.status(e.status||400).type('text').send('Google OAuth: '+(e.code||'connection_failed')+'. Откройте SEO-панель и начните подключение заново.');}
  });
  router.use(authenticateToken, requireAdmin, express.json({ limit: '1mb' }));
  router.use((_req,res,next) => { res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}); next(); });
  const wrap = fn => async (req,res) => { try { res.json(await fn(req)); } catch(e) {
    const expected = e.status || /Укажите|Выберите|статус|Подтвердите|подтверж|Журнал|журнал|строк|Результат|поисковика/.test(e.message);
    res.status(e.status || (expected ? 400 : 500)).json({ error: expected ? e.message : 'Не удалось загрузить SEO-данные. Повторите позже.', ...(e.code?{code:e.code}:{}) });
  } };
  router.get('/leads',wrap(req=>service.searchLeads(req.query.days)));
  router.get('/',wrap(() => service.dashboard()));
  router.post('/queue',wrap(req => service.update(req.body,req.user.id)));
  router.post('/import/preview',wrap(req => service.previewJournal(req.body)));
  router.post('/import',wrap(req => service.importJournal(req.body,req.user.id)));
  router.post('/audit',wrap(req => service.startAudit(req.user.id,req.body?.urls)));
  router.post('/report',wrap(req => service.recordReport(req.body||{},req.user.id)));
  router.post('/sync',wrap(req => service.startSync(req.body?.engine,req.user.id)));
  router.post('/oauth/google/start',(req,res,next)=>{
    const roles=[req.user.role,...(Array.isArray(req.user.roles)?req.user.roles:[])].map(v=>String(v).toLowerCase());
    if(!roles.includes('admin')&&req.user.is_admin!==true&&req.user.isAdmin!==true)return res.status(403).json({error:'admin_only'});next();
  },wrap(req=>service.startGoogleOAuth(req.user.id,req.body?.language)));
  router.use((err,_req,res,next)=>{
    if(err.type==='entity.too.large')return res.status(413).json({error:'Журнал больше 1 МБ. Разделите его на части.'});
    if(err instanceof SyntaxError)return res.status(400).json({error:'Не удалось прочитать JSON. Проверьте файл журнала.'});
    return next(err);
  });
  return router;
}
module.exports = { createRouter };
