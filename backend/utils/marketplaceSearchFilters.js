function validDate(value) {
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||'')))return false;
 const date=new Date(value+'T00:00:00Z');
 return !Number.isNaN(+date)&&date.toISOString().slice(0,10)===value;
}
function validateSearchInput(src) {
 for(const key of ['start_date','end_date'])if(src[key]&&!validDate(src[key]))return 'invalid_dates';
 if(src.start_date&&src.end_date&&src.end_date<src.start_date)return 'invalid_date_range';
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
 // Canonical dates can be compared without casting legacy or malformed data.
 const lowerBound=`CASE WHEN s.category IN ('refused_tour','refused_ticket','refused_event_ticket') THEN ${from} ELSE ${to} END`;
 if(src.start_date)clauses.push(`(${lowerBound} IS NULL OR ${lowerBound} !~ '^\\d{4}-\\d{2}-\\d{2}$' OR ${lowerBound} >= ${bind(src.start_date)})`);
 if(src.end_date||src.start_date)clauses.push(`(${from} IS NULL OR ${from} !~ '^\\d{4}-\\d{2}-\\d{2}$' OR ${from} <= ${bind(src.end_date||src.start_date)})`);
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
