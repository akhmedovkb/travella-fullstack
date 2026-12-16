import {createWorker} from 'tesseract.js';
import {evidenceLines} from './moderationIntelligence.js';
export async function recognize(image,signal){
 signal.throwIfAborted();
 let worker,timer;
 const stop=()=>worker?.terminate();
 const deadline=new Promise((_,reject)=>{
   timer=setTimeout(()=>reject(Error('timeout')),60000);
   signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true});
 });
 let finished=false;
 try{
   const ready=createWorker('eng+rus',1,{
     workerPath:'/assets/ocr/worker.min.js',
     corePath:'/assets/ocr/tesseract-core-lstm.wasm.js',
     langPath:location.origin+'/assets/ocr',workerBlobURL:false,cacheMethod:'none',
     errorHandler:()=>{}
   }).then(w=>{if(finished)return w.terminate();worker=w;});
   await Promise.race([ready,deadline]);
   signal.throwIfAborted();
   const source=new Image();
   source.crossOrigin='anonymous';
   source.src=image;
   await Promise.race([source.decode(),deadline]);
   const {data}=await Promise.race([worker.recognize(source),deadline]);
   return evidenceLines(data.lines,source.naturalWidth,source.naturalHeight);
 }finally{finished=true;clearTimeout(timer);await stop();}
}
