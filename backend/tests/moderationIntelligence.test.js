const test=require('node:test');
const assert=require('node:assert/strict');
const mod=import('../../frontend/src/utils/moderationIntelligence.js');
test('Booking labels, guest counts, date and meal conflicts',async()=>{
 const {extractBooking}=await mod;
 assert.deepEqual(extractBooking('Даты: 01.12.2027 — 08.12.2027\nHotel: Rixos\nRoom: Deluxe\nПитание: BB\n2AD + 1CHD\nФИО: Test'),{startDate:'2027-12-01',endDate:'2027-12-08',hotel:'Rixos',roomCategory:'Deluxe',food:'BB',party:'2 + 1'});
 assert.deepEqual(extractBooking('Hotel: Aaaa\nHotel: Bbbb\nMeal: BB\nMeal: HB\nЗаезд: 30.02.2027\nПаспорт: 123456'),{hotel:null,food:null});
});
test('Flight comparison excludes stay fields and does not accept unreadable values',async()=>{
 const {compareBooking}=await mod;
 const result=compareBooking({category:'refused_flight'},{adt:2},{startDate:'2027-01-01'},{startDate:null,hotel:'Test',party:'2 + 0'});
 assert.equal(result.length,2);assert.equal(result[0].match,false);assert.equal(result[1].match,true);
});
test('Sale window and local midnight, markup and incomplete mandatory fees',async()=>{
 const {risks}=await mod;
 const f={category:'refused_tour',expiration_at:'2027-01-02T09:00'};
 const now=Date.parse('2027-01-01T19:01Z');
 const d={departureFlightDate:'2027-01-01',netPrice:200,grossPrice:100,galaDinner:{status:'mandatory'}};
 assert.deepEqual(risks(f,d,now).map(i=>i.field),['grossPrice','surcharges','startDate','expiration_at']);
 assert.match(risks(f,{},now+86400000)[0].label,/истёк/);
 assert.equal(risks({category:'refused_hotel'},{netPrice:100,grossPrice:150},now).length,0);
 assert.equal(risks({category:'refused_hotel'},{netPrice:100,grossPrice:151},now).length,1);
});