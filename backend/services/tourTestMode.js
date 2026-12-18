const {priceForDate} = require('../utils/providerServicePricing');

const cities = {tashkent:'Ташкент', samarkand:'Самарканд'};
const vehicles = ['airport_to_hotel_transfer','driver_hire','intercity_transfer'];
const mealSlots = new Map([
  ['author_040210776e17','обед'], ['author_d6f4be3982b5','ужин'], ['author_romantic_dinner','ужин']
]);
const fail = (message,status=422) => { throw Object.assign(new Error(message), {publicStatus:status}); };

// Only explicitly shared drafts. Never serialize profiles, contacts, attachments,
// internal notes or raw service objects into the test catalogue.
async function catalogue(db){
  const {rows} = await db.query(`
    SELECT x.*, p.id AS provider_id, p.name AS supplier, p.type AS role, p.city_slugs, p.languages AS spoken
    FROM tour_test_members m JOIN providers p ON m.kind='provider' AND p.id=m.account_id
      AND lower(p.email)=m.email AND p.type=m.supplier_type
    JOIN LATERAL (
      SELECT 'mp' AS source,id,category,title,price,details::jsonb AS details,details->>'currency' AS currency
        FROM services WHERE provider_id=p.id AND deleted_at IS NULL AND status='draft' AND moderation_status='draft'
          AND (details->>'qa_key' LIKE 'QA9UZ27-%' OR title LIKE '[TEST] %')
      UNION ALL
      SELECT 'tb',id,category,title,price,details::jsonb,currency FROM provider_services
        WHERE provider_id=p.id AND is_active=false
          AND (details->>'qa_key' LIKE 'QA9UZ27-%' OR title LIKE '[TEST] %')
    ) x ON true
    ORDER BY source,id`);
  return rows.map(row=>{
    const d=row.details || {};
    const city=d.city_slug;
    const languages=Array.isArray(d.languages)?d.languages:[];
    const supported=Array.isArray(row.spoken)?row.spoken.map(v=>v.code||v.language||v):[];
    return {
      id:row.source+'-'+row.id, source:row.source, supplierId:Number(row.provider_id), supplier:row.supplier,
      role:row.role, category:row.category, city, to:d.destination_city || '',
      title:row.title.replace(/^\[(?:TEST|QA9UZ27)\]\s*/,''), price:Number(row.price??d.netPrice),
      mealSlot:row.role==='restaurant'?mealSlots.get(row.category):undefined,
      pairTables:row.role==='restaurant'&&row.category==='author_romantic_dinner'&&
        d.price_unit==='group'&&Number(d.max_guests)===2&&Number.isSafeInteger(d.pair_tables)&&d.pair_tables>0
        ? d.pair_tables : null,
      quota:row.category==='hotel_room'?Number(d.allotment??7):null,
      currency:row.currency||'UZS', unit:d.price_unit, terms:d.rate_terms||'', capacity:Number(d.max_guests||d.seats||0),
      languages:languages.filter(l=>!supported.length||supported.includes(l)),
      inRegion:Array.isArray(row.city_slugs)&&row.city_slugs.includes(city),
      details:d,
    };
  });
}
function publicOffer({details,...offer}) {
  return {...offer, seasons:(details.rate_variants||[]).map(v=>({from:v.valid_from,to:v.valid_to,price:v.price}))};
}
const forBuilder = o => o.source==='tb'||o.category==='hotel_room';

// Same adult price columns and weekend rule as the main Tour Builder.
// Admissions are direct costs, never requests to a supplier.
async function entrySites(db) {
  const {rows}=await db.query(`
    SELECT id, lower(trim(city)) AS city,
      coalesce(nullif(name_ru,''),nullif(name_en,''),name_uz) AS title,
      wk_res_adult, wk_nrs_adult, we_res_adult, we_nrs_adult
    FROM entry_sites WHERE lower(trim(city)) IN ('tashkent','samarkand')
      AND coalesce(currency,'UZS')='UZS' ORDER BY title,id`);
  return rows.map(s=>({...s,id:Number(s.id)}));
}

