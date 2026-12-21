const {gzip}=require('node:zlib');
const {promisify}=require('node:util');
const compress=promisify(gzip);
const express=require('express');
function createProviderServiceEditorRouter({pool,authenticate,requireProvider}){
 const router=express.Router();
 let contextColumns;
 const contextProjection=()=>contextColumns||(contextColumns=pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='providers' AND column_name IN ('currency','languages','address')").then(result=>{const columns=new Set(result.rows.map(row=>row.column_name));return ['p.id','p.name','p.type',...['currency','languages','address'].map(name=>columns.has(name)?`p.${name}`:`NULL AS ${name}`)].join(',');}).catch(error=>{contextColumns=null;throw error;}));

 router.get('/service-editor-context',authenticate,requireProvider,async(req,res)=>{try{const projection=await contextProjection();const r=await pool.query(`SELECT ${projection} FROM providers p WHERE p.id=$1`,[req.user.id]);if(!r.rows[0])return res.status(404).json({message:'Provider not found'});res.set('Cache-Control','private, no-store').json({...r.rows[0],role:'provider'});}catch{res.status(500).json({message:'Unable to load editor context'});}});
 router.get('/service-editor-meeting-points',authenticate,requireProvider,async(req,res)=>{try{const r=await pool.query("SELECT DISTINCT COALESCE(details->>'meetingPoint',details->>'meeting_point') AS value FROM services WHERE provider_id=$1 AND COALESCE(details->>'meetingPoint',details->>'meeting_point','')<>'' LIMIT 50",[req.user.id]);res.set('Cache-Control','private, no-store').json(r.rows.map(row=>row.value));}catch{res.status(500).json({message:'Unable to load meeting points'});}});
 router.get('/services/:id',authenticate,requireProvider,async(req,res,next)=>{if(!/^\d+$/.test(req.params.id))return next();try{const r=await pool.query(`SELECT *,to_char((to_jsonb(services)->>'updated_at')::timestamptz AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS edit_version FROM services WHERE id=$1 AND provider_id=$2`,[req.params.id,req.user.id]);if(!r.rows[0])return res.status(404).json({message:'Service not found'});const body=JSON.stringify(r.rows[0]),bytes=Buffer.byteLength(body);
 console.info('[service-editor-card]',JSON.stringify({id:req.params.id,bytes,imageBytes:Buffer.byteLength(JSON.stringify(r.rows[0].images||[])),detailsBytes:Buffer.byteLength(JSON.stringify(r.rows[0].details||{}))}));
 res.set('Cache-Control','private, no-store').type('application/json');
 if(bytes>65536&&/\bgzip\b/.test(req.get('accept-encoding')||'')){res.vary('Accept-Encoding');res.set('Content-Encoding','gzip');return res.send(await compress(body));}
 return res.send(body);}catch{res.status(500).json({message:'Unable to load service'});}});
 return router;
}
module.exports={createProviderServiceEditorRouter};
