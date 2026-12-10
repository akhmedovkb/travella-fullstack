const test = require("node:test");
const assert = require("node:assert/strict");
const {
  GUIDE_SERVICE_CATEGORIES,
  TRANSPORT_SERVICE_CATEGORIES,
  PROVIDER_SERVICE_CATEGORIES,
  getAllowedProviderServiceCategories,
  isProviderServiceCategoryAllowed,
} = require("../utils/providerServiceCatalog");

test("provider service catalog contains unique categories", () => {
  assert.equal(PROVIDER_SERVICE_CATEGORIES.length, 35 + require("../utils/providerServiceCatalog").AUTHOR_SUPPLIER_SERVICES.length);
  assert.equal(new Set(PROVIDER_SERVICE_CATEGORIES).size, PROVIDER_SERVICE_CATEGORIES.length);
});

test("transport providers can offer only transport and transfer services", () => {
  assert.ok(TRANSPORT_SERVICE_CATEGORIES.every(c=>getAllowedProviderServiceCategories("transport").includes(c)));
  assert.equal(isProviderServiceCategoryAllowed("transport", "city_tour_guide"), false);
  assert.equal(isProviderServiceCategoryAllowed("transport", "city_tour_guide_with_transport"), false);
  for (const service of require("../utils/providerServiceCatalog").AUTHOR_SUPPLIER_SERVICES) {
    assert.equal(isProviderServiceCategoryAllowed("transport",service.id),service.kind==='transport',service.label);
  }
  for (const category of ['hotel_room','hall_rent','group_escort','translation','event_coordinator']) {
    assert.equal(isProviderServiceCategoryAllowed('transport',category),false,category);
  }
});

test("guides can offer only a guide or a guide with transport; agents retain the full catalogue", () => {
  assert.deepEqual(getAllowedProviderServiceCategories("guide"), ["city_tour_guide", "city_tour_guide_with_transport"]);
  assert.equal(getAllowedProviderServiceCategories("agent").length, 35 + require("../utils/providerServiceCatalog").AUTHOR_SUPPLIER_SERVICES.length);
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

test("other supported suppliers retain their author-tour services",()=>{for(const type of ["agent","tour_agent","hotel"])for(const service of require("../utils/providerServiceCatalog").AUTHOR_SUPPLIER_SERVICES)assert.equal(isProviderServiceCategoryAllowed(type,service.id),true,`${type}: ${service.id}`);});

test("restaurants may offer meals only", () => {
 const services = require("../utils/providerServiceCatalog").AUTHOR_SUPPLIER_SERVICES;
 assert.ok(getAllowedProviderServiceCategories("restaurant").length > 0);
 for (const service of services) assert.equal(isProviderServiceCategoryAllowed("restaurant", service.id), service.kind === "meals", service.label);
 for (const category of ["hotel_room", "hall_rent", "city_tour_guide", "group_bus"]) assert.equal(isProviderServiceCategoryAllowed("restaurant", category), false);
});
