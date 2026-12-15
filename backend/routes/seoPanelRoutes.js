const express = require('express');
function createRouter(service, { authenticateToken, requireAdmin }) {
  const router = express.Router();
  router.use(authenticateToken, requireAdmin, express.json({ limit: '1mb' }));
  router.use((_req,res,next) => { res.set('Cache-Control','no-store'); next(); });
  const wrap = fn => async (req,res) => { try { res.json(await fn(req)); } catch(e) {
    const expected = e.status || /Укажите|Выберите|статус|Подтвердите|подтверж|Журнал|журнал|строк|Результат|поисковика/.test(e.message);
    res.status(e.status || (expected ? 400 : 500)).json({ error: expected ? e.message : 'Не удалось загрузить SEO-данные. Повторите позже.' });
  } };
  router.get('/',wrap(() => service.dashboard()));
  router.post('/queue',wrap(req => service.update(req.body,req.user.id)));
  router.post('/import',wrap(req => service.importJournal(req.body,req.user.id)));
  router.post('/audit',wrap(req => service.runAudit(req.user.id,req.body.urls)));
  router.post('/report',wrap(req => service.recordReport(req.body,req.user.id)));
  return router;
}
module.exports = { createRouter };
