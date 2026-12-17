const test=require('node:test'),assert=require('node:assert/strict');
const {validateSearchInput,searchConstraints}=require('../utils/marketplaceSearchFilters');
test('validates dates and group size',()=>{assert.equal(validateSearchInput({start_date:'2027-02-30'}),'invalid_dates');assert.equal(validateSearchInput({start_date:'2027-02-14',end_date:'2027-02-11'}),'invalid_date_range');assert.equal(validateSearchInput({guests:'abc'}),'invalid_guests');assert.equal(validateSearchInput({adults:2,children:1,infants:1,guests:4}),null);assert.equal(validateSearchInput({adults:1,children:0,infants:2,guests:3}),'invalid_traveler_composition');assert.equal(validateSearchInput({adults:2,children:1,infants:0,guests:2}),'invalid_traveler_composition');assert.equal(validateSearchInput({guests:14,start_date:'2027-02-11',end_date:'2027-02-15'}),null);});
test('date and guest filters run in PostgreSQL before pagination',{skip:!process.env.QR_TEST_DATABASE_URL&&process.env.AUTHOR_TOUR_TEST_DB!=='1'},async()=>{
 const embedded=process.env.AUTHOR_TOUR_TEST_DB==='1';
 const db=embedded?new (require('@electric-sql/pglite').PGlite)():new (require('pg').Client)({connectionString:process.env.QR_TEST_DATABASE_URL,connectionTimeoutMillis:8000,statement_timeout:5000});
 if(!embedded)await db.connect();
 const setup=sql=>embedded?db.exec(sql):db.query(sql);
 try{await setup(`CREATE TEMP TABLE services(id int,details jsonb,category text DEFAULT 'refused_tour');INSERT INTO services(id,details) VALUES(1,'{"startDate":"2027-02-11","endDate":"2027-02-15","maxGuests":14}'),(2,'{"startDate":"2027-03-11","endDate":"2027-03-15","maxGuests":14}'),(3,'{"startDate":"2027-02-11","endDate":"2027-02-15","maxGuests":2}'),(4,'{"startDate":"legacy invalid","maxGuests":"ask supplier"}'),(5,'{"maxPax":4}'),(6,'{"adt":2,"chd":1}');`);
 const params=[],where=searchConstraints({start_date:'2027-02-11',end_date:'2027-02-15',guests:14},params);assert.deepEqual((await db.query('SELECT id FROM services s WHERE '+where.join(' AND ')+' ORDER BY id',params)).rows.map(r=>r.id),[1]);
 const p=[],w=searchConstraints({start_date:'2027-02-15',guests:14},p);assert.deepEqual((await db.query('SELECT id FROM services s WHERE '+w.join(' AND ')+' ORDER BY id',p)).rows.map(r=>r.id),[2]);
 }finally{if(embedded)await db.close();else await db.end();}
});
