const express=require('express'),jwt=require('jsonwebtoken'),crypto=require('node:crypto');
const V=require('../utils/donasMobileValidation');
const {createStore}=require('../utils/donasMobileStore');
function createRouter(store,{secret=process.env.JWT_SECRET||'changeme_in_env',rateSecret=process.env.TIKKA_RATE_LIMIT_SECRET||process.env.JWT_SECRET||crypto.randomBytes(32).toString('hex')}={}){
  const router=express.Router();router.use((req,res,next)=>{res.set('Cache-Control','no-store');res.set('X-Robots-Tag','noindex');next();});
  const wrap=fn=>async(req,res,next)=>{try{await fn(req,res,next);}catch(e){if(e.code==='42P01')return res.status(503).json({error:'Приложение готовится к запуску',code:'setup_required'});if(e.status)return res.status(e.status).json({error:e.message,code:e.code});console.error('[tikka-mobile]',e.code||e.message);res.status(500).json({error:'Не удалось выполнить действие. Попробуйте ещё раз.',code:'internal_error'});}};
  const bearer=req=>{const m=/^Bearer ([a-zA-Z0-9_.-]+)$/i.exec(req.get('authorization')||'');return m?.[1]||'';};
  const ipKey=req=>crypto.createHmac('sha256',rateSecret).update(req.ip||'unknown').digest('hex');
  const rate=(kind,max,seconds=60)=>wrap(async(req,res,next)=>{await store.limit(`${kind}:${ipKey(req)}`,max,seconds);next();});
  async function staff(req,res,next){try{
    let claims;try{claims=jwt.verify(bearer(req),secret);}catch{throw V.invalid('Войдите в кабинет команды',401,'staff_login_required');}
    if(!['provider','admin','moderator'].includes(claims.role)||claims.clientId!=null)throw V.invalid('Используйте аккаунт команды',403,'staff_only');
    req.tikkaStaff=await store.staffAccess(V.id(claims.id??claims.providerId));next();
  }catch(e){if(e.status)return res.status(e.status).json({error:e.message,code:e.code});if(e.code==='42P01')return res.status(503).json({error:'Кабинет ещё настраивается',code:'setup_required'});console.error('[tikka-staff]',e.code||e.message);res.status(500).json({error:'Не удалось проверить доступ'});}}
  const role=(...allowed)=>(req,res,next)=>allowed.includes(req.tikkaStaff.role)?next():res.status(403).json({error:'Для этого раздела нужны права руководителя',code:'forbidden'});
  const before=req=>req.query.before===undefined?undefined:V.id(req.query.before);
  router.get('/catalog',wrap(async(req,res)=>res.json(await store.catalog())));
  router.post('/guest-session',rate('guest',12,3600),wrap(async(req,res)=>res.status(201).json(await store.createGuest())));
  router.post('/orders',rate('checkout',30,3600),wrap(async(req,res)=>res.status(201).json({order:await store.createOrder(bearer(req),req.body)})));
  router.get('/orders',wrap(async(req,res)=>{const items=await store.customerOrders(bearer(req),before(req));res.json({items,nextBefore:items.length===30?items[29].number:null});}));
  router.get('/orders/by-request/:requestId',wrap(async(req,res)=>res.json({order:await store.customerOrder(bearer(req),V.uuid(req.params.requestId),true)})));
  router.get('/orders/:id',wrap(async(req,res)=>res.json({order:await store.customerOrder(bearer(req),V.uuid(req.params.id))})));
  router.post('/orders/:id/cancel',wrap(async(req,res)=>res.json({order:await store.customerCancel(bearer(req),V.uuid(req.params.id),V.integer(req.body?.expected_revision,'Версия',1,2147483647))})));
  router.use('/admin',staff);
  router.get('/admin/session',wrap(async(req,res)=>res.json({staff:req.tikkaStaff})));
  router.get('/admin/orders',wrap(async(req,res)=>{const r=await store.staffOrders(req.tikkaStaff.role,req.query.status||'active',before(req));res.json({...r,nextBefore:r.items.length===50?r.items[49].number:null});}));
  router.post('/admin/orders/:id/status',wrap(async(req,res)=>res.json({order:await store.changeStatus(req.tikkaStaff,V.uuid(req.params.id),req.body)})));
  router.get('/admin/products',role('owner','manager'),wrap(async(req,res)=>res.json({items:await store.products()})));
  router.post('/admin/products',role('owner','manager'),wrap(async(req,res)=>res.status(201).json({product:await store.createProduct(req.body)})));
  router.put('/admin/products/:id',role('owner','manager'),wrap(async(req,res)=>res.json({product:await store.updateProduct(V.id(req.params.id),req.body)})));
  router.post('/admin/draft-catalog',role('owner'),wrap(async(req,res)=>res.status(201).json({items:await store.seedDrafts()})));
  router.get('/admin/settings',role('owner'),wrap(async(req,res)=>res.json({settings:await store.getSettings()})));
  router.put('/admin/settings',role('owner'),wrap(async(req,res)=>res.json({settings:await store.updateSettings(req.body)})));
  router.get('/admin/staff',role('owner'),wrap(async(req,res)=>res.json({items:await store.staffList()})));
  router.post('/admin/staff/lookup',role('owner'),wrap(async(req,res)=>res.json({provider:await store.findStaff(req.body?.email)})));
  router.put('/admin/staff',role('owner'),wrap(async(req,res)=>res.json({staff:await store.assignStaff(req.tikkaStaff.id,req.body)})));
  return router;
}
module.exports=createRouter(createStore(require('../db')));
module.exports.createRouter=createRouter;
