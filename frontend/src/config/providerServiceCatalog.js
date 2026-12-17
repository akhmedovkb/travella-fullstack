import rules from '../../../backend/config/supplierRules.json';
import HOTEL_SERVICE_CATEGORIES from '../../../backend/config/hotelServiceCategories.json';
import SERVICE_ALIASES from '../../../backend/config/providerServiceAliases.json';
import AUTHOR_SUPPLIER_GROUPS from '../../../backend/config/authorTourSupplierCatalog.json';
export const GUIDE_SERVICE_GROUPS = [
  {
    id: "guide_tours",
    label: "Экскурсия",
    services: [
      { id: "city_tour_guide", label: "Обзорная экскурсия по городу" },
      { id: "thematic_tour_guide", label: "Тематическая экскурсия" },
      { id: "attraction_tour_guide", label: "Экскурсия по достопримечательности" },
      { id: "countryside_tour_guide", label: "Загородная экскурсия" },
      { id: "mountain_tour_guide", label: "Горный тур" },
      { id: "desert_tour_guide", label: "Пустынный тур" },
      { id: "safari_tour_guide", label: "Сафари-тур" },
    ],
  },
  {
    id: "guide_support",
    label: "Услуга гида",
    services: [
      { id: "group_escort", label: "Сопровождение группы" },
      { id: "meet", label: "Встреча гостей" },
      { id: "seeoff", label: "Проводы гостей" },
      { id: "translation", label: "Услуги переводчика" },
      { id: "event_coordinator", label: "Координатор мероприятия" },
    ],
  },
  {
    id: "guide_shopping",
    label: "Шопинг",
    services: [
      { id: "shopping_assistance", label: "Шопинг-сопровождение" },
    ],
  },
];

export const TRANSPORT_SERVICE_GROUPS = [
  {
    id: "hotel_transfers",
    label: "Трансферы аэропорт, вокзал и отель",
    services: [
      { id: "airport_to_hotel_transfer", label: "Аэропорт → отель" },
      { id: "hotel_to_airport_transfer", label: "Отель → аэропорт" },
      { id: "station_to_hotel_transfer", label: "Вокзал → отель" },
      { id: "hotel_to_station_transfer", label: "Отель → вокзал" },
      { id: "hotel_transfer", label: "Отельный трансфер (общее направление)" },
    ],
  },
  {
    id: "tour_transport",
    label: "Транспорт для экскурсии / программы",
    services: [
      { id: "city_tour_transport", label: "Транспорт для городской экскурсии" },
      { id: "countryside_tour_transport", label: "Транспорт для загородного тура" },
      { id: "mountain_tour_transport", label: "Транспорт для горного маршрута" },
      { id: "desert_tour_transport", label: "Транспорт для пустынного тура" },
      { id: "safari_tour_transport", label: "Транспорт для сафари" },
    ],
  },
  {
    id: "route_transfers",
    label: "Междугородние и маршрутные трансферы",
    services: [
      { id: "intercity_transfer", label: "Междугородний трансфер" },
      { id: "border_transfer", label: "Пограничный трансфер" },
      { id: "one_way_transfer", label: "Трансфер в одну сторону" },
    ],
  },
  {
    id: "vehicle_hire",
    label: "Автомобиль с водителем",
    services: [
      { id: "driver_hire", label: "Аренда автомобиля с водителем" },
      { id: "hourly_driver", label: "Почасовая аренда с водителем" },
      { id: "half_day_driver", label: "Автомобиль на полдня" },
      { id: "full_day_driver", label: "Автомобиль на полный день" },
      { id: "vip_transfer", label: "VIP-трансфер" },
      { id: "group_bus", label: "Групповой автобус" },
    ],
  },
  {
    id: "transport_extras",
    label: "Дополнительные транспортные услуги",
    services: [
      { id: "dinner_transfer", label: "Трансфер в ресторан и обратно" },
      { id: "meet_with_sign", label: "Встреча с табличкой" },
      { id: "extra_waiting", label: "Дополнительное ожидание" },
    ],
  },
];

export const HOTEL_SERVICE_GROUPS = [
  {
    id: "hotel_products",
    label: "Услуги отеля",
    services: [
      { id: "hotel_room", label: "Номер в отеле" },
      { id: "hotel_transfer", label: "Трансфер от/до отеля" },
      { id: "hall_rent", label: "Аренда зала" },
    ],
  },
];

