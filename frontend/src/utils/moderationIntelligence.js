import {editorServiceDate} from './moderationEditor.js';
import {previewPrice} from './moderationWorkspace.js';
import {calculate} from './refusalPricing.js';

function date(value){
 const v=value.split(/[./-]/);
 const iso=(v[0].length===4?v:v.reverse()).join('-');
 return Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().startsWith(iso)?iso:null;
}
export function extractBooking(text){
 const candidates={};
 function add(k,v){
   if(v)(candidates[k]??=new Set()).add(v.trim());
 }
 for(const line of text.slice(0,12000).split(/\r?\n/).map(s=>s.trim())){
   const dates=line.match(/\b(?:20\d\d-\d\d-\d\d|\d\d[./]\d\d[./]20\d\d)\b/g)||[];
   if(/^(?:даты тура|даты проживания|travel dates|stay dates|даты|период)\s*[:\- ]/i.test(line)&&dates.length===2){
     add('startDate',date(dates[0]));add('endDate',date(dates[1]));
   }
   if(dates.length===1){
     if(/^(?:заезд|начало|вылет|check.in|departure)\s*[:\- ]/i.test(line))add('startDate',date(dates[0]));
     if(/^(?:выезд|окончание|возвращение|check.out|return)\s*[:\- ]/i.test(line))add('endDate',date(dates[0]));
   }
   const hotel=line.match(/^(?:отель|hotel)\s*:\s*(.+)$/i)||line.match(/^(.+?)\s*,?\s*[1-5][*★]\s+\d{2}[./]/);
   const room=line.match(/^(?:тип номера|категория номера|room(?: type)?)\s*:\s*(.+)$/i);
   for(const [key,val] of [['hotel',hotel?.[1]],['roomCategory',room?.[1]]]){
     if(val&&/^[\p{L}][\p{L} &'.()/★*0-9-]{1,75}$/u.test(val)&&!/\d{3}|passport|документ|телефон|фио/i.test(val))add(key,val);
   }
   const meal=line.match(/^(?:питание|meal(?: plan)?|board)\s*:\s*(UAI|AI|BB|HB|FB|RO)(?:\s|$)/i)||line.match(/\)\s+(UAI|AI|BB|HB|FB|RO)$/i);
   add('food',meal?.[1].toUpperCase());
   const party=line.match(/\b([1-9])\s*(?:ADT?|взр\.?)\s*[+, ]+\s*(\d)\s*(?:CHD|реб)/i);
   if(party)add('party',party[1]+' + '+party[2]);
 }
 return Object.fromEntries(Object.entries(candidates).map(([k,s])=>[k,s.size===1?[...s][0]:null]));
}

export function risks(f,d,now=Date.now()){
 if(!['refused_hotel','refused_tour','refused_flight'].includes(f.category))return [];
 const issues=[];
 const warn=(field,label,code='BAD_PRICE')=>issues.push({field,label,code});
 const price=role=>Number(String(previewPrice(f,d,role)).replace(/\s/g,'').replace(',','.'));
 const net=price('colleague'),gross=price('tourist');
 if(net>0&&gross>0){
   if(net>gross)warn('grossPrice','Цена для туристов ниже цены для коллег');
   if(gross>net*1.5)warn('grossPrice','Разница цен больше 50%');
 }
 if(d.surchargesStatus==='known'||d.galaDinner?.status==='mandatory'){
   try{
     const q=calculate({...d,category:f.category,grossPrice:gross,netPrice:net});
     if(q.total==null||!Number.isFinite(q.total))throw Error();
   }catch{warn('surcharges','Проверьте итог с обязательными доплатами');}
 }
 const today=new Date(now+18000000).toISOString().slice(0,10);
 const start=String(editorServiceDate(d,f.category,'start')||d.flightDate||'').slice(0,10);
 if(/^\d{4}-\d\d-\d\d$/.test(start)&&start<today)warn('startDate','Дата начала уже прошла','NO_DATES');
 const raw=f.expiration_at||d.expiration;
 const expiry=raw?Date.parse(/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(raw)?raw+'Z':raw):Number(d.expiration_ts)*1000;
 if(expiry>0&&expiry<=now+86400000)warn('expiration_at',expiry<=now?'Срок продажи истёк':'До конца продажи меньше суток','NO_DATES');
 return issues;
}
export function compareBooking(f,d,dates,found){
 const current={...dates,hotel:d.hotel||d.eventName,roomCategory:d.roomCategory||d.accommodationCategory||d.roomType,food:d.food||d.mealPlan||d.meals,
 party:d.adt||d.adults||d.accommodationADT?(d.adt||d.adults||d.accommodationADT)+' + '+(d.chd??d.children??d.accommodationCHD??0):''};
 const norm=v=>String(v||'').trim().toLowerCase().replace(/\s+/g,' ');
 return Object.entries(current).filter(([k])=>f.category!=='refused_flight'||!['hotel','food','roomCategory'].includes(k)).map(([field,value])=>{
   const next=found[field];
   return {field,value:String(value||''),next,match:!!next&&norm(value)===norm(next),code:field.endsWith('Date')?'NO_DATES':field==='party'?'MISSING_DETAILS':'HOTEL_DETAILS'};
 });
}
