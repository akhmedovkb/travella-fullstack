import test from 'node:test';import assert from 'node:assert/strict';
import {moderationChanges,moderationWarnings} from '../frontend/src/utils/moderationReview.js';
import {nextModerationService,writeQueueLocation,readQueueLocation} from '../frontend/src/utils/moderationQueue.js';
test('change review groups date aliases and identifies proof and photo replacements without showing URLs',()=>{
 const before={form:{title:'Tour',category:'refused_tour'},details:{startDate:'2027-01-02',departureFlightDate:'2027-01-02',proofImages:['old-private-url']},images:['old-image']};
 const after={form:before.form,details:{...before.details,startDate:'2027-01-03',departureFlightDate:'2027-01-03',proofImages:['new-private-url']},images:['new-image']};
 const changes=moderationChanges(before,after);assert.deepEqual(changes.map(x=>x.label),['Начало','Фото карточки','Подтверждения']);assert.doesNotMatch(JSON.stringify(changes),/private-url|new-image/);assert.equal(changes[0].before,'2027-01-02');assert.equal(changes[0].after,'2027-01-03');assert.deepEqual(moderationChanges(before,before),[]);
});
test('warnings distinguish nights, expiration and confirmed package per-person price from unknown units',()=>{
 const d={startDate:'2027-01-02',endDate:'2027-01-09',nights:6,expiration:'2027-01-04',adt:2,chd:0,grossPrice:2000,pricePerPerson:800,priceBasis:'total'};
 const fields=moderationWarnings({category:'refused_tour'},d,Date.parse('2026-12-01')).map(x=>x.field);assert.deepEqual(fields,['nights','expiration_at','pricePerPerson']);assert.ok(!moderationWarnings({}, {...d,priceBasis:undefined},0).some(x=>x.field==='pricePerPerson'));
 assert.ok(moderationWarnings({}, {...d,expiration:'2025-01-01'},Date.parse('2026-01-01')).some(x=>/истёк/.test(x.message)));
 assert.ok(moderationWarnings({}, {proofReviewStatus:'rejected'},0).some(x=>x.field==='proofReviewNote'));
 assert.deepEqual(moderationWarnings({}, {proofReviewStatus:'rejected',proofReviewNote:'Unreadable'},0),[]);
});
test('queue continues to next survivor without losing filters, sort or page',()=>{const params=new URLSearchParams('tab=moderation&m_status=returned&m_q=hotel&m_sort=oldest&m_page=3&m_focus=1');const next=writeQueueLocation(params,{focus:nextModerationService([{id:1},{id:2}],1,[{id:2},{id:3}])});const state=readQueueLocation(next);assert.equal(state.focus,2);assert.equal(state.q,'hotel');assert.equal(state.page,3);assert.equal(state.sort,'oldest');assert.equal(state.status,'returned');});
