const {createHash}=require('node:crypto');
const meals=['RO','BB','HB','FB','AI','UAI'];
function preferences(b){
 const p={};
 for(const [key,max] of [['budget',1000000],['guests',50],['stars',5]]){
  if(b[key]==null||b[key]==='')continue;
  const n=Number(b[key]);
  if(!Number.isInteger(n)||n<1||n>max)return null;
  if(key!=='stars'||b.category!=='refused_flight')p[key]=n;
 }
 if(b.meal&&b.category!=='refused_flight'){
  if(!meals.includes(b.meal))return null;
  p.meal=b.meal;
 }
 if(b.flex===true)p.flex=true;
 if(b.drops===true)p.drops=true;
 return p;
}
function enrich(s){
 const photos=Array.isArray(s.photos)?s.photos:[];
 const image=photos.map(x=>typeof x==='string'?x:x?.url).find(x=>/^https:\/\//i.test(x)&&!/[\/]proof(?:[\/_.-]|$)/i.test(x));
 const meal=String(s.food||'').toUpperCase().match(/^(RO|BB|HB|FB|AI|UAI)\b/)?.[1];
 const stars=Number(String(s.stars||'').match(/^([1-5])(?:\D|$)/)?.[1]||String(s.hotel||'').match(/\b([1-5])\s*[*★⭐]/)?.[1])||null;
 const price=Number(s.public_price)>0?Number(s.public_price):null;
 return {...s,image,meal,stars,price,guests:s.adults?Number(s.adults)+Number(s.children||0)+Number(s.infants||0):null};
}
function draft(b){
 const d=b.details||{};
 return enrich({category:b.category,w_to:d.directionTo||d.toCity,city:d.city,w_from:d.directionFrom||d.fromCity,w_country:d.directionCountry||d.country,
 matched_start:String((b.category==='refused_hotel'?d.checkInDate||d.checkIn:d.startFlightDate||d.departureFlightDate||d.departureDate)||d.startDate||d.start_date||'').slice(0,10),
 currency:String(d.currency||'USD').toUpperCase(),public_price:String(d.grossPrice||d.gross_price||'').replace(',','.'),
 adults:d.adt||d.adults||d.accommodationADT||d.passengersCount||(/^DBL$/i.test(d.accommodation)?2:null),children:d.chd||d.children,infants:d.inf||d.infants,
 hotel:d.hotel,food:d.food,stars:d.hotelStars||d.stars});
}
function suitable(w,s){
 const p=w.prefs||{},day=Date.parse(s.matched_start),delta=p.flex?259200000:0;
 return day>=Date.parse(w.start)-delta&&day<=Date.parse(w.end)+delta&&
 (!p.budget||(s.currency==='USD'&&s.price>0&&s.price<=p.budget))&&
 (!p.guests||p.guests===s.guests)&&(!p.stars||s.stars>=p.stars)&&(!p.meal||s.meal===p.meal);
}
function groupKey(w){
 const {drops,...criteria}=w.prefs||{};
 return createHash('sha256').update(JSON.stringify([w.category,w.destination,w.origin,w.start,w.end,criteria])).digest('hex').slice(0,20);
}
function board(rows,offers,id,matches){
 const groups=new Map();
 for(const w of rows){
  const key=groupKey(w);
  if(!groups.has(key)){
   const {category,destination,origin,start,end,prefs}=w;
   const eligible=offers.filter(s=>matches(w,s));
   groups.set(key,{key,category,destination,origin,start,end,prefs,amount:0,supply:eligible.length,
    own:eligible.filter(s=>String(s.provider_id)===String(id)).map(s=>({id:s.id,date:s.matched_start,name:s.hotel||s.title}))});
  }
  groups.get(key).amount++;
 }
 return [...groups.values()].sort((a,b)=>b.amount-a.amount||a.end.localeCompare(b.end));
}
module.exports={preferences,enrich,draft,suitable,groupKey,board};
