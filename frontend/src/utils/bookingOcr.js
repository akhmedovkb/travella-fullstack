import {createWorker} from 'tesseract.js';
import {evidenceLines} from './moderationIntelligence.js';
export async function recognize(image,signal,category){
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
   const w=source.naturalWidth,h=source.naturalHeight;
   const scale=Math.min(2,Math.max(1,2000/w),Math.sqrt(8000000/(w*h)));
   const canvas=document.createElement('canvas');
   canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
   const ctx=canvas.getContext('2d');
   ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
   ctx.imageSmoothingQuality='high';
   ctx.drawImage(source,0,0,canvas.width,canvas.height);
   await worker.setParameters({preserve_interword_spaces:'1'});
   const {data}=await Promise.race([worker.recognize(canvas),deadline]);
   return evidenceLines(data.lines,canvas.width,canvas.height,category);
 }finally{finished=true;clearTimeout(timer);await stop();}
}