export const GUIDE_CATEGORY_IDS = GUIDE_SERVICE_GROUPS.flatMap((group) => group.services.map((service) => service.id));
export const TRANSPORT_CATEGORY_IDS = TRANSPORT_SERVICE_GROUPS.flatMap((group) => group.services.map((service) => service.id));
export const hasVehicleOptions = category => TRANSPORT_CATEGORY_IDS.includes(category) || category==='author_80ec4b71cfe6' || category==='city_tour_guide_with_transport';
export const PROVIDER_SERVICE_LABELS = Object.fromEntries(
  [...GUIDE_SERVICE_GROUPS, ...TRANSPORT_SERVICE_GROUPS, ...HOTEL_SERVICE_GROUPS,...AUTHOR_SUPPLIER_GROUPS]
    .flatMap((group) => group.services)
    .map((service) => [service.id, service.label])
);

export const TOUR_BUILDER_TYPES = [
  { id: "city", family: "excursion", label: "Обзорная", guideCategories: ["city_tour_guide", "city_tour_guide_with_transport"], transportCategories: ["city_tour_transport"] },
  { id: "thematic", family: "excursion", label: "Тематическая", guideCategories: ["thematic_tour_guide"], transportCategories: ["city_tour_transport"] },
  { id: "attraction", family: "excursion", label: "По объекту", guideCategories: ["attraction_tour_guide"], transportCategories: ["city_tour_transport"] },
  { id: "countryside", family: "excursion", label: "Загородная", guideCategories: ["countryside_tour_guide"], transportCategories: ["countryside_tour_transport"] },
  { id: "mountain", family: "excursion", label: "Горная", guideCategories: ["mountain_tour_guide"], transportCategories: ["mountain_tour_transport"] },
  { id: "desert", family: "excursion", label: "Пустынная", guideCategories: ["desert_tour_guide"], transportCategories: ["desert_tour_transport"] },
  { id: "safari", family: "excursion", label: "Сафари", guideCategories: ["safari_tour_guide"], transportCategories: ["safari_tour_transport"] },
  { id: "support_escort", family: "guide_service", label: "Сопровождение группы", guideCategories: ["group_escort"], transportCategories: [], guideOnly: true },
  { id: "support_meet", family: "guide_service", label: "Встреча гостей", guideCategories: ["meet"], transportCategories: [], guideOnly: true },
  { id: "support_seeoff", family: "guide_service", label: "Проводы гостей", guideCategories: ["seeoff"], transportCategories: [], guideOnly: true },
  { id: "support_translation", family: "guide_service", label: "Переводчик", guideCategories: ["translation"], transportCategories: [], guideOnly: true },
  { id: "support_coordinator", family: "guide_service", label: "Координатор", guideCategories: ["event_coordinator"], transportCategories: [], guideOnly: true },
  { id: "shopping", family: "shopping", label: "Шопинг-сопровождение", guideCategories: ["shopping_assistance"], transportCategories: ["city_tour_transport"], hideAttractions: true },
];

export const TOUR_BUILDER_GROUPS = [
  { id: "excursion", label: "Экскурсия", description: "Маршрут с гидом, транспортом и объектами" },
  { id: "guide_service", label: "Услуга гида", description: "Сопровождение, встреча, проводы или перевод" },
  { id: "shopping", label: "Шопинг", description: "Сопровождение по магазинам и рынкам" },
];

export const GUIDE_SUPPORT_BUILDER_TYPES = [
  { id: "escort", label: "Сопровождение группы", guideCategories: ["group_escort"] },
  { id: "meet", label: "Встреча гостей", guideCategories: ["meet"] },
  { id: "seeoff", label: "Проводы гостей", guideCategories: ["seeoff"] },
  { id: "translation", label: "Переводчик", guideCategories: ["translation"] },
  { id: "coordinator", label: "Координатор", guideCategories: ["event_coordinator"] },
];

export const TRANSPORT_BUILDER_TYPES = [
  { id: "driver_hire", label: "Аренда автомобиля с водителем", categories: ["driver_hire","author_80ec4b71cfe6","hourly_driver","half_day_driver","full_day_driver","group_bus","vip_transfer"] },
  { id: "international", label: "Авиабилеты", categories: [] },
  { id: "hotel", label: "Отельный трансфер", categories: ["airport_to_hotel_transfer", "hotel_to_airport_transfer", "station_to_hotel_transfer", "hotel_to_station_transfer", "hotel_transfer"] },
  { id: "intercity", label: "Междугородний", categories: ["intercity_transfer", "border_transfer", "one_way_transfer"] },
];

export const findServiceGroup = (category, groups) =>
  groups.find((group) => group.services.some((service) => service.id === category)) || null;

