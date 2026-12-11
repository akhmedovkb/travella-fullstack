const test=require('node:test'),assert=require('node:assert/strict');
const {searchConstraints,validateSearchInput}=require('../utils/marketplaceSearchFilters');
test('category dates: stay coverage, service period, visit window and neutral dates',async()=>{
 const {PGlite}=require('@electric-sql/pglite'),db=new PGlite();
 try{
 await db.exec(`CREATE TABLE services(id int,category text,details jsonb);INSERT INTO services VALUES
 (1,'refused_hotel','{"hotel_check_in":"2027-02-10","hotel_check_out":"2027-02-16"}'),
 (2,'refused_hotel','{"hotel_check_in":"2027-02-12","hotel_check_out":"2027-02-14"}'),
 (3,'city_tour_guide','{"startDate":"2027-02-10","endDate":"2027-02-16"}'),
 (4,'city_tour_guide','{}'),
 (5,'city_tour_transport','{"startDate":"2027-03-10","endDate":"2027-03-16"}'),
 (6,'refused_event_ticket','{"date":"2027-02-12T19:00"}');`);
 const ids=async(filters,category)=>{const params=[],where=searchConstraints(filters,params);if(category){params.push(category);where.push('s.category=$'+params.length);}return (await db.query('SELECT id FROM services s WHERE '+where.join(' AND ')+' ORDER BY id',params)).rows.map(x=>x.id);};
 assert.deepEqual(await ids({stay_from:'2027-02-11',stay_to:'2027-02-15'},'refused_hotel'),[1]);
 assert.deepEqual(await ids({service_from:'2027-02-11',service_to:'2027-02-15'},'city_tour_guide'),[3,4]);
 assert.deepEqual(await ids({service_from:'2027-02-11',service_to:'2027-02-15'},'city_tour_transport'),[]);
 assert.deepEqual(await ids({visit_from:'2027-02-11',visit_to:'2027-02-13'},'refused_event_ticket'),[6]);
 assert.deepEqual(await ids({visit_from:'2027-02-13'},'refused_event_ticket'),[]);
 assert.deepEqual(await ids({period_from:'2027-02-11',period_to:'2027-02-15'}),[1,2,3,4,6]);
 assert.equal(validateSearchInput({stay_from:'2027-02-11',stay_to:'2027-02-11'}),'invalid_date_range');
 assert.equal(validateSearchInput({service_from:'2027-02-15',service_to:'2027-02-11'}),'invalid_date_range');
 assert.equal(validateSearchInput({visit_to:'2027-02-30'}),'invalid_dates');
 }finally{await db.close();}
});
