const {localizePlan}=require('./authorTourPlanLanguage');
const crypto=require('crypto');
const groups=require('../config/authorTourInclusions.json');
const clean=(v,n=1500)=>String(v??'').trim().slice(0,n);
const lines=v=>[...new Set((Array.isArray(v)?v.flatMap(lines):clean(v,10000).split(/\n|;/)).map(x=>clean(x)).filter(Boolean))];
const key=v=>clean(v).toLowerCase();
const catalog=new Map(groups.flatMap(g=>g.items.map(x=>[key(x),g.title])));
const iso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''))&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v?v:null;
const plus=(date,n)=>date?new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10):null;
const hash=s=>crypto.createHash('sha256').update(s).digest('hex').slice(0,12);
const stable=v=>JSON.stringify(v&&typeof v==='object'?(Array.isArray(v)?v.map(x=>JSON.parse(stable(x))):Object.fromEntries(Object.keys(v).sort().map(k=>[k,JSON.parse(stable(v[k]))]))):v??null);
function sourceContext(d={}){return {...(d.programDays?.some(day=>day.services?.length)?{programDays:d.programDays.map(day=>({services:(day.services||[]).map(r=>({id:r.id,category:r.category,label:clean(r.label,180),period:r.period,selection:r.selection||null}))}))}:{}),startDate:iso(d.startDate),endDate:iso(d.endDate),hotel:clean(d.hotel),hotels:Array.isArray(d.hotels)?d.hotels.map(h=>typeof h==='string'?clean(h):{name:clean(h.name||h.hotel),city:clean(h.city),category:clean(h.category||h.roomType)}):[],food:clean(d.food),accommodation:clean(d.accommodation||d.accommodationCategory),guideLanguage:clean(d.guideLanguage||d.guideLanguages?.join(', ')),meetingPoint:clean(d.meetingPoint)};}
function kindOf(text){
 const t=key(text),group=key(catalog.get(t)||'');
 if(/проживание/.test(group))return 'hotel';
 if(/питание/.test(group))return 'meals';
 if(/транспорт/.test(group))return 'transport';
 if(/проживание/.test(group)||/отель|апартамент|гостев|hotel|accommodation|lodge/.test(t))return 'hotel';
 if(/питание/.test(group)||/питан|завтрак|обед|ужин|dinner|lunch|breakfast|meal/.test(t))return 'meals';
 if(/транспорт/.test(group)||/трансфер|транспорт|перелёт|автобус|transport|transfer|flight/.test(t))return 'transport';
 if(/входн|entry fee|entrance|admission|музе[йи]|исторические объекты|археологические объекты/.test(t))return 'entry_fees';
 if(/фотограф|видеограф|photograph|video/.test(t))return 'photo';
 if(/гид|турлидер|сопровождающ|переводчик|координатор|guide|tour leader/.test(t))return 'guide';
 if(/экскурсионная/.test(group))return 'excursions';
 if(/активности/.test(group))return 'activities';
 return 'extras';
}
function buildRequestPlan(project,details={}){
 const days=Array.isArray(project.days)?project.days:[],start=iso(details.startDate),end=iso(details.endDate),pax=Number(project.pax);
 const included=lines(project.included||details.included||details.includedText);let options=included.map(label=>({label,values:[label],kind:kindOf(label),selected:true,source:'value'}));
 const addDetail=(label,kind)=>{if(label&&!options.some(x=>x.kind===kind))options.push({label:clean(label),kind,selected:false,source:'details'});};
 const hotelNames=lines([details.hotel,...(Array.isArray(details.hotels)?details.hotels.map(h=>typeof h==='string'?h:h.name||h.hotel):[])]);
 addDetail(hotelNames.join(', '),'hotel');if(details.food&&!/^(RO|none|нет)$/i.test(details.food))addDetail(details.food,'meals');
 if(details.guideIncluded)addDetail('Услуги гида','guide');if(details.transportIncluded||details.transfer&&!/^(none|нет)$/i.test(details.transfer))addDetail('Трансфер','transport');
 function combine(test,label,kind){const found=options.filter(test);if(found.length>1){options=options.filter(x=>!found.includes(x));options.push({label,values:found.flatMap(x=>x.values||[x.label]),kind,selected:found.some(x=>x.selected),source:'value'});}}
 combine(x=>x.kind==='hotel','Проживание','hotel');
 combine(x=>x.kind==='entry_fees','Входные билеты / entry fees','entry_fees');
 combine(x=>x.kind==='transport'&&/транспорт|переезд|минивэн|автобус|джип|minivan|bus/i.test(x.label)&&!/жд|перелёт/i.test(x.label),'Транспорт по маршруту','transport');
 combine(x=>x.kind==='meals'&&/завтрак|полупансион|полный пансион|всё включено|обеды|ужины|\b(BB|HB|FB|AI)\b/i.test(x.label),'Питание по программе','meals');
 if(options.some(x=>x.kind==='guide'))combine(x=>x.kind==='guide'&&/услуги гида|локальный гид/i.test(x.label)||/^экскурсии по программе$/i.test(x.label),'Гид и экскурсионная программа','guide');
 const itinerary=days.map((d,i)=>`${i+1}. ${clean(d.city,120)}${plus(start,i)?' · '+plus(start,i):''}\nДнём: ${clean(d.daytime,5000)}\nВечером: ${clean(d.evening,5000)}`).join('\n\n');
 const result=[];
 function add(option,indices,period='day',extra='',overrides={}){
  const first=indices[0]??0,last=indices.at(-1)??first,d=days[first]||{},city=clean(d.city,120),date=plus(start,first);
  const componentKey=`tour:${option.kind}:${first+1}-${last+1}:${hash(option.label)}`;
  const context={kind:option.kind,source:'tour_elements',selected_in_value:option.selected,selected_values:option.values||[option.label],day_numbers:indices.map(i=>i+1),start_date:date,end_date:plus(start,last),city,currency:project.currency,pax,...overrides};
  const scope=indices.map(i=>`${i+1}. ${clean(days[i]?.city,120)}${plus(start,i)?' · '+plus(start,i):''}\nДнём: ${clean(days[i]?.daytime,5000)}\nВечером: ${clean(days[i]?.evening,5000)}`).join('\n\n');
  const brief=[`Тур: ${clean(project.title,180)}`,`Услуга: ${option.label}`,`Выбрано в составе: ${context.selected_values.join(', ')}`,`Гостей: ${pax}. Валюта предложения: ${project.currency}.`,start?`Даты тура: ${start}${end?' — '+end:''}`:'Даты тура по запросу — уточнить до подтверждения.',`Дни программы: ${context.day_numbers.join(', ')}. Период: ${option.kind==='guide'?'по дневной и вечерней программе':period==='evening'?'вечер':'день / по программе'}.`,clean(scope,10000),clean(extra,4000),`Просим указать NET только для этой позиции за человека или за группу, налоги, точный состав услуги, доступность на указанные даты, срок действия цены, условия отмены и оплаты. Услуги, запрошенные отдельными позициями, повторно в эту цену не включать.`].filter(Boolean).join('\n\n');
  result.push({key:componentKey,kind:option.kind,title:`${option.label} · ${indices.length>1?'дни '+context.day_numbers.join('–'):'день '+(first+1)}${city?' · '+city:''}`.slice(0,180),day_number:first+1,period,city,date,selected:option.selected,context,brief:brief.slice(0,18000),needs_program:!days.length||!city});
 }
 for(const option of options){
  const all=days.map((_,i)=>i),indices=all.length?all:[0];
  if(option.kind==='hotel'){
   const nights=days.length>1?all.slice(0,-1):indices,stays=[];
   for(const i of nights){const previous=stays.at(-1);if(previous&&key(days[previous[0]]?.city)===key(days[i]?.city))previous.push(i);else stays.push([i]);}
   for(const stay of stays){const checkout=days.length>1?plus(start,stay.at(-1)+1):end;
    add(option,stay,'day',[`Заселение: ${plus(start,stay[0])||'уточнить'}. Выезд: ${checkout||'уточнить'}.`,hotelNames.length?`Варианты из карточки: ${hotelNames.join(', ')}. Подтвердите подходящий отель именно для этой локации.`:'Конкретный отель не указан — предложите варианты в локации программы.',`Номера: ${clean(details.accommodation||details.accommodationCategory)||'категорию и количество уточнить'}.`,details.food?`Питание в отеле: ${clean(details.food)}.`:'',days.length===1&&start&&end&&start!==end?'В программе заполнен один день; уточните распределение ночёвок по маршруту.':''].filter(Boolean).join('\n'),{end_date:checkout,hotel_options:hotelNames,accommodation:clean(details.accommodation||details.accommodationCategory)});
   }
  }else if(option.kind==='transport'){
   const t=key(option.label),airport=/трансфер|transfer/.test(t),returnLeg=/отель.*(?:аэропорт|вокзал)|hotel.*airport|departure/.test(t),outbound=/аэропорт.*отель|вокзал.*отель|airport.*hotel|arrival/.test(t);
   const special=/перелёт|жд переезд|катер|паром|лошад|верблюд|квадро|багги|канатн/i.test(option.label),matches=special?indices.filter(i=>(/перелёт/.test(t)?/перел|flight|airport/i.test(`${days[i]?.daytime} ${days[i]?.evening}`):/жд/.test(t)?/поезд|train|жд/i.test(`${days[i]?.daytime} ${days[i]?.evening}`):key(`${days[i]?.daytime} ${days[i]?.evening}`).includes(t.split(' ')[0]))):[];
   const slots=special?(matches.length?matches.map(i=>[i]):[indices]):(airport&&returnLeg?[indices.at(-1)]:airport&&outbound?[indices[0]]:indices).map(i=>[i]);
   for(const slot of slots)add(option,slot,'day',`Маршрут/точки встречи: ${slot.map(i=>clean(days[i]?.city,120)).join(' → ')||clean(details.directionFrom)+' → '+clean(details.directionTo)}. Место встречи: ${clean(details.meetingPoint)||'уточнить'}. Подтвердите тип транспорта, вместимость и багаж для ${pax} гостей.${special&&!matches.length?' Точный сегмент и время в программе не определены — уточните перед подтверждением.':''}`);
  }else if(option.kind==='meals'){
   const text=(option.values||[option.label]).join(', '),evening=/ужин|dinner/i.test(text)&&!/завтрак|обед|полупансион|полный пансион|всё включено/i.test(text),special=/национальн|пикник|welcome|дегустац|кофе|вода|снек/i.test(option.label),matches=special?indices.filter(i=>{const body=key(`${days[i]?.daytime} ${days[i]?.evening}`);return /welcome/i.test(option.label)?/welcome|приветствен/.test(body):body.includes(key(option.label).split(' ')[0]);}):[];
   const slots=/welcome dinner/i.test(option.label)?[[indices[0]]]:special?(matches.length?matches.map(i=>[i]):[indices]):indices.map(i=>[i]);
   for(const slot of slots)add(option,slot,evening?'evening':'day',`Учтите выбранное питание: ${text}. ${details.food?'Тип питания из карточки: '+clean(details.food)+'. ':''}Уточните ресторан, время, меню, напитки и диетические ограничения. Названия и мероприятия берите из программы дня.${special&&!matches.length&&!/welcome/i.test(option.label)?' День проведения требует уточнения — запрос охватывает период тура.':''}`);
  }else if(option.kind==='entry_fees'){
   for(const i of indices){const text=[days[i]?.daytime,days[i]?.evening].filter(Boolean).join('\n');add(option,[i],'day',`Объекты программы, для которых необходимо уточнить входные билеты:\n${clean(text,5000)||'объекты не заполнены — уточнить'}\nУкажите стоимость и правила каждого объекта отдельно, категории гостей/резидентство, необходимость бронирования времени. Не добавляйте оплату свободных для посещения мест.`);}
  }else if(option.kind==='guide'){
   for(const i of indices)add(option,[i],'day',`Язык гида: ${clean(details.guideLanguage||details.guideLanguages?.join(', '))||'уточнить'}. Группа: ${pax}. Укажите продолжительность сопровождения, часы работы и сверхурочные.`);
  }else if(['photo','activities','excursions'].includes(option.kind)){
   const matches=all.filter(i=>{const text=key(`${days[i].daytime} ${days[i].evening}`),t=key(option.label);return option.kind==='photo'?/фото|съём|съем|photo|shoot/.test(text):text.includes(t)||t.split(/[\s/]+/).filter(w=>w.length>4).some(w=>text.includes(w));});
   for(const i of matches.length?matches:indices){const eveningText=key(days[i]?.evening),isEvening=option.kind==='photo'?/фото|photo|shoot/.test(eveningText):eveningText.includes(key(option.label));add(option,[i],isEvening?'evening':'day',option.kind==='photo'?'Уточните длительность съёмки, локации и разрешения, количество обработанных материалов и сроки передачи.':'Подтвердите исполнителя, точную локацию, разрешения, продолжительность, ограничения и состав услуги.');}
  }else add(option,indices,'day',`Дополнительная выбранная услуга: ${option.label}. Уточните объём и условия на весь тур.\n${itinerary}`);
 }
 const localized=result,named=project.component_items||[];
 const decorate=(base,entry)=>({...base,key:entry.key,period:entry.period,...(entry.draft_quote?{draft_quote:entry.draft_quote}:{}),title:entry.label===base.context.selected_values.join(', ')?base.title:`${entry.label} · день ${base.context.day_numbers.join('–')}${base.city?' · '+base.city:''}`.slice(0,180),context:{...base.context,parent_key:entry.parent_key,item_label:entry.label,period:entry.period},brief:base.brief.replace(/^Услуга:.*$/m,`Услуга: ${entry.label}`).replace(/Период: [^\n]*\./,`Период: ${entry.period==='evening'?'вечер':'день / по программе'}.`).slice(0,18000)});
 const expanded=localized.map(base=>{const entry=named.find(x=>x.key===base.key&&x.parent_key===base.key);return entry?decorate(base,entry):base;});
 for(const entry of named.filter(x=>x.key!==x.parent_key)){const base=localized.find(x=>x.key===entry.parent_key);if(base)expanded.push(decorate(base,entry));}
 return require('./authorTourProgrammeServices').mergeProgrammeItems(localizePlan(require('./authorTourBundleCoverage').bundleCoverage(require('./authorTourProgrammeScope').programmeScope(expanded,project),project),project,details),project,details);
}
module.exports={buildRequestPlan,kindOf,stable,sourceContext};
