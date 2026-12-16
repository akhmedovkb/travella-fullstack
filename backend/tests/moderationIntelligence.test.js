const test=require('node:test');
const assert=require('node:assert/strict');
test('Compare only compatible saved offers of same supplier',()=>{
 const {matches}=require('../utils/moderationOperations');
 const a={id:1,provider_id:10,category:'refused_hotel',details:{startDate:'2027-01-01',endDate:'2027-01-02',hotel:'A',grossPrice:100}};
 for(const b of [{...a,provider_id:11},{...a,currency:'EUR'},{...a,details:{...a.details,food:'BB'}}]){
   assert.equal(matches([a,{...b,id:2,details:{...b.details,grossPrice:120}}],new Set(['1']))[1].duplicates[0].changes,undefined);
 }
});
test('Image coordinates omit ambiguous lines and low confidence',async()=>{
 const {evidenceLines}=await mod;
 const line={text:'Hotel: Rixos',confidence:95,bbox:{x0:10,x1:60,y0:50,y1:80}};
 const result=evidenceLines([line,{...line,text:'Room: Deluxe',confidence:30}],100,200);
 assert.deepEqual(result.fields,{hotel:'Rixos'});
 assert.equal(result.boxes[0].style.top,'25%');
 assert.equal(evidenceLines([line,{...line,text:'Hotel: Another'}],100,200).boxes.length,0);
});
test('Only compare per-person price for simple adult bookings',async()=>{
 const {partyWarnings}=await mod;
 const d={priceBasis:'total',pricePeriod:'full',surchargesStatus:'none',adt:2,pricePerPerson:'600 USD'};
 assert.equal(partyWarnings(d,1000)[0].field,'pricePerPerson');
 assert.equal(partyWarnings(d,1200).length,0);
 assert.equal(partyWarnings({...d,chd:1},1000).length,0);
 assert.equal(partyWarnings({...d,adt:0},1000)[0].field,'party');
});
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