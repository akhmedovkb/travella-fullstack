function validDate(value) {
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||'')))return false;
 const date=new Date(value+'T00:00:00Z');
 return !Number.isNaN(+date)&&date.toISOString().slice(0,10)===value;
}
function validateSearchInput(src) {
 for(const key of ['start_date','end_date','return_from','return_to','stay_from','stay_to','service_from','service_to','visit_from','visit_to','period_from','period_to'])if(src[key]&&!validDate(src[key]))return 'invalid_dates';
 if(src.start_date&&src.end_date&&src.end_date<src.start_date)return 'invalid_date_range';
 if(src.return_from&&src.return_to&&src.return_to<src.return_from)return 'invalid_date_range';
 for(const [a,b] of [['stay_from','stay_to'],['service_from','service_to'],['visit_from','visit_to'],['period_from','period_to']])if(src[a]&&src[b]&&(src[b]<src[a]||(a==='stay_from'&&src[a]===src[b])))return 'invalid_date_range';
 if(src.guests!==undefined&&(!Number.isInteger(Number(src.guests))||Number(src.guests)<1||Number(src.guests)>100))return 'invalid_guests';
 if(['adults','children','infants'].some(key=>src[key]!==undefined)){
  const adults=Number(src.adults??1),children=Number(src.children??0),infants=Number(src.infants??0),total=adults+children+infants;
  if(![adults,children,infants].every(Number.isInteger)||adults<1||children<0||infants<0||infants>adults||total>100||src.guests!==undefined&&Number(src.guests)!==total)return 'invalid_traveler_composition';
 }
 return null;
}
function searchConstraints(src,params) {
 const clauses=[];
 const bind=value=>{params.push(value);return '$'+params.length;};
 const field=key=>`NULLIF(s.details->>'${key}','')`;
 const dateField=key=>`substring(${field(key)} from '^([0-9]{4}-[0-9]{2}-[0-9]{2})(?:$|T| )')`;
 const from=`COALESCE(${['startDate','start_date','dateFrom','startFlightDate','date_from','hotel_check_in','checkIn','date'].map(dateField).join(',')})`;
 const to=`COALESCE(${['endDate','end_date','dateTo','returnDate','date_to','hotel_check_out','checkOut'].map(dateField).join(',')},${from})`;
 // Independent optional bounds: departure and return must each satisfy their range.
 for(const [key,date,op] of [['start_date',from,'>='],['end_date',from,'<='],['return_from',to,'>='],['return_to',to,'<=']]){
  if(src[key])clauses.push(`(${date} IS NOT NULL AND ${date} ${op} ${bind(src[key])})`);
 }
 // Hotel offers must cover the requested stay, not merely overlap it.
 if(src.stay_from)clauses.push(`(${from} IS NOT NULL AND ${from} <= ${bind(src.stay_from)})`);
 if(src.stay_to)clauses.push(`(${to} IS NOT NULL AND ${to} >= ${bind(src.stay_to)})`);
 // A dated event must take place inside the requested visit window.
 if(src.visit_from)clauses.push(`(${from} IS NOT NULL AND ${from} >= ${bind(src.visit_from)})`);
 if(src.visit_to)clauses.push(`(${from} IS NOT NULL AND ${from} <= ${bind(src.visit_to)})`);
 // Flexible services without a published calendar remain available on request.
 if(src.service_from)clauses.push(`(${from} IS NULL OR ${from} <= ${bind(src.service_from)})`);
 if(src.service_to)clauses.push(`(${to} IS NULL OR ${to} >= ${bind(src.service_to)})`);
 // The All category uses neutral trip dates and interval overlap.
 if(src.period_from)clauses.push(`(${to} IS NULL OR ${to} >= ${bind(src.period_from)})`);
 if(src.period_to)clauses.push(`(${from} IS NULL OR ${from} <= ${bind(src.period_to)})`);
 if(Number(src.guests)>1) {
  const adults=`COALESCE(${['adt','adults','accommodationADT'].map(field).join(',')})`;
  const children=`COALESCE(${['chd','children'].map(field).join(',')})`;
  const packageSize=`CASE WHEN s.category IN ('refused_tour','refused_hotel') AND ${adults} ~ '^[0-9]{1,6}$' THEN (${adults}::integer + CASE WHEN ${children} ~ '^[0-9]{1,6}$' THEN ${children}::integer ELSE 0 END)::text END`;
  const capacity=`COALESCE(${['maxGuests','max_guests','seats','capacity','maxPax','max_pax','peopleCount','persons','people','pax'].map(field).join(',')},${packageSize})`;
  clauses.push(`(CASE WHEN ${capacity} ~ '^[0-9]{1,6}$' THEN ${capacity}::integer >= ${bind(Number(src.guests))} ELSE TRUE END)`);
 }
 return clauses;
}
module.exports={validDate,validateSearchInput,searchConstraints};
