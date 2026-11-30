const test=require('node:test'),assert=require('node:assert/strict');
const {buildRequestPlan,sourceContext,stable}=require('../utils/authorTourRequestPlan');
const p={title:'India Valentine',country:'India',currency:'USD',pax:14,included:'Отель\nАвтобус\nТранспорт по маршруту тура\nВходные билеты\nМузеи\nУслуги гида\nЭкскурсии по программе\nЗавтраки (BB)\nУжины\nФотограф\nСтраховка',excluded:'Виза',days:[{city:'Delhi',daytime:'Airport transfer, Lodhi Garden',evening:'Welcome dinner at Indian Accent'},{city:'Delhi',daytime:'Humayun’s Tomb and Sunder Nursery',evening:'Bollywood evening at Haveli Dharampura'},{city:'Agra',daytime:'Mustard field photoshoot',evening:'Mehtab Bagh sunset'},{city:'Delhi',daytime:'Taj Mahal photography and transfer to Delhi',evening:'Valentine dinner at Sevilla'},{city:'Delhi',daytime:'Airport transfer',evening:''}]};
const d={startDate:'2027-02-11',endDate:'2027-02-15',hotel:'The Imperial / Courtyard by Marriott Agra',accommodation:'DBL',guideLanguage:'Russian',food:'BB',own_cost:9999,markup_value:99};
test('plan comes from selected elements, merges overlapping attributes, and carries dates and programme',()=>{
 const plan=buildRequestPlan(p,d),hotel=plan.filter(x=>x.kind==='hotel');assert.equal(hotel.length,3);assert.deepEqual(hotel[0].context.day_numbers,[1,2]);assert.equal(hotel[0].context.start_date,'2027-02-11');assert.equal(hotel[0].context.end_date,'2027-02-13');assert.match(hotel[0].brief,/The Imperial/);assert.match(hotel[0].brief,/DBL/);
 assert.equal(plan.filter(x=>x.kind==='transport').length,5,'Bus and route transport are specifications of the same transport request');
 assert.equal(plan.filter(x=>x.kind==='entry_fees').length,5,'Museum access must not duplicate entry-fee costing');
 assert.equal(plan.filter(x=>x.kind==='guide').length,5);assert.match(plan.find(x=>x.kind==='guide').brief,/Russian/);
 assert.equal(plan.filter(x=>x.kind==='meals').length,5);assert.deepEqual(plan.find(x=>x.kind==='meals').context.selected_values,['Завтраки (BB)','Ужины']);
 assert.deepEqual(plan.filter(x=>x.kind==='photo').map(x=>x.day_number),[3,4]);assert.match(plan.find(x=>x.kind==='entry_fees'&&x.day_number===4).brief,/Taj Mahal/);
 assert.ok(!plan.some(x=>x.context.selected_values.includes('Виза')));assert.ok(plan.some(x=>x.kind==='extras'&&x.context.selected_values.includes('Страховка')));
 const output=JSON.stringify(plan);assert.ok(!output.includes('9999'));assert.ok(!output.includes('markup_value'));assert.ok(!output.includes('own_cost'));assert.ok(plan.every(x=>x.brief.includes('NET')&&x.brief.length<=18000));
 assert.deepEqual(plan.map(x=>x.key),buildRequestPlan(p,d).map(x=>x.key));
});
test('missing dates and details remain explicit; no daily invented flights or impossible dates',()=>{
 const plan=buildRequestPlan({...p,included:'Внутренний перелёт\nВиза',days:[{city:'Delhi',daytime:'Gardens',evening:'Dinner'},{city:'Agra',daytime:'Taj Mahal',evening:''}]},{startDate:'2027-02-31'});
 assert.equal(plan.filter(x=>x.kind==='transport').length,1);assert.equal(plan[0].date,null);assert.match(plan[0].brief,/не определены/);
 assert.ok(buildRequestPlan({...p,included:'Отель',days:[]},{}).every(x=>x.needs_program));
 const detailsOnly=buildRequestPlan({...p,included:''},{hotel:'The Imperial'});assert.equal(detailsOnly[0].selected,false);
 assert.equal(sourceContext(d).markup_value,undefined);assert.equal(stable({a:1,b:2}),stable({b:2,a:1}));
});

test('request plan localizes system text while keeping keys and user programme intact',()=>{
 const p={title:'Seven Love Stories',currency:'USD',pax:14,days:[{city:'Agra',daytime:'Taj Mahal visit and couples photography',evening:'Private dinner'}],included:'Услуги гида\nВходные билеты'};
 const ru=buildRequestPlan(p,{startDate:'2027-02-14'}),en=buildRequestPlan(p,{startDate:'2027-02-14',requestLanguage:'en'}),uz=buildRequestPlan(p,{startDate:'2027-02-14',requestLanguage:'uz'});
 assert.deepEqual(en.map(x=>x.key),ru.map(x=>x.key));assert.deepEqual(uz.map(x=>x.key),ru.map(x=>x.key));assert.ok(en.some(x=>x.title.includes('Guide services')));assert.ok(uz.some(x=>x.title.includes('Gid xizmatlari')));assert.ok(en.every(x=>x.brief.includes('Taj Mahal visit and couples photography')));assert.ok(uz.every(x=>x.brief.includes('Taj Mahal visit and couples photography')));assert.ok(en.every(x=>x.brief.includes('Quote NET')));assert.ok(uz.every(x=>x.context.request_language==='uz'));
});

test('saved user translations appear in supplier briefs without changing request identity',()=>{
 const project={title:'Любовь',currency:'USD',pax:14,included:'Услуги гида',days:[{city:'Agra',daytime:'Рассвет у Тадж-Махала',evening:''}]};const details={requestLanguage:'en',authorTranslations:{fields:{title:{sourceText:'Любовь',translations:{ru:'Любовь',en:'Love',uz:'Sevgi'}},'program.0.item.0':{sourceText:'Рассвет у Тадж-Махала',translations:{ru:'Рассвет у Тадж-Махала',en:'Sunrise at the Taj Mahal',uz:'Taj Mahalda quyosh chiqishi'}}}}};const en=buildRequestPlan(project,details);assert.ok(en[0].brief.includes('Sunrise at the Taj Mahal'));assert.ok(en[0].brief.includes('Love'));const ru=buildRequestPlan(project,{...details,requestLanguage:'ru'});assert.equal(en[0].key,ru[0].key);assert.ok(ru[0].brief.includes('Рассвет у Тадж-Махала'));
});

test('manual language versions take priority in supplier briefs even after the source changed',()=>{
 const project={title:'Любовь',currency:'USD',pax:14,included:'Услуги гида',days:[{city:'Agra',daytime:'Новый рассвет',evening:''}]};const details={requestLanguage:'en',authorTranslations:{fields:{title:{sourceText:'Любовь',translations:{en:'Automatic love'},manual:{en:{text:'TRAVELLA love journey',sourceText:'Старое название'}}},'program.0.item.0':{sourceText:'Новый рассвет',translations:{en:'Automatic sunrise'},manual:{en:{text:'Handwritten sunrise',sourceText:'Старый рассвет'}}}}}};const plan=buildRequestPlan(project,details);assert.ok(plan[0].brief.includes('TRAVELLA love journey'));assert.ok(plan[0].brief.includes('Handwritten sunrise'));assert.ok(!plan[0].brief.includes('Automatic sunrise'));assert.equal(project.days[0].daytime,'Новый рассвет');
});
