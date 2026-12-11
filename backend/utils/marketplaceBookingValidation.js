const normalizeDate=value=>{const date=String(value||'').match(/^(\d{4}-\d{2}-\d{2})(?:$|T| )/)?.[1];return validDate(date)?date:null;};
const {validDate}=require('./marketplaceSearchFilters');
function validateMarketplaceBooking(service,details,days) {
 if(!days.length||days.length>366||days.some(day=>!validDate(day)))return 'invalid_booking_dates';
 const adults=Number(details?.pax_adult??1),children=Number(details?.pax_child??0),infants=Number(details?.pax_infant??0);
 if(!Number.isInteger(adults)||adults<1||!Number.isInteger(children)||children<0||!Number.isInteger(infants)||infants<0||infants>adults||adults+children+infants>100)return 'invalid_booking_guests';
 const d=service.details||{};
 const first=values=>values.find(value=>value!==undefined&&value!==null&&String(value).trim()!=='');
 let limit=Number(first([d.maxGuests,d.max_guests,d.maxPax,d.max_pax,d.seats,d.capacity,d.peopleCount,d.persons,d.people,d.pax]));
 if(!limit&&['refused_tour','refused_hotel'].includes(service.category))limit=Number(d.adt||d.adults||d.accommodationADT||0)+Number(d.chd||d.children||0);
 if(limit>0&&adults+children+infants>limit)return 'booking_capacity_exceeded';
 const from=normalizeDate(first([d.startDate,d.start_date,d.dateFrom,d.startFlightDate,d.date_from,d.hotel_check_in,d.checkIn,d.date]));
 const to=normalizeDate(first([d.endDate,d.end_date,d.dateTo,d.returnDate,d.date_to,d.hotel_check_out,d.checkOut]))||from;
 if(validDate(from)&&days.some(day=>day<from))return 'booking_dates_outside_offer';
 if(validDate(to)&&days.some(day=>day>to))return 'booking_dates_outside_offer';
 const hotel=service.category==='refused_hotel'||details?.type==='hotel';
 if(hotel){
  const checkIn=details?.check_in,checkOut=details?.check_out;
  if(!validDate(checkIn)||!validDate(checkOut)||checkOut<=checkIn)return 'invalid_hotel_stay';
  const expected=[];for(let day=Date.parse(checkIn+'T00:00:00Z');day<Date.parse(checkOut+'T00:00:00Z');day+=86400000){if(expected.length>=366)return 'invalid_hotel_stay';expected.push(new Date(day).toISOString().slice(0,10));}
  if(JSON.stringify([...new Set(days)].sort())!==JSON.stringify(expected))return 'invalid_hotel_nights';
  if(from&&checkIn<from||to&&checkOut>to)return 'booking_dates_outside_offer';
 }
 return null;
}
module.exports={validateMarketplaceBooking};
