const test=require('node:test'),assert=require('node:assert/strict');
const backend=require('../ai/bookingPricing');
test('web quotes match bot quotes for fees, periods, unknown terms and gala dinners',async()=>{const web=await import('../../frontend/src/utils/refusalPricing.js');for(const category of ['refused_tour','refused_hotel','refused_flight'])for(const pricePeriod of ['full','night',undefined])for(const basis of ['total','person','room',undefined])for(const currency of ['USD','EUR'])for(const galaDinner of [undefined,{status:'included'},{status:'mandatory',adultPrice:50,currency:'USD'}]){const d={category,startDate:'2027-01-10',endDate:'2027-01-17',grossPrice:2200,priceBasis:basis,pricePeriod,surchargesStatus:'known',surcharges:[{name:'Сбор',amount:25,currency,basis:basis||'total',period:'once',required:true}],galaDinner};assert.deepEqual(web.calculate(d),backend.calculate(d));}});
test('linked hotel dates update legacy aliases and nights but preserve the sale deadline',async()=>{const {updateLinkedDates}=await import('../../frontend/src/utils/moderationEditor.js');const d=updateLinkedDates({checkIn:'2027-01-10',checkOut:'2027-01-17',expiration:'2027-01-09',nights:7},'refused_hotel','end','2027-01-20');assert.equal(d.checkOut,'2027-01-20');assert.equal(d.nights,10);assert.equal(d.expiration,'2027-01-09');});
test('tour nights are not guessed from overnight flight dates',async()=>{const {updateLinkedDates}=await import('../../frontend/src/utils/moderationEditor.js');assert.equal(updateLinkedDates({startDate:'2027-01-10',endDate:'2027-01-17',nights:6},'refused_tour','end','2027-01-18').nights,6);});
test('error routing directs prices and evidence to their visible sections',async()=>{const {editorErrorTarget}=await import('../../frontend/src/utils/moderationEditor.js');assert.equal(editorErrorTarget('grossPrice').section,'pricing');assert.equal(editorErrorTarget('surcharges').section,'pricing');assert.equal(editorErrorTarget('expiration_at').section,'main');assert.equal(editorErrorTarget('proofReviewNote').section,'proof');});
test('recovery is scoped to account/service and rejects broken or expired copies',async()=>{const {editorRecoveryKey,readEditorBackup}=await import('../../frontend/src/utils/moderationEditor.js');assert.notEqual(editorRecoveryKey('admin','account1',1),editorRecoveryKey('admin','account2',1));assert.notEqual(editorRecoveryKey('admin','account1',1),editorRecoveryKey('admin','account1',2));assert.equal(readEditorBackup('garbage'),null);assert.equal(readEditorBackup(JSON.stringify({baseline:'{}',snapshot:'{}',at:1}),86400002),null);assert.ok(readEditorBackup(JSON.stringify({baseline:'{}',snapshot:'{"title":"new"}',at:100}),101));});

test('pricing changes use readable labels and include the before/after total',async()=>{const {moderationChanges}=await import('../../frontend/src/utils/moderationReview.js');const form={category:'refused_tour',currency:'USD'},details={grossPrice:2200,priceBasis:'total',pricePeriod:'full',surchargesStatus:'none'};const changes=moderationChanges({form,details},{form,details:{...details,surchargesStatus:'known',surcharges:[{name:'Сбор',amount:'25',currency:'USD',required:true,basis:'total',period:'once'}]}});assert.ok(changes.some(c=>c.label==='Итог для туристов'&&c.before==='2200 USD'&&c.after==='2225 USD'));assert.ok(changes.some(c=>c.label==='Доплаты'&&c.after.includes('Сбор: 25 USD')));assert.ok(!changes.some(c=>['surcharges','surchargesStatus','pricePeriod'].includes(c.label)));});

test('refusal list links open the shared admin editor with bounded IDs and known sections',async()=>{const {moderationEditorLink}=await import('../../frontend/src/utils/moderationEditor.js');const url=new URL(moderationEditorLink(1363,'price','uz'),'https://travella.uz');assert.equal(url.pathname,'/uz/admin/operations');assert.equal(url.searchParams.get('m_section'),'pricing');assert.equal(url.searchParams.get('m_focus'),'1363');assert.equal(url.searchParams.get('m_direct'),'1');assert.throws(()=>moderationEditorLink('../other'));});

test('shared editor links respect the language router basename',async()=>{const {moderationEditorLink}=await import('../../frontend/src/utils/moderationEditor.js');for(const lang of ['ru','uz','en']){const relative=moderationEditorLink(1363,'price',lang,true);assert.ok(relative.startsWith('/admin/operations?'));assert.ok(!relative.startsWith('/'+lang));const browserPath='/'+lang+relative;assert.ok(browserPath.startsWith('/'+lang+'/admin/operations?'));assert.ok(!browserPath.includes('/'+lang+'/'+lang+'/'));}});

test('per-person suggestions never divide nightly room rates or prices with unknown extras',async()=>{const {canSuggestPerPerson}=await import('../../frontend/src/utils/moderationEditor.js');const d={priceBasis:'total',pricePeriod:'full',surchargesStatus:'none',adt:2};assert.equal(canSuggestPerPerson(d),true);assert.equal(canSuggestPerPerson({...d,priceBasis:'room',pricePeriod:'night'}),false);assert.equal(canSuggestPerPerson({...d,surchargesStatus:'known'}),false);assert.equal(canSuggestPerPerson({...d,adt:0,accommodation:'DBL'}),false);assert.equal(canSuggestPerPerson({...d,galaDinner:{status:'mandatory'}}),false);});

test('closing moderation preserves pending recovery until an explicit decision', () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const source = fs.readFileSync(require.resolve('../../frontend/src/pages/AdminModeration.jsx'), 'utf8');
  const code = source.slice(source.indexOf('const discardEditor ='), source.indexOf('const addPublicPhoto ='));
  for (const offer of [null, {compatible:true}, {compatible:false}]) {
    let cleared = false, closed = false;
    vm.runInNewContext(code + '\nrequestCloseEditor();', {
      recovery: {offer, clear: () => { cleared = true; }},
      editRequestId: {current: 1}, pendingLocateRef: {},
      editSaving:false, imageUploadBusy:false, proofUploadBusy:false, hasUnsavedChanges:false,
      setEditOpen: open => { closed = !open; },
      setEditLoading(){}, setDiscardConfirmOpen(){}, setEditBaseline(){}, setNewImageUrl(){}
    });
    assert.equal(closed, true);
    assert.equal(cleared, !offer);
  }
});
