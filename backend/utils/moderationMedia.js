const {createHash}=require('node:crypto');
const dataImage=/data:image\/(?:jpe?g|png|webp|gif|avif);base64,[A-Za-z0-9+/=]{256,}/gi;
const digest=value=>createHash('sha256').update(value).digest('hex');
function compactQueue(result){
  // Work on the response only. Legacy records can contain stringified image arrays.
  return {...result,items:result.items.map(row=>JSON.parse(JSON.stringify(row).replace(dataImage,
    value=>"queue-image:"+row.id+":"+digest(value))))};
}
function findImage(row,hash){
  for(const [value] of JSON.stringify(row).matchAll(dataImage)){
    if(digest(value)===hash)return value;
  }
  return null;
}
function queueMedia(pool){
  return async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    res.set('X-Content-Type-Options','nosniff');
    try{
      const result=await pool.query("SELECT images,details FROM services WHERE id=$1 AND deleted_at IS NULL",[req.params.id]);
      const image=result.rows[0]&&findImage(result.rows[0],req.params.hash);
      if(!image)return res.sendStatus(404);
      const bytes=Buffer.from(image.slice(image.indexOf(',')+1),'base64');
      if(req.query.size==='thumb'){
        const thumb=await require('sharp')(bytes,{limitInputPixels:30000000}).rotate()
          .resize({width:240,height:180,fit:'inside',withoutEnlargement:true}).jpeg({quality:74}).toBuffer();
        return res.type('image/jpeg').send(thumb);
      }
      return res.type(image.slice(5,image.indexOf(';'))).send(bytes);
    }catch(e){console.error('[queue image]',e.code);return res.sendStatus(500)}
  };
}
module.exports={compactQueue,findImage,queueMedia};
