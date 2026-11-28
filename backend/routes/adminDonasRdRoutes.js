const express=require('express');
const {createStore}=require('../utils/donasRdStore');
const {id,invalid}=require('../utils/donasRdValidation');
function createRouter(store,authenticate,authorize){
  const router=express.Router();router.use(authenticate,authorize);
  const wrap=fn=>async(req,res)=>{try{await fn(req,res);}catch(e){
    if(e.code==='42P01')return res.status(503).json({error:'Требуется миграция R&D / предварительного COGS'});
    if(e.status)return res.status(e.status).json({error:e.message});
    console.error('[donas-rd]',e.code||e.message);res.status(500).json({error:'Не удалось выполнить операцию R&D'});
  }};
  const actor=req=>String(req.user.id??req.user.provider_id??'admin');
  const rev=value=>{const n=Number(id(value,'ревизия'));if(n>2147483647)throw invalid('Некорректная ревизия');return n;};
  const optional=(value,fn=id)=>value===undefined?undefined:fn(value);
  router.get('/sources',wrap(async(req,res)=>res.json({items:await store.sources()})));
  router.get('/ingredients',wrap(async(req,res)=>res.json({items:await store.ingredients()})));
  router.get('/menu-items',wrap(async(req,res)=>res.json({items:await store.menuItems()})));
  router.get('/menu-items/:id/recipe',wrap(async(req,res)=>res.json({existing:await store.existingRecipe(id(req.params.id))})));
  router.get('/recipes',wrap(async(req,res)=>{
    const filter={document_id:optional(req.query.document_id),bible_revision:optional(req.query.bible_revision,rev),section_key:req.query.section_key,before:optional(req.query.before)};
    if(filter.section_key!==undefined&&(typeof filter.section_key!=='string'||filter.section_key.length>80))throw invalid('Некорректный раздел');
    const items=await store.list(filter);res.json({items,nextBefore:items.length===50?items[49].id:null});
  }));
  router.post('/recipes',wrap(async(req,res)=>res.status(201).json({recipe:await store.create(req.body,actor(req))})));
  router.get('/recipes/:id',wrap(async(req,res)=>res.json({recipe:await store.get(id(req.params.id),optional(req.query.revision,rev))})));
  router.get('/recipes/:id/history',wrap(async(req,res)=>{const items=await store.history(id(req.params.id),optional(req.query.before,rev));res.json({items,nextBefore:items.length===50?items[49].revision:null});}));
  router.post('/recipes/:id/versions',wrap(async(req,res)=>res.status(201).json({recipe:await store.save(id(req.params.id),req.body,actor(req))})));
  router.post('/recipes/:id/versions/:revision/preview',wrap(async(req,res)=>res.json({calculation:await store.preview(id(req.params.id),rev(req.params.revision),req.body)})));
  router.post('/recipes/:id/versions/:revision/calculations',wrap(async(req,res)=>res.status(201).json({saved:await store.saveCalculation(id(req.params.id),rev(req.params.revision),req.body,actor(req))})));
  router.get('/recipes/:id/versions/:revision/calculations',wrap(async(req,res)=>{const items=await store.calculations(id(req.params.id),rev(req.params.revision),optional(req.query.before));res.json({items,nextBefore:items.length===30?items[29].id:null});}));
  return router;
}
module.exports=createRouter(createStore(require('../db')),require('../middleware/authenticateToken'),require('../middleware/requireAdmin'));
module.exports.createRouter=createRouter;
