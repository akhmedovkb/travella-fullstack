import aliases from '../../../backend/config/providerServiceAliases.json' with { type: 'json' };

export function bookingKind(category, providerType) {
  const key = String(category || '').trim().toLowerCase();
  const service = aliases[key] || key;
  // A hotel can be the destination or the supplier of a ride.
  if (/(^|_)transfer$/.test(service)) return 'transfer';
  if (['hotel', 'hotel_room', 'refused_hotel', aliases.hotel_room].includes(key) || providerType === 'hotel') return 'hotel';
  return 'service';
}

export function bookingDates(start,end,hotel=false,multiDay=false){
 const valid=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')&&!Number.isNaN(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
 if(!valid(start))return [];
 if(!hotel&&!multiDay)return [start];
 if(!valid(end)||end<start||(hotel&&end===start))return [];
 const dates=[],last=Date.parse(end+'T00:00:00Z');
 for(let day=Date.parse(start+'T00:00:00Z');hotel?day<last:day<=last;day+=86400000){if(dates.length>=366)return [];dates.push(new Date(day).toISOString().slice(0,10));}
 return dates;
}
export const searchContextKeys=['category','start_date','end_date','return_from','return_to','stay_from','stay_to','service_from','service_to','visit_from','visit_to','period_from','period_to','adults','children','infants','guests'];
export function searchContext(search){const input=new URLSearchParams(search),out=new URLSearchParams();for(const key of searchContextKeys)if(input.has(key))out.set(key,input.get(key));return out;}
