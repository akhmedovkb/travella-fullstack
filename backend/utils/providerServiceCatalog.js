const HOTEL_SERVICE_CATEGORIES = require('../config/hotelServiceCategories.json');
const AUTHOR_SUPPLIER_GROUPS=require('../config/authorTourSupplierCatalog.json');
const AUTHOR_SUPPLIER_SERVICES=AUTHOR_SUPPLIER_GROUPS.flatMap(g=>g.services);
const AUTHOR_SUPPLIER_CATEGORIES=AUTHOR_SUPPLIER_SERVICES.map(s=>s.id);
const GUIDE_SERVICE_CATEGORIES = [
  "city_tour_guide",
  "city_tour_guide_with_transport",
  "thematic_tour_guide",
  "attraction_tour_guide",
  "countryside_tour_guide",
  "mountain_tour_guide",
  "desert_tour_guide",
  "safari_tour_guide",
  "group_escort",
  "meet",
  "seeoff",
  "translation",
  "event_coordinator",
  "shopping_assistance",
];

const TRANSPORT_SERVICE_CATEGORIES = [
  "driver_hire",
  "airport_to_hotel_transfer",
  "hotel_to_airport_transfer",
  "station_to_hotel_transfer",
  "hotel_to_station_transfer",
  "hotel_transfer",
  "city_tour_transport",
  "countryside_tour_transport",
  "mountain_tour_transport",
  "desert_tour_transport",
  "safari_tour_transport",
  "intercity_transfer",
  "border_transfer",
  "one_way_transfer",
  "hourly_driver",
  "half_day_driver",
  "full_day_driver",
  "vip_transfer",
  "group_bus",
  "dinner_transfer",
  "meet_with_sign",
  "extra_waiting",
];

const PROVIDER_SERVICE_CATEGORIES = [
  "hall_rent",
  ...GUIDE_SERVICE_CATEGORIES,
  ...TRANSPORT_SERVICE_CATEGORIES,
  ...AUTHOR_SUPPLIER_CATEGORIES,
];

const GUIDE_SERVICE_CATEGORY_SET = new Set(GUIDE_SERVICE_CATEGORIES);
const TRANSPORT_SERVICE_CATEGORY_SET = new Set(TRANSPORT_SERVICE_CATEGORIES);
const PROVIDER_SERVICE_CATEGORY_SET = new Set(PROVIDER_SERVICE_CATEGORIES);

const rules = require('../config/supplierRules.json');
const aliases = require('../config/providerServiceAliases.json');
const retired = new Set([...Object.values(rules.traits), ...rules.transportOptions]);
const selectable = id => !retired.has(aliases[id] || id);
const forKind = kind => AUTHOR_SUPPLIER_SERVICES.filter(s => s.kind === kind).map(s => s.id);
const byType = new Map([
  ['agent', PROVIDER_SERVICE_CATEGORIES.filter(selectable)],
  ['guide', ['city_tour_guide', 'city_tour_guide_with_transport']],
  ['transport', [...TRANSPORT_SERVICE_CATEGORIES, ...forKind('transport')].filter(id =>
    selectable(id) && !rules.agentTravel.includes(id) && !rules.rides.includes(id))],
  ['restaurant', forKind('meals').filter(id => selectable(id) && !rules.hotelMeals.includes(id))],
  ['hotel', HOTEL_SERVICE_CATEGORIES],
  ['media', forKind('photo')],
  ['activity', [...forKind('activities'), ...rules.rides]],
]);
function getAllowedProviderServiceCategories(providerType) {
  const type = String(providerType || '').trim().toLowerCase();
  return byType.get(type === 'tour_agent' ? 'agent' : type) || [];
}

function isProviderServiceCategoryAllowed(providerType, category) {
  const aliases=require('../config/providerServiceAliases.json');
  const allowed=getAllowedProviderServiceCategories(providerType);
  const requested=String(category||'');
  return !!requested&&(allowed.includes(requested)||allowed.some(id=>aliases[id]===requested));
}

// Historical hotel tariffs remain editable only under their original category.
function canEditProviderServiceCategory(providerType, category, currentCategory) {
  return isProviderServiceCategoryAllowed(providerType, category)
    || (providerType === 'hotel' && Boolean(currentCategory) && category === currentCategory);
}
module.exports = {
  HOTEL_SERVICE_CATEGORIES, canEditProviderServiceCategory,
  AUTHOR_SUPPLIER_GROUPS,AUTHOR_SUPPLIER_SERVICES,AUTHOR_SUPPLIER_CATEGORIES,
  GUIDE_SERVICE_CATEGORIES,
  TRANSPORT_SERVICE_CATEGORIES,
  PROVIDER_SERVICE_CATEGORIES,
  GUIDE_SERVICE_CATEGORY_SET,
  TRANSPORT_SERVICE_CATEGORY_SET,
  PROVIDER_SERVICE_CATEGORY_SET,
  getAllowedProviderServiceCategories,
  isProviderServiceCategoryAllowed,
};
