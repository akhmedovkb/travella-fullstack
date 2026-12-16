import {editorServiceDate} from './moderationEditor.js';
import {previewPrice} from './moderationWorkspace.js';
import {calculate} from './refusalPricing.js';

function date(value){
 const v=value.split(/[./-]/);
 const iso=(v[0].length===4?v:v.reverse()).join('-');
 return Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().startsWith(iso)?iso:null;
}
const aliases={
 'название отеля':'hotel','гостиница':'hotel','отель':'hotel','hotel':'hotel','hotel name':'hotel','otel':'hotel',
 'тип номера':'room','категория номера':'room','номер':'room','room type':'room','room':'room','xona':'room',
 'meal plan':'meal','meal':'meal','board':'meal','питание':'meal','ovqatlanish':'meal',
 'заезд':'check-in','check in':'check-in','check-in':'check-in','выезд':'check-out','check out':'check-out','check-out':'check-out',
 'вылет':'departure','departure':'departure','return':'return','возвращение':'return','туристы':'guests','guests':'guests'
};
function cells(line){return line.split(/\s*[|;\t]\s*|\s{3,}/).map(c=>c.trim());}
function structuredLines(text,category){
 const output=[];
 let headers=null;
 for(const line of text.slice(0,12000).split(/\r?\n/)){
   const parts=cells(line.trim());
   const names=parts.map(v=>aliases[v.toLowerCase()]);
   if(names.filter(Boolean).length>=2){headers=names;continue;}
   if(headers&&headers.length===parts.length){
     headers.forEach((name,i)=>{if(name&&parts[i])output.push(name+': '+parts[i]);});
     continue;
   }
   headers=null;
   const pair=line.match(/^([^:|=]{2,24})\s*[:|=]\s*(.+)$/);
   const key=pair&&aliases[pair[1].trim().toLowerCase()];
   if(key==='room'&&/^\d+$/.test(pair[2]))continue;
   output.push(key?key+': '+pair[2]:line);
   const stay=line.match(/^[^|\n]{2,80}[1-5][*★]\s+(\d\d\.\d\d\.20\d\d)\s*[—–-]\s*(\d\d\.\d\d\.20\d\d)\s+([\p{L} .-]{2,42})\s*\(/u);
   if(stay){
     if(category==='refused_hotel')output.push('Stay dates: '+stay[1]+' — '+stay[2]);
     output.push('Room: '+stay[3]);
   }
 }
 return output.filter(line=>category==='refused_hotel'||!category||!/^(?:check.in|check.out|stay dates|даты проживания|заезд|выезд)\b/i.test(line.trim()));
}
export function mergeEvidence(scans){
 const fields={},confidence={},boxes=[];
 for(const {index,scan} of scans){
   for(const [key,value] of Object.entries(scan.fields)){
     const different=Object.hasOwn(fields,key)&&String(fields[key]).toLowerCase()!==String(value).toLowerCase();
     fields[key]=different?null:value;
     confidence[key]=fields[key]?Math.min(confidence[key]??100,scan.confidence[key]):0;
   }
   boxes.push(...scan.boxes.map(box=>({...box,index})));
 }
 return {fields,confidence,boxes};
}
export function extractBooking(text,category){
 const candidates={};
 function add(k,v){
   if(v)(candidates[k]??=new Set()).add(v.trim());
 }
 for(const line of structuredLines(text,category).map(s=>s.trim())){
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
   if(category!=='refused_hotel'){
     const flight=line.match(/^(?:(?:рейс|flight|reys)\s*:?\s*)?([A-Z]{2})[ -]?(\d{2,4})\s+.*?\b([A-Z]{3})\b.{0,16}?(?:→|->|–|-)\s*.{0,32}?\b([A-Z]{3})\b/i);
     if(flight){
       const outbound=[...(candidates.flightRoute||[])][0]?.split(' ');
       const back=outbound&&outbound[1]===flight[4].toUpperCase()&&outbound[2]===flight[3].toUpperCase();
       add(back?'flightBack':'flightRoute',[flight[1]+flight[2],flight[3],flight[4]].join(' ').toUpperCase());
     }
     for(const m of line.matchAll(/(ручная кладь|hand luggage|багаж|baggage|bagaj)\s*:?\s*(\d{1,2})\s*(?:кг|kg)/gi))
       add(/ручная|hand/i.test(m[1])?'handBag':'baggage',m[2]+' kg');
   }
   const option=line.match(/^(трансфер|transfer|страховка|страхование|insurance|sug['’ʻ]?urta)\s*:\s*(да|нет|включ[её]н[ао]?|yes|no|included|ha|yo['’ʻ]?q|group|private|групповой|индивидуальный)(?:[ .]|$)/i);
   if(option&&!(category==='refused_flight'&&/трансфер|transfer/i.test(option[1])))add(/трансфер|transfer/i.test(option[1])?'transferInfo':'insuranceInfo',/^(нет|no|yo)/i.test(option[2])?'Нет':/group|групповой/i.test(option[2])?'group':/private|индивидуальный/i.test(option[2])?'private':'Да');
   const party=line.match(/\b([1-9])\s*(?:ADT?|взр\.?)\s*[+, ]+\s*(\d)\s*(?:CHD|реб)/i);
   if(party)add('party',party[1]+' + '+party[2]);
 }
 return Object.fromEntries(Object.entries(candidates).map(([k,s])=>[k,s.size===1?[...s][0]:null]));
}

export function evidenceLines(lines,width,height,category){
 const usable=lines.filter(l=>l.confidence>=75);
 const text=usable.map(l=>l.text.trim()).join('\n');
 const fields=extractBooking(text,category);
 const boxes=[],confidence={};
 if(width&&height)usable.forEach(({text,bbox,confidence:score},i)=>{
   const previous=usable[i-1];
   const direct=extractBooking(text,category);
   const paired=previous?extractBooking(previous.text.trim()+'\n'+text,category):{};
   const keys=Object.keys(fields).filter(k=>fields[k]&&(direct[k]===fields[k]||(!direct[k]&&paired[k]===fields[k]&&
     !Object.hasOwn(extractBooking(previous.text,category),k))));
   if(!keys.length||!bbox)return;
   for(const key of keys)confidence[key]=Math.round(Math.min(confidence[key]??100,score,direct[key]?100:previous.confidence));
   const {x0,y0,x1,y1}=bbox;
   boxes.push({keys,style:{left:x0/width*100+'%',top:y0/height*100+'%',width:(x1-x0)/width*100+'%',height:(y1-y0)/height*100+'%'}});
 });
 return {fields,boxes,confidence};
}

export function partyWarnings(d,gross){
 const out=[];
 const adults=Number(d.adt??d.adults??d.accommodationADT);
 const children=Number(d.chd??d.children??d.accommodationCHD??0);
 const infants=Number(d.inf??d.infants??0);
 const per=Number(String(d.pricePerPerson??'').replace(/\s|USD/gi,'').replace(',','.'));
 if(!['total','person'].includes(d.priceBasis))return out;
 if(!Number.isInteger(adults)||adults<1||![children,infants].every(n=>Number.isInteger(n)&&n>=0)){
   out.push({field:'party',code:'MISSING_DETAILS',label:'Уточните состав туристов для расчёта цены'});
 }else if(per>0&&gross>0&&d.pricePeriod==='full'&&d.surchargesStatus==='none'&&
    d.galaDinner?.status!=='mandatory'&&!children&&!infants&&
    Math.abs(per-gross/(d.priceBasis==='total'?adults:1))>0.01){
   out.push({field:'pricePerPerson',code:'BAD_PRICE',label:'Цена за человека не совпадает с расчётом'});
 }
 return out;
}

export function publicationRisks(f,d){
 const list=[];
 const flag=(field,label,code)=>list.push({field,label,code});
 const start=editorServiceDate(d,f.category,'start'),end=editorServiceDate(d,f.category,'end');
 const stamp=v=>Date.parse(String(v||'').slice(0,10));
 if(stamp(start)>stamp(end))flag('endDate','Возвращение раньше начала поездки','NO_DATES');
 const nights=(stamp(d.checkOut||d.checkOutDate||end)-stamp(d.checkIn||d.checkInDate||start))/86400000;
 if(f.category!=='refused_flight'&&nights>=0&&Number(d.nights)>0&&Number(d.nights)!==nights)
   flag('endDate','Проверьте число ночей и даты проживания','NO_DATES');
 if(d.departureFlightDate&&stamp(d.departureFlightDate)!==stamp(start)&&f.category!=='refused_hotel')
   flag('startDate','Дата вылета отличается от начала поездки','NO_DATES');
 if(d.returnFlightDate&&end&&stamp(d.returnFlightDate)!==stamp(end)&&f.category!=='refused_hotel')
   flag('endDate','Проверьте дату обратного рейса','NO_DATES');
 const destinations=[/фукуок|phu\s*quoc|\bpqc\b/i,/пхукет|phuket|\bhkt\b/i,/дубай|dubai|\bdxb\b/i,/шарм.*шейх|sharm.*shei[kh]|\bssh\b/i,/антали[яи]|antalya|\bayt\b/i,/ташкент|tashkent|\btas\b/i,/самарканд|samarkand|\bskd\b/i];
 const city=text=>destinations.filter(r=>r.test(String(text||'')));
 const hotel=city(d.hotel||d.hotelName),destination=city(d.directionTo||d.city);
 if(f.category!=='refused_flight'&&hotel.length===1&&destination.length===1&&hotel[0]!==destination[0])
   flag('hotel','Город в названии отеля отличается от направления','HOTEL_DETAILS');
 const gross=Number(String(previewPrice(f,d,'tourist')).replace(/\s/g,'').replace(',','.'));
 if((f.currency||'USD')==='USD'&&gross>0&&gross<({refused_tour:50,refused_hotel:10,refused_flight:20})[f.category])
   flag('grossPrice','Необычно низкая цена в USD. Проверьте сумму и единицу','BAD_PRICE');
 return list;
}

export function risks(f,d,now=Date.now()){
 if(!['refused_hotel','refused_tour','refused_flight'].includes(f.category))return [];
 const issues=publicationRisks(f,d);
 const warn=(field,label,code='BAD_PRICE')=>issues.push({field,label,code});
 const price=role=>Number(String(previewPrice(f,d,role)).replace(/\s/g,'').replace(',','.'));
 const net=price('colleague'),gross=price('tourist');
 issues.push(...partyWarnings(d,gross));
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
 const extra={flightBack:d.flightDetails||d.flight_info||d.flight_details,flightRoute:d.flightDetails||d.flight_info||d.flight_details,baggage:d.baggage,handBag:d.handLuggage,transferInfo:d.transfer??d.transferIncluded,insuranceInfo:d.insuranceIncluded??d.insurance};
 for(const [k,v] of Object.entries(extra))if(Object.hasOwn(found,k))current[k]=typeof v==='boolean'?(v?'Да':'Нет'):v;
 const norm=v=>String(v||'').trim().toLowerCase().replace(/\s+/g,' ');
 return Object.entries(current).filter(([k])=>f.category!=='refused_flight'||!['hotel','food','roomCategory'].includes(k)).map(([field,value])=>{
   const next=found[field];
   return {field,value:String(value||''),next,match:!!next&&norm(value)===norm(next),code:field.endsWith('Date')?'NO_DATES':(field==='party'||Object.hasOwn(extra,field))?'MISSING_DETAILS':'HOTEL_DETAILS'};
 });
}
