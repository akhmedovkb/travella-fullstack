const express = require('express');
function createRouter(service, { authenticateToken, requireAdmin }) {
  const router = express.Router();
  router.use(authenticateToken, requireAdmin, express.json({ limit: '1mb' }));
  router.use((_req,res,next) => { res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}); next(); });
  const wrap = fn => async (req,res) => { try { res.json(await fn(req)); } catch(e) {
    const expected = e.status || /Укажите|Выберите|статус|Подтвердите|подтверж|Журнал|журнал|строк|Результат|поисковика/.test(e.message);
    res.status(e.status || (expected ? 400 : 500)).json({ error: expected ? e.message : 'Не удалось загрузить SEO-данные. Повторите позже.', ...(e.code?{code:e.code}:{}) });
  } };
  router.get('/',wrap(() => service.dashboard()));
  router.post('/queue',wrap(req => service.update(req.body,req.user.id)));
  router.post('/import/preview',wrap(req => service.previewJournal(req.body)));
  router.post('/import',wrap(req => service.importJournal(req.body,req.user.id)));
  router.post('/audit',wrap(req => service.startAudit(req.user.id,req.body?.urls)));
  router.post('/report',wrap(req => service.recordReport(req.body||{},req.user.id)));
  router.post('/sync',wrap(req => service.startSync(req.body?.engine,req.user.id)));
  router.use((err,_req,res,next)=>{
    if(err.type==='entity.too.large')return res.status(413).json({error:'Журнал больше 1 МБ. Разделите его на части.'});
    if(err instanceof SyntaxError)return res.status(400).json({error:'Не удалось прочитать JSON. Проверьте файл журнала.'});
    return next(err);
  });
  return router;
}
module.exports = { createRouter };
