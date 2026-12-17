const test = require("node:test");
const assert = require("node:assert/strict");
const {
  GUIDE_SERVICE_CATEGORIES,
  TRANSPORT_SERVICE_CATEGORIES,
  PROVIDER_SERVICE_CATEGORIES,
  getAllowedProviderServiceCategories,
  isProviderServiceCategoryAllowed,
} = require("../utils/providerServiceCatalog");

const rules = require('../config/supplierRules.json');
const aliases = require('../config/providerServiceAliases.json');
const selectable = id => ![...rules.transportOptions,...Object.values(rules.traits)].includes(aliases[id]||id);
test("provider service catalog contains unique categories", () => {
  assert.equal(PROVIDER_SERVICE_CATEGORIES.length, 37 + require("../utils/providerServiceCatalog").AUTHOR_SUPPLIER_SERVICES.length);
  assert.equal(new Set(PROVIDER_SERVICE_CATEGORIES).size, PROVIDER_SERVICE_CATEGORIES.length);
});

test("transport providers can offer only transport and transfer services", () => {
  assert.ok(TRANSPORT_SERVICE_CATEGORIES.filter(selectable).every(c=>getAllowedProviderServiceCategories("transport").includes(c)));
  assert.equal(isProviderServiceCategoryAllowed("transport", "city_tour_guide"), false);
  assert.equal(isProviderServiceCategoryAllowed("transport", "city_tour_guide_with_transport"), false);
  for (const service of require("../utils/providerServiceCatalog").AUTHOR_SUPPLIER_SERVICES) {
    assert.equal(isProviderServiceCategoryAllowed("transport",service.id),service.kind==='transport' && selectable(service.id) && ![...rules.agentTravel,...rules.rides].includes(service.id),service.label);
  }
  for (const category of ['hotel_room','hall_rent','group_escort','translation','event_coordinator']) {
    assert.equal(isProviderServiceCategoryAllowed('transport',category),false,category);
  }
});

test("guides can offer only a guide or a guide with transport; agents retain the full catalogue", () => {
  assert.deepEqual(getAllowedProviderServiceCategories("guide"), ["city_tour_guide", "city_tour_guide_with_transport"]);
  assert.equal(getAllowedProviderServiceCategories("agent").length, PROVIDER_SERVICE_CATEGORIES.filter(selectable).length);
  assert.equal(isProviderServiceCategoryAllowed("guide", "city_tour_guide_with_transport"), true);
  assert.equal(isProviderServiceCategoryAllowed("guide", GUIDE_SERVICE_CATEGORIES[0]), true);
  assert.equal(isProviderServiceCategoryAllowed("guide", TRANSPORT_SERVICE_CATEGORIES[0]), false);
  for (const service of require("../utils/providerServiceCatalog").AUTHOR_SUPPLIER_SERVICES) {
    assert.equal(isProviderServiceCategoryAllowed("guide",service.id), false, service.id);
  }
});

test("unknown provider types and categories are rejected", () => {
  assert.equal(isProviderServiceCategoryAllowed("hotel", "hotel_room"), true);
  assert.deepEqual(getAllowedProviderServiceCategories("unknown"), []);
  assert.equal(isProviderServiceCategoryAllowed("guide", "unknown_service"), false);
});

test("other supported suppliers retain their author-tour services",()=>{for(const type of ["agent","tour_agent"])for(const service of require("../utils/providerServiceCatalog").AUTHOR_SUPPLIER_SERVICES)assert.equal(isProviderServiceCategoryAllowed(type,service.id),selectable(service.id),`${type}: ${service.id}`);});

test("restaurants may offer meals only", () => {
 const services = require("../utils/providerServiceCatalog").AUTHOR_SUPPLIER_SERVICES;
 assert.ok(getAllowedProviderServiceCategories("restaurant").length > 0);
 for (const service of services) assert.equal(isProviderServiceCategoryAllowed("restaurant", service.id), service.kind === "meals" && selectable(service.id) && !rules.hotelMeals.includes(service.id), service.label);
 for (const category of ["hotel_room", "hall_rent", "city_tour_guide", "group_bus"]) assert.equal(isProviderServiceCategoryAllowed("restaurant", category), false);
});

test('hotels offer only accommodation and hotel guest services',()=>{
 const {HOTEL_SERVICE_CATEGORIES,canEditProviderServiceCategory}=require('../utils/providerServiceCatalog');
 assert.deepEqual(getAllowedProviderServiceCategories('hotel'),HOTEL_SERVICE_CATEGORIES);
 for(const id of ['hotel_room','hotel_transfer','hall_rent','author_040210776e17'])assert.equal(isProviderServiceCategoryAllowed('hotel',id),true,id);
 for(const id of ['city_tour_guide','group_bus','intercity_transfer','author_custom','author_aae1b977b5bc'])assert.equal(isProviderServiceCategoryAllowed('hotel',id),false,id);
 assert.equal(canEditProviderServiceCategory('hotel','group_bus','group_bus'),true);
 assert.equal(canEditProviderServiceCategory('hotel','group_bus','hotel_room'),false);
 assert.equal(canEditProviderServiceCategory('guide','group_bus','group_bus'),false);
});
