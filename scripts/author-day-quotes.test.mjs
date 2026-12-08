import test from 'node:test';
import assert from 'node:assert/strict';
import {authorDayQuoteReferences} from '../frontend/src/utils/authorDayQuoteReferences.js';
test('manual NET and alternatives reference existing component IDs without copying prices',()=>{
 const rows=[{id:'meal-silver',component_key:'meal',day_number:3,entered_by_owner:true,net_price:751.6,selected:false,cost_included:false,terms:'Silver original conditions',request_context:{kind:'meals',day_numbers:[3]}},{id:'meal-gold',component_key:'meal',day_number:3,entered_by_owner:true,net_price:835.87,selected:true,terms:'Gold original conditions',request_context:{kind:'meals',day_numbers:[3]}}];
 const project={requests:rows},before=JSON.stringify(project),linked=authorDayQuoteReferences(project,2);
 assert.equal(linked.length,1);assert.equal(linked[0].quotes[0].id,'meal-gold');assert.equal(linked[0].quotes[1].terms,'Silver original conditions');assert.equal(linked[0].quotes[0],rows[1]);assert.equal(authorDayQuoteReferences(project,0).length,0);assert.equal(JSON.stringify(project),before);
});
test('one photo package is shown on its three days under the same accounting key',()=>{
 const packageQuote={id:'studio',component_key:'photo-package',entered_by_owner:true,net_price:913.57,selected:true,request_context:{kind:'photo',day_numbers:[2,3,4]}};
 const project={requests:[packageQuote,{...packageQuote,id:'removed',request_context:{obsolete:true,day_numbers:[2,3,4]}},{...packageQuote,id:'pending',net_price:null}]};
 for(const index of [1,2,3]){const linked=authorDayQuoteReferences(project,index);assert.equal(linked.length,1);assert.equal(linked[0].key,'photo-package');assert.equal(linked[0].quotes[0],packageQuote);assert.deepEqual(linked[0].days,[2,3,4]);}
 assert.equal(authorDayQuoteReferences(project,4).length,0);assert.equal(project.requests.length,3);
});