// Presentation aliases only: persisted category IDs and supplier prices stay intact.
export const canonicalServiceCategory = category => SERVICE_ALIASES[category] || category;
const uniqueServices = services => [...new Map(services.map(service => {
  const id=canonicalServiceCategory(service.id);
  const original=[...GUIDE_SERVICE_GROUPS,...TRANSPORT_SERVICE_GROUPS,...HOTEL_SERVICE_GROUPS,...AUTHOR_SUPPLIER_GROUPS].flatMap(group=>group.services).find(item=>item.id===id);
  return [id,original||{...service,id}];
})).values()];
const unifiedGroup=(id,ru,en,uz,services)=>({id,label:ru,labels:{ru,en,uz},services:uniqueServices(services)});
const authorServices=AUTHOR_SUPPLIER_GROUPS.flatMap(group=>group.services);
const retired = new Set([...rules.transportOptions,...Object.values(rules.traits)]);
export const UNIFIED_PROVIDER_SERVICE_GROUPS=[
 unifiedGroup('catalog_hotels','Проживание','Accommodation','Turar joy',authorServices.filter(s=>s.kind==='hotel').concat([{id:'hotel_room',label:'Номер в отеле'}])),
 unifiedGroup('catalog_venues','Аренда помещений','Venue hire','Joy ijarasi',[{id:'hall_rent',label:'Аренда зала',kind:'extras'}]),
 unifiedGroup('catalog_transport','Транспорт и трансферы','Transport and transfers','Transport va transferlar',[...TRANSPORT_SERVICE_GROUPS.flatMap(g=>g.services),...authorServices.filter(s=>s.kind==='transport'&&!rules.rides.includes(s.id))]),
 unifiedGroup('catalog_guides','Гиды и сопровождение','Guides and assistance','Gidlar va hamrohlik',[...GUIDE_SERVICE_GROUPS.filter(g=>g.id!=='guide_tours').flatMap(g=>g.services),...authorServices.filter(s=>s.kind==='guide')]),
 unifiedGroup('catalog_meals','Питание','Meals','Ovqatlanish',authorServices.filter(s=>s.kind==='meals'&&s.label!=='Halal питание')),
 unifiedGroup('catalog_tickets','Билеты и посещения','Tickets and admission','Chiptalar va tashriflar',authorServices.filter(s=>s.kind==='entry_fees')),
 unifiedGroup('catalog_excursions','Экскурсии и мероприятия','Excursions and events','Ekskursiyalar va tadbirlar',[...GUIDE_SERVICE_GROUPS.find(g=>g.id==='guide_tours').services,...authorServices.filter(s=>s.kind==='excursions')]),
 unifiedGroup('catalog_media','Фото и видео','Photo and video','Foto va video',authorServices.filter(s=>s.kind==='photo')),
 unifiedGroup('catalog_activities','Активности','Activities','Faoliyatlar',authorServices.filter(s=>s.kind==='activities'||rules.rides.includes(s.id))),
 ...AUTHOR_SUPPLIER_GROUPS.filter(g=>['author_values_6','author_values_7','author_values_8'].includes(g.id)).map(g=>unifiedGroup(g.id,...(g.id==='author_values_6'?['Дополнительные услуги','Additional services','Qo‘shimcha xizmatlar']:g.id==='author_values_7'?['Для семей','For families','Oilalar uchun']:['Специальные условия','Special requirements','Maxsus talablar']),g.services.filter(s=>s.kind!=='guide')))
].map(g=>({...g,services:g.services.filter(s=>!retired.has(s.id)).map(s=>s.id==='hall_rent'?{...s,kind:'extras'}:s)}));

export function unifiedProviderServiceGroups(type){
 type=String(type||'').trim().toLowerCase();
 const groupOnly=(id,exclude=[])=>UNIFIED_PROVIDER_SERVICE_GROUPS.filter(g=>g.id===id).map(g=>({...g,services:g.services.filter(s=>!exclude.includes(s.id))}));
 if(type==='activity')return groupOnly('catalog_activities');
 if(type==='media')return groupOnly('catalog_media');
 if(String(type||'').trim().toLowerCase()==='hotel'){
  const allowed=new Set(HOTEL_SERVICE_CATEGORIES.map(canonicalServiceCategory));
  return UNIFIED_PROVIDER_SERVICE_GROUPS.map(group=>({...group,services:group.services.filter(service=>allowed.has(service.id))})).filter(group=>group.services.length);
 }
 if(type==='restaurant')return groupOnly('catalog_meals',rules.hotelMeals);
 if(type==='transport')return groupOnly('catalog_transport',rules.agentTravel);
 if(String(type||'').trim().toLowerCase()==='guide')return [{id:'catalog_guides',label:'Услуги гида',labels:{ru:'Услуги гида',en:'Guide services',uz:'Gid xizmatlari'},services:[{id:'city_tour_guide',label:'Гид'},{id:'city_tour_guide_with_transport',label:'Гид с транспортом'}]}];
 return ['agent','tour_agent'].includes(type)?UNIFIED_PROVIDER_SERVICE_GROUPS:[];
}
