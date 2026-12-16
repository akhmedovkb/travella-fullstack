import {createWorker} from 'tesseract.js';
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
   const {data}=await Promise.race([worker.recognize(image),deadline]);
   return data.lines.filter(line=>line.confidence>=75).map(line=>line.text).join('\n');
 }finally{finished=true;clearTimeout(timer);await stop();}
}
