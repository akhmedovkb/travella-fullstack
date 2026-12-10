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
 const from=first([d.startDate,d.start_date,d.dateFrom,d.startFlightDate,d.date_from,d.hotel_check_in,d.checkIn,d.date]);
 const to=first([d.endDate,d.end_date,d.dateTo,d.returnDate,d.date_to,d.hotel_check_out,d.checkOut])||from;
 if(validDate(from)&&days.some(day=>day<from))return 'booking_dates_outside_offer';
 if(validDate(to)&&days.some(day=>day>to))return 'booking_dates_outside_offer';
 return null;
}
module.exports={validateMarketplaceBooking};
