import test from "node:test";
import assert from "node:assert/strict";
import { cityKey, fitsCity, fitsRoute } from "../src/utils/tourServiceCity.mjs";

test("hotel transfer selection keeps only the requested city's rate across scripts", () => {
  const incoming = { details: { city_slug: "Naftalan", seats: 4 } };
  const outgoing = { details: { city_slug: "Baku", seats: 4 } };
  for (const city of ["Нафталан", " NAFTALAN ", "naftalan"]) {
    assert.ok(fitsCity(incoming, city));
    assert.ok(fitsCity({ raw: incoming }, city));
    assert.equal(fitsCity(outgoing, city), false);
  }
  assert.ok(fitsCity({details:{city_slug:"Бухара"}}, "Buxoro"));
  assert.ok(fitsCity({}, "Naftalan"));
  assert.notEqual(cityKey("東京"), cityKey("北京"));
});

test("intercity transfers match both endpoints in the correct order", () => {
  const service = { details: { origin_city: "Baku", destination_city: "Naftalan" } };
  assert.ok(fitsRoute(service, "Баку", "Нафталан"));
  assert.equal(fitsRoute(service, "Нафталан", "Баку"), false);
  assert.equal(fitsRoute(service, "Баку", "Baku"), false);
  assert.equal(fitsRoute(service, "Баку", ""), false);
});