// Price for a full group sold entirely through agents. Integer arithmetic
// keeps exact percentage boundaries stable, including half-som commission ties.
function protectedPrice(cost,pax,markupPercent,commissionPercent){
  const cents=Math.round(cost*100);
  if(!Number.isSafeInteger(cents)||cents<0) fail('Проверьте себестоимость');
  const target=BigInt(cents)*BigInt(10000+Math.round(markupPercent*100));
  const rate=BigInt(Math.round(commissionPercent*100));
  const divisor=100n*BigInt(pax)*(10000n-rate);
  let price=(target+divisor-1n)/divisor;
  const commission=n=>(n*rate+5000n)/10000n;
  // Rounding the fee on each seat can otherwise eat into the promised profit.
  const minNet=(target+1000000n*BigInt(pax)-1n)/(1000000n*BigInt(pax));
  if(price-commission(price)<minNet)
    price=(minNet*10000n-5000n)/(10000n-rate)+1n;
  const salePerPerson=Number(price), saleTotal=salePerPerson*pax;
  if(!Number.isSafeInteger(saleTotal*100)) fail('Слишком большая сумма продажи');
  const commissionPerPerson=Number(commission(price)),agentPerPerson=salePerPerson-commissionPerPerson;
  return {salePerPerson,saleTotal,commissionPerPerson,agentPerPerson,
    grossProfit:(agentPerPerson*pax*100-cents)/100,directProfit:(saleTotal*100-cents)/100};
}

