import test from 'node:test';
import { createRequire } from 'node:module';
const { buildServiceMessage } = createRequire(import.meta.url)('../backend/utils/telegramServiceCard.js');
import assert from 'node:assert/strict';
import { editorServiceDate, updateEditorServiceDate } from '../frontend/src/utils/moderationEditor.js';

test('tour dates remain consistent after save and reopening, including stale flight aliases', () => {
 const original={startDate:'2026-12-31',endDate:'2027-01-08',departureFlightDate:'2026-12-31',returnFlightDate:'2027-01-08',expiration:'2026-12-30T19:00:00Z',flightDetails:'C6-5521',checkInDate:'2027-01-01'};
 let edited=updateEditorServiceDate(original,'refused_tour','start','2027-01-02');
 edited=updateEditorServiceDate(edited,'refused_tour','end','2027-01-09');
 const reopened=JSON.parse(JSON.stringify(edited));
 assert.equal(editorServiceDate(reopened,'refused_tour','start'),'2027-01-02');assert.equal(reopened.departureFlightDate,reopened.startDate);assert.equal(reopened.returnFlightDate,reopened.endDate);
 assert.equal(reopened.expiration,original.expiration);assert.equal(reopened.flightDetails,original.flightDetails);assert.equal(reopened.checkInDate,original.checkInDate);assert.equal(original.startDate,'2026-12-31');
 const text=buildServiceMessage({id:1303,title:'TEST',category:'refused_tour',details:reopened},'refused_tour','client').text;
 assert.match(text,/02\.01\.2027/);assert.match(text,/09\.01\.2027/);assert.doesNotMatch(text.split("\n").find(line=>line.startsWith("📅")),/31\.12\.2026|08\.01\.2027/);
});
test('hotel edits synchronize stay aliases without changing flight dates',()=>{
 const before={checkIn:'2027-01-01',checkInDate:'2027-01-01',checkOutDate:'2027-01-08',departureDate:'2027-01-08',departureFlightDate:'2026-12-31'};
 assert.equal(editorServiceDate(before,'refused_hotel','start'),'2027-01-01');
 const after=updateEditorServiceDate(updateEditorServiceDate(before,'refused_hotel','start','2027-01-02'),'refused_hotel','end','2027-01-09');
 assert.equal(after.checkIn,after.startDate);assert.equal(after.checkInDate,after.startDate);assert.equal(after.checkOutDate,after.endDate);assert.equal(after.departureDate,after.endDate);assert.equal(after.departureFlightDate,before.departureFlightDate);
});
test('flight edits update all existing aliases and clearing does not revive a stale date',()=>{
 const before={departureDate:'2027-01-01',startFlightDate:'2027-01-01',returnDate:'2027-01-08',endFlightDate:'2027-01-08'};
 const after=updateEditorServiceDate(updateEditorServiceDate(before,'refused_flight','start','2027-01-02'),'refused_flight','end','');
 assert.equal(after.departureDate,'2027-01-02');assert.equal(after.startFlightDate,'2027-01-02');assert.equal(after.returnDate,'');assert.equal(after.endFlightDate,'');assert.equal(editorServiceDate(after,'refused_flight','end'),'');
});
