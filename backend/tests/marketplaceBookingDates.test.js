const test=require('node:test'),assert=require('node:assert/strict');
test('booking dates keep calendar days across month/year and timezone boundaries',async()=>{
 const {bookingDates,searchContext}=await import('../../frontend/src/utils/marketplaceBookingDates.mjs');
 assert.deepEqual(bookingDates('2026-12-31','2027-01-02',true,true),['2026-12-31','2027-01-01']);
 assert.deepEqual(bookingDates('2026-12-31','2027-01-02',false,true),['2026-12-31','2027-01-01','2027-01-02']);
 assert.deepEqual(bookingDates('2028-02-28','2028-03-01',true,true),['2028-02-28','2028-02-29']);
 assert.deepEqual(bookingDates('2027-02-30','',false,false),[]);
 assert.deepEqual(bookingDates('2027-02-11','',true,true),[]);
 assert.deepEqual(bookingDates('2027-02-11','2027-02-11',true,true),[]);
 assert.deepEqual(bookingDates('2027-02-11','2027-02-11',false,true),['2027-02-11']);
 assert.equal(searchContext('?stay_from=2027-02-11&stay_to=2027-02-15&adults=2&opened=99&token=private').toString(),'stay_from=2027-02-11&stay_to=2027-02-15&adults=2');
});
