const {geo, requirementFor}=require('./authorTourSupplierMatching');

function stayDates(item) {
  const start=item.context?.start_date||item.date, end=item.context?.end_date;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(start||'')||!/^\d{4}-\d{2}-\d{2}$/.test(end||''))return [];
  const dates=[];
  for(let time=Date.parse(start);time<Date.parse(end)&&dates.length<366;time+=86400000)dates.push(new Date(time).toISOString().slice(0,10));
  return dates;
}

// Hotel offers remain the source of accommodation prices. Never mirror them
// into provider_services: doing so would detach prices from the shared inventory.
async function hotelOffers(db,item,project,details={}) {
  const dates=stayDates(item); if(!dates.length)return [];
  const requirement=requirementFor(item,project,details);
  const rows=(await db.query(`SELECT r.id AS rate_id,r.offer_id,r.room_type,r.occupancy_code,r.guest_count,r.meal_plan,r.residency,r.date_from::text,r.date_to::text,r.amount,r.min_stay,r.refundable,
    o.hotel_id,o.provider_id,o.currency,o.title AS offer_title,o.terms,o.is_direct,o.valid_to::text AS valid_until,
    h.name AS hotel_name,h.city,h.country,p.name AS provider_name,to_jsonb(p)->'location' AS location,to_jsonb(p)->'city_slugs' AS city_slugs
    FROM hotel_offer_rates r JOIN hotel_offers o ON o.id=r.offer_id JOIN hotels h ON h.id=o.hotel_id JOIN providers p ON p.id=o.provider_id
    WHERE o.status='active' AND COALESCE(o.ownership_claim_status,'approved')='approved'
      AND (o.valid_from IS NULL OR o.valid_from<=$1::date) AND (o.valid_to IS NULL OR o.valid_to>=$2::date)
      AND r.date_from<=$2::date AND r.date_to>=$1::date
    ORDER BY h.name,p.name,r.room_type,r.id`,[dates[0],dates.at(-1)])).rows;
  const seen=new Set(),matches=[];
  for(const row of rows){
    const profile=[...(Array.isArray(row.location)?row.location:[]),...(Array.isArray(row.city_slugs)?row.city_slugs:[])].map(geo);
    if(!requirement.places.includes(geo(row.city))||!requirement.places.every(place=>profile.includes(place)||profile.includes(requirement.country)))continue;
    if(requirement.country&&geo(row.country)!==requirement.country)continue;
    const key=[row.offer_id,row.room_type,row.occupancy_code,row.meal_plan,row.residency].join('|');
    if(seen.has(key))continue;
    const applicable=rows.filter(r=>r.offer_id===row.offer_id&&r.room_type===row.room_type&&r.occupancy_code===row.occupancy_code&&r.meal_plan===row.meal_plan&&r.residency===row.residency);
    if(!dates.every(date=>applicable.some(r=>r.date_from<=date&&r.date_to>=date)))continue;
    seen.add(key);matches.push({...row,id:key,start_date:dates[0],end_date:item.context.end_date,nights:dates.length,price:Math.min(...applicable.map(r=>Number(r.amount)))});
  }
  return matches.slice(0,200);
}

async function hotelSelection(db,item,project,details,selection,quoteHotel) {
  const offers=await hotelOffers(db,item,project,details),offer=offers.find(o=>o.id===selection?.id);
  const rooms=Number(selection?.rooms);
  if(!offer||!Number.isInteger(rooms)||rooms<1||rooms>100)throw Object.assign(Error('Choose a current hotel rate and a whole number of rooms'),{status:400});
  if(offer.occupancy_code!=='ROOM'&&rooms*Number(offer.guest_count)<project.pax)throw Object.assign(Error('Not enough room capacity for the tour guests'),{status:400});
  let response,status=200;
  const res={status(code){status=code;return this;},json(value){response=value;return this;}};
  await quoteHotel({body:{hotel_id:offer.hotel_id,offer_id:offer.offer_id,dates:stayDates(item),rooms:[{type:offer.room_type,occupancy_code:offer.occupancy_code,quantity:rooms}],meal_plan:offer.meal_plan,residency:offer.residency==='resident'?'resident':'non_resident',pax:project.pax}},res,db,{sourceCurrencyOnly:true});
  if(status!==200||!response?.valid)throw Object.assign(Error(response?.warnings?.join('; ')||response?.error||'Hotel quote unavailable'),{status:409});
  const fx=offer.currency===project.currency?1:Number(selection.fx);
  if(!Number.isFinite(fx)||fx<=0)throw Object.assign(Error('Enter the exchange rate to the tour currency'),{status:400});
  const taxesConfirmed=offer.terms?.taxes_included===true||offer.terms?.taxes_confirmed===true;
  return {offer,quote:response,selection:{id:offer.id,rooms,fx},total:Math.round(response.totals.total*fx*100)/100,taxesConfirmed};
}
module.exports={stayDates,hotelOffers,hotelSelection};
