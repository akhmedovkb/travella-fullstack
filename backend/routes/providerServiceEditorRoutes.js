const express=require('express');
function createProviderServiceEditorRouter({pool,authenticate,requireProvider}){
 const router=express.Router();
 router.get('/service-editor-context',authenticate,requireProvider,async(req,res)=>{try{const r=await pool.query(`SELECT p.id,p.name,p.type,to_jsonb(p)->>'currency' AS currency,to_jsonb(p)->'languages' AS languages,to_jsonb(p)->>'address' AS address FROM providers p WHERE p.id=$1`,[req.user.id]);if(!r.rows[0])return res.status(404).json({message:'Provider not found'});res.set('Cache-Control','private, no-store').json({...r.rows[0],role:'provider'});}catch{res.status(500).json({message:'Unable to load editor context'});}});
 router.get('/service-editor-meeting-points',authenticate,requireProvider,async(req,res)=>{try{const r=await pool.query("SELECT DISTINCT COALESCE(details->>'meetingPoint',details->>'meeting_point') AS value FROM services WHERE provider_id=$1 AND COALESCE(details->>'meetingPoint',details->>'meeting_point','')<>'' LIMIT 50",[req.user.id]);res.set('Cache-Control','private, no-store').json(r.rows.map(row=>row.value));}catch{res.status(500).json({message:'Unable to load meeting points'});}});
 router.get('/services/:id',authenticate,requireProvider,async(req,res,next)=>{if(!/^\d+$/.test(req.params.id))return next();try{const r=await pool.query('SELECT * FROM services WHERE id=$1 AND provider_id=$2',[req.params.id,req.user.id]);if(!r.rows[0])return res.status(404).json({message:'Service not found'});res.set('Cache-Control','private, no-store').json(r.rows[0]);}catch{res.status(500).json({message:'Unable to load service'});}});
 return router;
}
module.exports={createProviderServiceEditorRouter};