function calculate(offers,raw={},sites=[]) {
  const {start,pax,language,days}=raw||{};
  if(typeof start!=='string') fail('Проверьте дату начала');
  const date=new Date(start+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!Number.isFinite(+date)||date.toISOString().slice(0,10)!==start||
    !Number.isInteger(pax)||pax<1||pax>50||!['ru','uz','en'].includes(language)||
    !Array.isArray(days)||!days.length||days.length>20) fail('Проверьте даты, язык и размер группы.');
  const index=new Map(offers.filter(forBuilder).map(o=>[o.id,o]));
  const {markupPercent=0,residentType='nrs'}=raw;
  if(!['res','nrs'].includes(residentType)||!Number.isFinite(markupPercent)||markupPercent<0||
     markupPercent>1000||Number(markupPercent.toFixed(2))!==markupPercent) fail('Проверьте категорию билетов и процент наценки.');
  const plan={start,pax,language,days:[]};
  const {commissionPercent}=raw;
  if(commissionPercent!==undefined){
    if(!Number.isFinite(commissionPercent)||commissionPercent<0||commissionPercent>=100||
       Number(commissionPercent.toFixed(2))!==commissionPercent)fail('Комиссия должна быть от 0 до 99,99%.');
    plan.commissionPercent=commissionPercent;
  }
  const admissions=[];
  const siteById=new Map(sites.map(s=>[s.id,s]));
  const items=[], errors=[];
  for(const [i,day] of days.entries()) {
    if(!day||!Object.hasOwn(cities,day.city)||!Array.isArray(day.ids)||day.ids.length>20||
      new Set(day.ids).size!==day.ids.length) fail('Проверьте город и удалите повторяющиеся услуги дня.');
    const {city,ids}=day;
    const on=new Date(+date+86400000*i).toISOString().slice(0,10);
    const {siteIds=[]}=day;
    if(!Array.isArray(siteIds)||siteIds.length>30||new Set(siteIds).size!==siteIds.length)
      fail('Проверьте входные билеты. Один объект можно добавить один раз в день.');
    plan.days.push(siteIds.length?{city,ids,siteIds}:{city,ids});
    const visited=new Set([city]);
    let stop=city;
    const issue=msg=>errors.push('День '+(i+1)+' · '+msg);
    if(!ids.length) issue('Выберите услуги');
    const meals=new Set();
    let hotel=false;
    for(const id of ids) {
      const o=index.get(id);
      if(!o) fail('Тестовый тариф недоступен. Обновите список.');
      const d=o.details;
      if(o.city!==stop||!o.inRegion) issue(o.title+' · вне маршрута');
      if(o.to) {stop=o.to;visited.add(stop);}
      if(o.role==='guide'&&!o.languages.includes(language)) issue(o.title+' · нужен другой язык');
      const room=o.category==='hotel_room';
      if(room && i===days.length-1) issue('Добавьте день выезда из отеля');
      const vehicle=vehicles.includes(o.category);
      if(room&&hotel) issue('Уже выбран отель на эту ночь');
      if(room) hotel=true;
      const capacity=o.capacity;
      if(!capacity || o.currency!=='UZS'||!['person','group','room_night'].includes(o.unit)||
         (d.pricing_mode&&d.pricing_mode!=='fixed')) issue(o.title+' · проверьте условия тарифа');
      if(o.mealSlot){
        if(meals.has(o.mealSlot)) issue('Уже выбран '+o.mealSlot);
        meals.add(o.mealSlot);
      }
      // A price for two is repeatable only if the restaurant supplied a table quota.
      if(o.pairTables){
        if(pax%2) issue('Тариф на двоих требует чётного числа участников');
        if(pax>o.pairTables*2) issue('Доступно столов на двоих: '+o.pairTables);
      }
      const split=room||vehicle||!!o.pairTables;
      const qty=split?Math.ceil(pax/(capacity||1)):o.unit==='person'?pax:1;
      if(!split&&pax>capacity) issue(o.title+' · максимум '+capacity+' чел.');
      // This is a training quota, never book or consume live hotel stock.
      if(room&&qty>Number(d.allotment??7)) issue(o.title+' · нужно '+qty+' номеров, квота '+(d.allotment??7));
      const rate=priceForDate({price:o.price,details:d},on,split?Math.min(capacity,pax):pax);
      if((d.rate_variants?.length&&!rate.variant)||!(rate.amount>0)||(d.quote_valid_until&&on>d.quote_valid_until)) {
        issue(o.title+' · нет тарифа на '+on);
      }
      items.push({id,day:i+1,date:on,city:o.city,supplierId:o.supplierId,supplier:o.supplier,
        title:o.title,terms:o.terms,qty,unit:o.pairTables?'стол на двоих':room?'номер':vehicle?'авто':o.unit==='person'?'чел.':'группа',
        price:rate.amount,amount:rate.amount*qty});
    }
    const kind=[0,6].includes(new Date(on).getUTCDay())?'we':'wk';
    for(const siteId of siteIds){
      const site=siteById.get(siteId);
      if(!site) fail('Объект не найден в справочнике билетов.');
      if(!visited.has(site.city)) issue(site.title+' · вне маршрута');
      const price=Number(site[kind+'_'+residentType+'_adult']);
      if(!Number.isFinite(price)||price<=0) issue(site.title+' · нет тарифа на '+on);
      admissions.push({siteId,day:i+1,date:on,title:site.title,city:site.city,qty:pax,price,amount:price*pax});
    }
    if(days[i+1]&&stop!==days[i+1].city) issue('Добавьте переезд до следующего города');
  }
  const admissionTotal=admissions.reduce((sum,x)=>sum+x.amount,0);
  const total=errors.length?null:items.reduce((sum,x)=>sum+x.amount,admissionTotal);
  const quote={items,errors,total,perPerson:total===null?null:Math.round(total/pax)};
  // Keep legacy drafts comparable on the server until pricing is enabled.
  if(commissionPercent!==undefined||admissions.length||raw.markupPercent!==undefined||raw.residentType!==undefined){
    Object.assign(plan,{markupPercent,residentType});
    const grossProfit=total===null?null:Math.round(total*Math.round(markupPercent*100)/10000);
    const saleTotal=total===null?null:total+grossProfit;
    Object.assign(quote,{admissions,admissionTotal,grossProfit,saleTotal,
      salePerPerson:saleTotal===null?null:Math.round(saleTotal/pax)});
  }
  if(commissionPercent!==undefined&&total!==null)
    Object.assign(quote,protectedPrice(total,pax,markupPercent,commissionPercent));
  return {plan,quote};
}
module.exports={catalogue,entrySites,publicOffer,forBuilder,calculate,fail};
