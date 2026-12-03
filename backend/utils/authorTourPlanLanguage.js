
const labels=require('../config/authorTourInclusionsI18n.json');
function localizePlan(rows,project,details){
 const lang=String(details.requestLanguage||'ru').slice(0,2);
 const entries=Object.entries(details.authorTranslations?.fields||{}).filter(([key,e])=>/^(title|program\.\d+\.(location|item\.\d+)|detail\.(guideLanguage|meetingPoint))$/.test(key)&&e?.sourceText&&typeof e.translations?.[lang]==='string').sort((a,b)=>b[1].sourceText.length-a[1].sourceText.length);
 const local=(key,text)=>{const e=details.authorTranslations?.fields?.[key];if(e?.manual?.[lang])return e.manual[lang].text;return e&&e.sourceText===text?(e.translations?.[lang]||text):text;};
 const replace=text=>entries.reduce((value,[_key,e])=>String(value||'').split(e.sourceText).join((e.manual?.[lang]?.text??e.translations[lang])),text);
 if(lang==='ru')return rows.map(row=>({...row,title:replace(row.title),brief:replace(row.brief)}));
 if(!['en','uz'].includes(lang))return rows;
 project={...project,title:local('title',project.title),days:project.days.map((d,i)=>({...d,city:local('program.'+i+'.location',d.city),daytime:replace(d.daytime),evening:replace(d.evening)}))};
 details={...details,guideLanguage:local('detail.guideLanguage',details.guideLanguage),meetingPoint:local('detail.meetingPoint',details.meetingPoint)};
 const uz=lang==='uz',t=(en,uzText)=>uz?uzText:en,label=x=>labels[x]?.[lang]||x;
 const requirements={
 hotel:t('Confirm hotel availability, room type and number, meals, check-in and check-out. Quote only the stay in this location.','Mehmonxona mavjudligi, xona turi va soni, ovqatlanish, kirish va chiqishni tasdiqlang. Faqat shu joydagi tunash narxini bering.'),
 transport:t('Specify vehicle type, seats, luggage, itinerary, meeting points, driver hours and overtime. If the exact segment is absent from the programme, clarify it before confirmation.','Transport turi, oʻrinlar, bagaj, yoʻnalish, uchrashuv nuqtalari, haydovchi ish vaqti va ortiqcha soatlarni koʻrsating. Dasturda aniq segment boʻlmasa, tasdiqlashdan oldin aniqlashtiring.'),
 entry_fees:t('Itemise admission for each programme site, guest/residency categories, time slots and booking rules. Exclude places with free entry.','Dasturdagi har bir obyekt chiptasi, mehmon/rezident toifalari, vaqt va bron qoidalarini alohida koʻrsating. Bepul joylar uchun haq qoʻshmang.'),
 guide:t('Specify guide language, guiding hours, evening coverage and overtime.','Gid tili, ish soatlari, kechki hamrohlik va ortiqcha vaqtni koʻrsating.'),
 meals:t('Specify restaurant, time, menu, drinks and dietary requirements. Follow the named programme venues and events.','Restoran, vaqt, menyu, ichimlik va parhez talablarini koʻrsating. Dasturdagi joy va tadbirlarga rioya qiling.'),
 photo:t('Specify shooting duration, locations and permits, edited deliverables and delivery deadline.','Suratga olish davomiyligi, joylar, ruxsatlar, tayyor materiallar soni va topshirish muddatini koʻrsating.')};
 return rows.map(row=>{const c={...row.context,request_language:lang},values=c.item_label?[c.item_label]:c.selected_values.map(label),days=c.day_numbers.map(n=>{const d=project.days[n-1]||{};return n+'. '+(d.city||'')+'\n'+t('Daytime','Kunduzi')+': '+(d.daytime||'')+'\n'+t('Evening','Kechqurun')+': '+(d.evening||'');}).join('\n\n');
 const lines=[t('Tour','Tur')+': '+project.title,t('Service','Xizmat')+': '+values.join(', '),t('Guests','Mehmonlar')+': '+c.pax+' · '+t('Currency','Valyuta')+': '+c.currency,t('Dates','Sanalar')+': '+(c.start_date||t('On request; confirm before booking','Soʻrov boʻyicha; bron oldidan tasdiqlang'))+(c.end_date?' → '+c.end_date:''),t('Programme days','Dastur kunlari')+': '+c.day_numbers.join(', ')+' · '+(row.period==='evening'?t('Evening','Kechqurun'):t('Per itinerary, including evening services','Dastur boʻyicha, kechki xizmatlar bilan')),days];
 if(c.kind==='hotel')lines.push(t('Hotel options','Mehmonxona variantlari')+': '+(c.hotel_options?.join(', ')||t('Suggest options in this location','Ushbu joyda variantlar taklif qiling')),t('Rooms','Xonalar')+': '+(c.accommodation||t('Confirm type and number','Turi va sonini aniqlashtiring')));
 if(c.kind==='guide')lines.push(t('Guide language','Gid tili')+': '+(details.guideLanguage||details.guideLanguages?.join(', ')||t('To be confirmed','Aniqlashtiriladi')));
 if(details.food&&['hotel','meals'].includes(c.kind))lines.push(t('Meal plan','Ovqatlanish turi')+': '+details.food);
 if(c.kind==='transport'&&details.meetingPoint)lines.push(t('Meeting point','Uchrashuv joyi')+': '+details.meetingPoint);
 lines.push(requirements[c.kind]||t('Confirm scope, exact location, performer, duration, permits and restrictions.','Xizmat tarkibi, aniq joyi, ijrochisi, davomiyligi, ruxsat va cheklovlarni tasdiqlang.'),t('Quote NET for this item only, per person or per group, taxes, availability, validity, payment and cancellation conditions. Do not include services requested as separate items.','Faqat shu xizmat uchun bir kishi yoki guruhga NET narxini, soliqlar, mavjudlik, amal qilish muddati, toʻlov va bekor qilish shartlarini bering. Alohida soʻralgan xizmatlarni bu narxga qoʻshmang.'));
 return {...row,context:c,title:(values.join(', ')+' · '+t('day','kun')+' '+c.day_numbers.join('–')+(c.city?' · '+(project.days[c.day_numbers[0]-1]?.city||c.city):'')).slice(0,180),brief:lines.join('\n\n').slice(0,18000)};});
}
module.exports={localizePlan};
