const express=require('express');const {createSeoPublicServices}=require('../utils/seoPublicServices');
const router=express.Router(),services=createSeoPublicServices(require('../db'));
router.use((req,res,next)=>{res.set('X-Robots-Tag','noindex');next();});
router.get('/services',async(req,res)=>{try{const after=Number(req.query.after||0),before=Number(req.query.before||2147483647),limit=Number(req.query.limit||500);if(![after,before,limit].every(Number.isSafeInteger)||after<0||before>2147483647||before<=after||limit<1)return res.status(400).json({error:'Invalid pagination'});res.set('Cache-Control','public, max-age=30');res.json(await services.list({after,before,limit}));}catch(e){console.error('[seo] list failed',e.message);res.status(503).set('Retry-After','60').json({error:'Temporarily unavailable'});}});
router.get('/services/:id',async(req,res)=>{try{const item=await services.one(Number(req.params.id));res.set('Cache-Control','public, max-age=30');if(!item)return res.status(404).json({error:'Not found'});res.json({item});}catch(e){console.error('[seo] service failed',e.message);res.status(503).set('Retry-After','60').json({error:'Temporarily unavailable'});}});
router.get('/providers/:id',async(req,res)=>{try{const item=await services.provider(Number(req.params.id));res.set('Cache-Control','public, max-age=30');if(!item)return res.status(404).json({error:'Not found'});res.json({item});}catch(e){console.error('[seo] provider failed',e.message);res.status(503).set('Retry-After','60').json({error:'Temporarily unavailable'});}});
const { getContactUnlockSettings } = require('../utils/contactUnlockSettings');
router.get('/availability-mode', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const settings = await getContactUnlockSettings();
    res.json({ isPaid: settings.is_paid });
  } catch (error) {
    console.error('[guest availability] mode failed', error.code || error.name);
    res.status(503).json({ ok: false });
  }
});
const { requestAvailability } = require('../utils/guestAvailability');
router.post('/services/:id/availability', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const status = await requestAvailability({
      id: Number(req.params.id),
      phone: req.body?.phone,
      ip: req.ip,
    });
    res.status(status).json({ ok: status === 200 || status === 201 });
  } catch (error) {
    console.error('[guest availability] request failed', error.code || error.name);
    res.status(503).json({ ok: false });
  }
});
module.exports=router;
