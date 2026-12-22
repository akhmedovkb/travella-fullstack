const {calculate}=require('../ai/bookingPricing');
const {refusedRoomPackageGuests}=require('../../shared/refusedRoomPackage.mjs');
const {publicPriceTerms}=require('./publicPriceTerms');
const {isServiceActual}=require('../telegram/helpers/serviceActual');
const text=(v,max=160)=>String(v??'').replace(/[<>\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const parse=v=>{try{return typeof v==='string'?JSON.parse(v):v||{};}catch{return {};}};
function publicProse(value){
 if(typeof value!=='string')return '';
 return value.split(/[\r\n]+/).filter(line=>!/(?:\bnet(?:to)?\b|нетто|для коллег|telegram|whatsapp|телефон|паспорт|passport|фио)/i.test(line)).join('\n').replace(/<[^>]*>/g,' ').replace(/https?:\/\/\S+|\b\S+@\S+\.\S+|@[\w.]+/g,'').replace(/\+?\d[\d\s()\-]{7,}\d/g,'').trim().slice(0,2400);
}
function publicSegments(d){
 const lines=String(d.flightDetails||'').slice(0,1600).split(/\r?\n/);
 const legs=[];
 for(const line of lines){
   const route=line.match(/\b([A-Z]{3})\b[^A-Z\n]{0,35}\b([A-Z]{3})\b/);
   const times=line.match(/\b(?:[01]\d|2[0-3]):[0-5]\d\b/g)||[];
   const flight=line.match(/^\s*([A-Z][A-Z0-9]|[0-9][A-Z])[- ]?(\d{1,4})\b/);
   if(route && times.length===2)legs.push({from:route[1],to:route[2],depart:times[0],arrive:times[1],number:flight?flight[1]+flight[2]:''});
   const bag=line.match(/(?:багаж|baggage)\s*:?\s*(\d{1,2})\s*(?:кг|kg)/i);
   if(bag&&legs.length&&legs.at(-1).kg==null)legs.at(-1).kg=Number(bag[1]);
 }
 return legs.slice(0,6);
}
function publicService(row){
 if(!row||row.deleted_at||!['published','active','approved'].includes(String(row.status).toLowerCase())||!['published','active','approved'].includes(String(row.moderation_status).toLowerCase()))return null;
 const d=parse(row.details);if(!isServiceActual(d,row))return null;
 const terms=publicPriceTerms(d);const priceBasis=terms.basis,pricePeriod=row.category==='refused_flight'&&terms.period==='night'?null:terms.period;
 const price=String(d.grossPrice??d.gross_price??d.clientPrice??'').trim().replace(/\s/g,'').replace(',','.');
 const images=parse(row.images);const photos=(Array.isArray(images)?images:[]).filter(x=>!x?.proof&&!x?.private&&x?.type!=="proof").map(x=>typeof x==='string'?x:x?.url).filter(x=>typeof x==='string'&&/^https:\/\//i.test(x)&&!/[\/]proof(?:[\/_.-]|$)/i.test(x));
 const date=v=>/^\d{4}-\d{2}-\d{2}/.test(String(v||''))?String(v).slice(0,10):null;
 const count=v=>Number.isInteger(Number(v))&&Number(v)>=0&&Number(v)<=100?Number(v):null;
 const fees=d.surchargesStatus==='known'&&Array.isArray(d.surcharges)?d.surcharges.slice(0,10).filter(f=>f&&typeof f.required==='boolean'&&['USD','EUR','UZS'].includes(f.currency)&&['person','room','total'].includes(f.basis)&&['once','night'].includes(f.period)&&Number.isFinite(Number(f.amount))&&Number(f.amount)>0).map(f=>({name:text(f.name,80),amount:Number(f.amount),currency:f.currency,required:f.required,basis:f.basis,period:f.period})):[];
 const g=d.galaDinner;const gala=['refused_tour','refused_hotel'].includes(row.category)&&['included','mandatory','optional'].includes(g?.status)?{status:g.status,date:date(g.date),...(['mandatory','optional'].includes(g.status)&&Number(g.adultPrice)>0&&['USD','EUR','UZS'].includes(g.currency)?{adultPrice:Number(g.adultPrice),currency:g.currency}:{})}:null;
 const quote=String(row.category||'').startsWith('refused_')&&String(d.currency||row.currency||'USD').toUpperCase()==='USD'?calculate({...d,grossPrice:price,priceBasis,pricePeriod:pricePeriod||undefined,category:row.category,price:undefined,galaDinner:g?.status==='unknown'?undefined:g}):null;
 return {roomPackageGuests:refusedRoomPackageGuests(d,row.category)||null,authorPriceStatus:row.category==='author_tour'?(d.authorPriceStatus==='complete'?'complete':'preliminary'):null,providerId:Number.isSafeInteger(Number(row.provider_id))&&Number(row.provider_id)>0?Number(row.provider_id):null,providerName:text(row.provider_name),adults:count(d.adt??d.adults??d.accommodationADT),children:count(d.chd??d.children??d.accommodationCHD),saleEnds:d.expiration&&Number.isFinite(Date.parse(d.expiration))?new Date(d.expiration).toISOString():null,surchargesStatus:['none','known','unknown'].includes(d.surchargesStatus)?d.surchargesStatus:'unknown',surcharges:fees,total:quote?.total??null,gala,insuranceIncluded:d.insuranceIncluded===true,transferIncluded:d.transferIncluded===true,location:text(d.location||d.city,100),duration:text(d.duration||d.durationDays,60),guideLanguage:text(d.guideLanguage||d.guideLang,100),tourFormat:text(d.tourFormat||d.format,60),program:row.category==='author_tour'?publicProse(d.program||d.tourProgram||d.itinerary):'',id:Number(row.id),title:text(row.title),category:text(row.category,60),origin:text(d.directionFrom||d.fromCity,70),destination:text(d.directionTo||d.toCity||d.city,70),country:text(d.directionCountry||d.country,70),start:date(d.startDate||d.checkInDate||d.departureFlightDate),end:date(d.endDate||d.checkOutDate||d.returnFlightDate),hotel:text(d.hotel||d.hotelName),room:text(d.roomCategory||d.accommodationCategory,100),accommodation:text(d.accommodation,60),food:text(d.food||d.meal,60),price:/^\d+(?:\.\d{1,2})?$/.test(price)&&Number(price)>0?Number(price):null,currency:text(d.currency||row.currency||'USD',3).toUpperCase(),priceBasis,pricePeriod,image:photos[0]||null,...(row.category==="refused_tour"?{photos:[...new Set(photos)].slice(0,20),segments:publicSegments(d),verified:row.verified===true,rating:Number(row.stars)||null,reviews:Number(row.reviews)||0}:{}),updated:row.updated_at&&Number.isFinite(+new Date(row.updated_at))?new Date(row.updated_at).toISOString():null};
}
const eligible="deleted_at IS NULL AND LOWER(status) IN ('published','active','approved') AND LOWER(COALESCE(moderation_status,'')) IN ('published','active','approved')";
function createSeoPublicServices(pool){return {
 async tashkentRefusedTours(){
  const {rows}=await pool.query(`SELECT id,title,category,details,status,moderation_status,expiration_at,currency
    FROM services WHERE ${eligible} AND category='refused_tour'
    AND (expiration_at IS NULL OR expiration_at > NOW())`);
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tashkent',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  return rows.map(publicService).filter(item=>item
    && /^(?:ташкент|tashkent|toshkent|tas)(?:$|[\s,(/-])/i.test(item.origin)
    && (!item.start || item.start>=today))
    .sort((a,b)=>(a.start||'9999').localeCompare(b.start||'9999')||b.id-a.id);
 },
 async one(id){if(!Number.isSafeInteger(id)||id<=0)return null;const r=await pool.query(`SELECT id,title,category,images,details,status,moderation_status,expiration_at,updated_at,currency,provider_id,(SELECT name FROM providers WHERE providers.id=services.provider_id) AS provider_name,(SELECT to_jsonb(p)->'is_verified' FROM providers p WHERE p.id=services.provider_id) AS verified,(SELECT ROUND(AVG(rating)::numeric,1) FROM reviews WHERE provider_id=services.provider_id) AS stars,(SELECT COUNT(*) FROM reviews WHERE provider_id=services.provider_id) AS reviews FROM services WHERE id=$1 AND ${eligible}`,[id]);return publicService(r.rows[0]);},
 async list({after=0,before=2147483647,limit=500}={}){const size=Math.min(1000,Math.max(1,Number(limit)||500));const r=await pool.query(`SELECT id,title,category,images,details,status,moderation_status,expiration_at,updated_at,currency,provider_id,(SELECT name FROM providers WHERE providers.id=services.provider_id) AS provider_name FROM services WHERE ${eligible} AND id>$1 AND id<$2 ORDER BY id LIMIT $3`,[after,before,size]);const max=await pool.query(`SELECT COALESCE(MAX(id),0) AS id FROM services WHERE ${eligible}`);return {items:r.rows.map(publicService).filter(Boolean),nextCursor:r.rows.length===size?Number(r.rows.at(-1).id):null,maxId:Number(max.rows[0]?.id||0)};}
 ,async provider(id){
  if(!Number.isSafeInteger(id)||id<=0)return null;
  const r=await pool.query('SELECT id,name,type,location,languages FROM providers WHERE id=$1 LIMIT 1',[id]);
  const row=r.rows[0];if(!row||!text(row.name))return null;
  const location=typeof row.location==='string'?row.location:Array.isArray(row.location)?row.location.filter(x=>typeof x==='string').join(', '):[row.location?.city,row.location?.region,row.location?.country].filter(x=>typeof x==='string').join(', ');
  const languages=parse(row.languages);const list=Array.isArray(languages)?languages:[];
  const s=await pool.query(`SELECT id,title,category,images,details,status,moderation_status,expiration_at,updated_at,currency,provider_id,(SELECT name FROM providers WHERE providers.id=services.provider_id) AS provider_name FROM services WHERE provider_id=$1 AND ${eligible} ORDER BY updated_at DESC LIMIT 100`,[id]);
  return {id:Number(row.id),name:text(row.name),type:text(row.type,70),location:text(location,150),languages:list.map(x=>text(typeof x==='string'?x:x?.code,30)).filter(Boolean).slice(0,20),services:s.rows.map(publicService).filter(Boolean).slice(0,24)};
 }
};}
module.exports={publicService,createSeoPublicServices};
