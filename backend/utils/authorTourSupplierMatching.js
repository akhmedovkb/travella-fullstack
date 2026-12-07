
const {slugifyCity}=require('./cities');
const {kindOf}=require('./authorTourRequestPlan');
const {GUIDE_SERVICE_CATEGORIES,TRANSPORT_SERVICE_CATEGORIES,AUTHOR_SUPPLIER_SERVICES}=require('./providerServiceCatalog');
const labels=require('../config/authorTourInclusionsI18n.json');
const norm=v=>String(v||'').trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[ʻʼ‘’']/g,'').replace(/\s+/g,' ');
const aliases={in:'india',uz:'uzbekistan',deli:'delhi','new-delhi':'delhi','nyu-deli':'delhi',toshkent:'tashkent',indiya:'india',hindiston:'india',uzbekiston:'uzbekistan','o-zbekiston':'uzbekistan',samarkand:'samarkand',samarqand:'samarkand',buxoro:'bukhara'};
const geo=v=>{const slug=slugifyCity(String(v||'').replace(/\([^)]*\)/g,'').trim());return aliases[slug]||slug;};
const list=v=>Array.isArray(v)?v:typeof v==='string'?v.split(/[,;\n]/):[];
const canonical=new Map(Object.entries(labels).flatMap(([key,value])=>[[norm(key),key],[norm(value.en),key],[norm(value.uz),key]]));
const byId=new Map(AUTHOR_SUPPLIER_SERVICES.map(s=>[s.id,s]));
const serviceAliases=require('../config/providerServiceAliases.json');
const categoryOfLabel=new Map(AUTHOR_SUPPLIER_SERVICES.map(s=>[s.label,s.id]));
const serviceCategory=id=>serviceAliases[id]||id;
const guideCore=GUIDE_SERVICE_CATEGORIES.filter(c=>/tour_guide|group_escort/.test(c));
const legacy={
 'Отель':['hotel_room'], 'Услуги гида':guideCore,'Локальный гид':guideCore,'Экскурсии по программе':guideCore,'Турлидер':['group_escort'],'Сопровождающий':['group_escort'],'Переводчик':['translation'],'Координатор группы':['event_coordinator'],'Посещение рынка / базара':['shopping_assistance'],
 'Трансфер аэропорт → отель':['airport_to_hotel_transfer','hotel_transfer'],'Трансфер отель → аэропорт':['hotel_to_airport_transfer','hotel_transfer'],'Трансфер ЖД вокзал → отель':['station_to_hotel_transfer','hotel_transfer'],'Трансфер отель → ЖД вокзал':['hotel_to_station_transfer','hotel_transfer'],
 'Транспорт по маршруту тура':TRANSPORT_SERVICE_CATEGORIES.filter(c=>!/airport|station|hotel_transfer|dinner_transfer|meet_with_sign|extra_waiting/.test(c)),'Транспорт по городу':['city_tour_transport','hourly_driver','half_day_driver','full_day_driver','group_bus'],'Междугородние переезды':['intercity_transfer','border_transfer','one_way_transfer'],'Автобус':['group_bus'],'VIP транспорт':['vip_transfer']
};
const defaults={hotel:'Отель',guide:'Услуги гида',entry_fees:'Входные билеты',transport:'Транспорт по маршруту тура'};
function requirementFor(item,project={},details={}){
 const context=item.context||item.request_context||{},kind=context.kind||item.kind||kindOf(item.title);
 const cities=(context.day_numbers||[]).map(n=>project.days?.[Number(n)-1]?.city).filter(Boolean);
 const rawCity=String(context.city||item.city||'');
 let places=rawCity.split(/\s*(?:→|->|[–—]|\s-\s|\/|,)\s*/u).map(geo).filter(Boolean);
 if(places.length===1&&rawCity.includes('-')&&!aliases[slugifyCity(rawCity)]){const parts=rawCity.split('-').map(geo);const routeCities=new Set(['tashkent','delhi','agra','jaipur','samarkand','bukhara','mumbai','goa']);if(parts.length>1&&parts.every(p=>routeCities.has(p)))places=parts;}
 let values=(context.service_category?[context.service_category]:context.selected_values||[defaults[kind]||item.title||'']).map(v=>canonical.get(norm(v))||v);
 const country=geo(project.country||details.directionCountry);
 // A tour's international departure city is not a local service location.
 const knownCountry={tashkent:'uzbekistan',samarkand:'uzbekistan',bukhara:'uzbekistan',delhi:'india',agra:'india',jaipur:'india',mumbai:'india',goa:'india',kerala:'india'};
 if(country&&places.length>1)places=places.filter(p=>!knownCountry[p]||knownCountry[p]===country);
 if(kind!=='transport'&&places.length>1)places=[places.at(-1)];
 if(cities.length>1){places=cities.flatMap(city=>requirementFor({...item,context:{...context,day_numbers:[],city}},project,details).places);}
 return {kind,values,places:[...new Set(places)],country};
}
function serviceSupports(service,value,kind){
 if(serviceCategory(service.category)===serviceCategory(value))return true;
 const item=byId.get(service.category),canonicalValue=canonical.get(norm(value))||value;
 if(item?.id==='author_custom')return norm(service.details?.author_value_name)===norm(value);
 if(categoryOfLabel.has(canonicalValue)&&serviceCategory(service.category)===serviceCategory(categoryOfLabel.get(canonicalValue)))return true;
 if(item?.label===canonicalValue)return true;
 if((legacy[canonicalValue]||[]).includes(service.category))return true;
 if(kind==='hotel'&&!canonical.has(norm(value)))return item?.kind==='hotel'||service.category==='hotel_room';
 if(canonicalValue==='Транспорт по маршруту тура'&&item?.kind==='transport'&&['Транспорт по маршруту тура','Транспорт по городу','Междугородние переезды','Джип / внедорожник','Минивэн','Автобус','VIP транспорт'].includes(item.label))return true;
 if(kind==='entry_fees'&&item?.label==='Входные билеты')return true;
 if(canonicalValue==='Услуги гида'&&item&&['Локальный гид','Турлидер','Сопровождающий'].includes(item.label))return true;
 if(canonicalValue==='Экскурсии по программе'&&item&&['Услуги гида','Локальный гид'].includes(item.label))return true;
 if(['BB','HB','FB','AI'].includes(value))return item?.label?.includes('('+value+')');
 if(value==='Трансфер')return service.category==='hotel_transfer'||/^(airport_|hotel_to_|station_to_)/.test(service.category)||item?.label?.startsWith('Трансфер');
 return false;
}
function supplierMatches(provider,requirement){
 if(!requirement.places.length)return false;
 const profile=new Set([...list(provider.city_slugs),...list(provider.location)].map(geo).filter(Boolean));
 const covers=(set,place)=>set.has(place)||(requirement.country&&set.has(requirement.country));
 if(!requirement.places.every(place=>covers(profile,place)))return false;
 const services=(provider.offerings||[]).filter(s=>s.is_active!==false).map(s=>({...s,details:typeof s.details==='string'?JSON.parse(s.details):s.details||{}}));
 const values=requirement.values.length?requirement.values:[defaults[requirement.kind]||''];
 const locationSet=s=>{const locations=new Set([s.details.city_slug,s.details.citySlug,s.details.city,s.details.origin_city,s.details.originCity,s.details.destination_city,s.details.destinationCity].map(geo).filter(Boolean));return locations.size?locations:profile;};
 const candidates=services.filter(s=>requirement.places.some(place=>covers(locationSet(s),place)));
 if(requirement.kind==='hotel')return requirement.places.every(place=>candidates.some(s=>covers(locationSet(s),place)&&values.some(v=>serviceSupports(s,v,'hotel'))));
 return requirement.places.every(place=>values.every(value=>candidates.some(s=>covers(locationSet(s),place)&&serviceSupports(s,value,requirement.kind))));
}
const selection=`p.id,p.name,p.type,to_jsonb(p)->'location' AS location,to_jsonb(p)->'city_slugs' AS city_slugs,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('id',s.id,'category',s.category,'details',jsonb_build_object('city_slug',s.details->>'city_slug','city',s.details->>'city','origin_city',s.details->>'origin_city','destination_city',s.details->>'destination_city','author_value_name',s.details->>'author_value_name'))) FROM provider_services s WHERE s.provider_id=p.id AND s.is_active=TRUE),'[]'::jsonb) AS offerings`;
async function hotelCapabilities(db,providers){
 if(!providers.length)return providers;
 const exists=(await db.query("SELECT to_regclass('public.hotel_offers') IS NOT NULL AS ready")).rows[0]?.ready;
 if(!exists)return providers;
 const hotels=(await db.query(`SELECT o.provider_id,o.id,h.city FROM hotel_offers o JOIN hotels h ON h.id=o.hotel_id
   WHERE o.provider_id=ANY($1::bigint[]) AND o.status='active' AND COALESCE(o.ownership_claim_status,'approved')='approved'
     AND (o.valid_to IS NULL OR o.valid_to>=CURRENT_DATE)
     AND EXISTS(SELECT 1 FROM hotel_offer_rates r WHERE r.offer_id=o.id AND r.date_to>=CURRENT_DATE)`,[providers.map(p=>p.id)])).rows;
 return providers.map(p=>({...p,offerings:[...(p.offerings||[]),...hotels.filter(h=>Number(h.provider_id)===Number(p.id)).map(h=>({id:'hotel-offer:'+h.id,category:'hotel_room',details:{city:h.city}}))]}));
}
async function loadSuppliers(db,ids){return hotelCapabilities(db,(await db.query('SELECT '+selection+' FROM providers p WHERE p.id=ANY($1::bigint[])',[ids])).rows);}
async function searchSuppliers(db,owner,q,requirements){
 if(String(q||'').trim().length<2||!requirements.length||requirements.some(r=>!r.places.length))return [];
 const rows=await hotelCapabilities(db,(await db.query('SELECT '+selection+" FROM providers p WHERE p.id<>$1 AND p.name ILIKE $2 ORDER BY p.name,p.id",[owner,'%'+String(q).trim().slice(0,100)+'%'])).rows);
 return rows.filter(p=>requirements.every(r=>supplierMatches(p,r))).slice(0,20).map(p=>({id:p.id,name:p.name,type:p.type,regions:[...new Set(requirements.flatMap(r=>r.places))]}));
}
function validateAuthorServiceProfile(profile,category,details={}){if(!byId.has(category))return null;const set=new Set([...list(profile.city_slugs),...list(profile.location)].map(geo).filter(Boolean));const city=geo(details.city_slug||details.citySlug||details.city);if(!city||!set.has(city))return 'Укажите город услуги из регионов деятельности в профиле';if(category==='author_custom'&&!String(details.author_value_name||'').trim())return 'Укажите название услуги';return null;}
module.exports={validateAuthorServiceProfile,geo,requirementFor,supplierMatches,loadSuppliers,searchSuppliers,serviceSupports};
