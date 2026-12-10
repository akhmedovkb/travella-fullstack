function validDate(value){if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||'')))return false;const d=new Date(value+'T00:00:00Z');return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===value;}
function validateSearchInput(src){
 for(const key of ['start_date','end_date'])if(src[key]&&!validDate(src[key]))return 'invalid_dates';
 if(src.start_date&&src.end_date&&src.end_date<src.start_date)return 'invalid_date_range';
 if(src.guests!==undefined&&(!Number.isInteger(Number(src.guests))||Number(src.guests)<1||Number(src.guests)>100))return 'invalid_guests';
 return null;
}
function searchConstraints(src,params){
 const clauses=[];const bind=value=>{params.push(value);return '$'+params.length;};
 const from="COALESCE(NULLIF(s.details->>'startDate',''),NULLIF(s.details->>'start_date',''),NULLIF(s.details->>'dateFrom',''),NULLIF(s.details->>'startFlightDate',''),NULLIF(s.details->>'date',''))";
 const to=`COALESCE(NULLIF(s.details->>'endDate',''),NULLIF(s.details->>'end_date',''),NULLIF(s.details->>'dateTo',''),NULLIF(s.details->>'returnDate',''),${from})`;
 // Compare canonical date strings without casting untrusted legacy dates.
 if(src.start_date)clauses.push(`(${to} IS NULL OR ${to} !~ '^\\d{4}-\\d{2}-\\d{2}$' OR ${to} >= ${bind(src.start_date)})`);
 if(src.end_date||src.start_date)clauses.push(`(${from} IS NULL OR ${from} !~ '^\\d{4}-\\d{2}-\\d{2}$' OR ${from} <= ${bind(src.end_date||src.start_date)})`);
 if(Number(src.guests)>1){const cap="COALESCE(NULLIF(s.details->>'maxGuests',''),NULLIF(s.details->>'max_guests',''),NULLIF(s.details->>'seats',''),NULLIF(s.details->>'capacity',''))";clauses.push(`(CASE WHEN ${cap} ~ '^[0-9]{1,6}$' THEN ${cap}::integer >= ${bind(Number(src.guests))} ELSE TRUE END)`);}
 return clauses;
}
module.exports={validDate,validateSearchInput,searchConstraints};
