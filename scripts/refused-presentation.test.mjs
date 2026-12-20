import test from 'node:test';
import assert from 'node:assert/strict';
import {resalePrice,filterResaleTours,resaleCopy} from '../shared/refusedToursPresentation.js';
import {selectRefusedTours} from '../shared/refusedTours.js';
import {renderBody,metadata} from '../shared/seo.js';
import {expiryText} from '../shared/offerPresentation.js';
const now=Date.parse('2026-12-14T20:00:00Z'); // Dec 15 in Tashkent.
const base={id:1,title:'Tour',category:'refused_tour',origin:'Tashkent',destination:'Phuket',start:'2026-12-16',end:'2026-12-23',price:1000,currency:'USD',adults:2,children:0};
test('price cards never infer package price or complete total from party size',()=>{
 const p=resalePrice(base);assert.equal(p.complete,false);assert.equal(p.terms,'За кого указана цена, уточнит поставщик');
 const partial=resalePrice({...base,priceBasis:'person'});assert.match(partial.terms,/за 1 человека · Период цены не указан/);assert.equal(p.base,null);
 for(const amount of [null,undefined,0,NaN])assert.equal(resalePrice({...base,price:amount}).amount,'Цену нужно уточнить');
});
test('known totals keep their unit, include required supplements and separate optional extras',()=>{
 const p=resalePrice({...base,priceBasis:'person',pricePeriod:'night',total:7050,surchargesStatus:'known',surcharges:[{name:'Transfer',amount:50,currency:'USD',basis:'person',period:'once',required:true},{name:'Excursion',amount:20,currency:'USD',basis:'person',period:'once',required:false}]});
 assert.equal(p.complete,true);assert.match(p.terms,/за 1 человека · за весь срок/);assert.match(p.amount,/7\s*050 USD/);assert.match(p.base,/1\s*000 USD/);assert.equal(p.optional,true);assert.equal(p.supplements.length,2);
});
test('seven day filter includes today through day six in Tashkent and excludes missing dates',()=>{
 const list=['2026-12-14','2026-12-15','2026-12-21','2026-12-22',null].map((start,id)=>({...base,id,start}));
 assert.deepEqual(filterResaleTours(list,{days:'7'},now).map(x=>x.id),[1,2]);
 assert.equal(filterResaleTours([base],{destination:'Dubai'},now).length,0);
 assert.equal(filterResaleTours([base],{completeOnly:true},now).length,0);
});
test('nearest departure wins; complete pricing breaks same-date ties, expired offers are excluded',()=>{
 const complete={...base,id:2,priceBasis:'total',pricePeriod:'full',total:1000,surchargesStatus:'none'};
 const offers=[base,complete,{...complete,id:3,start:'2026-12-17'},{...complete,id:4,saleEnds:new Date(now).toISOString()}];
 assert.deepEqual(selectRefusedTours(offers,now).map(x=>x.id),[2,1,3]);
});
test('server HTML contains identical price terms and honest booking guidance in three languages',()=>{
 for(const lang of ['ru','uz','en']){
  const path='/otkaznye-tury-iz-tashkenta',html=renderBody(metadata(path,lang),lang,path,null,[base]);
  assert.ok(html.includes(resalePrice(base,lang).terms));
  assert.ok(!html.includes(resaleCopy(lang).unknownFees));assert.ok(html.includes(resaleCopy(lang).trustTitle));
  assert.ok(html.includes('/'+lang+'/page/contacts'));assert.ok(html.includes('/'+lang+'/page/oferta'));
 }
});
test('Uzbek sale dates are readable numeric dates in Tashkent time',()=>{
 assert.equal(expiryText('2026-12-17T12:00:00Z','uz'),'17.12.2026, 17:00 · Toshkent');
 assert.equal(expiryText('not a date','uz'),'');
});
