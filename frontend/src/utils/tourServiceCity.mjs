import { slugifyCity } from "../../../backend/utils/citySlug.mjs";

// Preserve names in scripts the slugger cannot transliterate instead of matching two empty slugs.
export function cityKey(value) {
  const name = String(value ?? "").trim().toLowerCase();
  return slugifyCity(name) || name;
}

function detailsOf(service) {
  return service?.raw?.details ?? service?.details ?? {};
}

export function fitsCity(service, city) {
  const serviceCity = cityKey(detailsOf(service).city_slug);
  const requestedCity = cityKey(city);
  return !serviceCity || !requestedCity || serviceCity === requestedCity;
}

export function fitsRoute(service, fromCity, toCity) {
  const from = cityKey(fromCity);
  const to = cityKey(toCity);
  if (!from || !to || from === to) return false;
  const { origin_city, destination_city } = detailsOf(service);
  if (!cityKey(origin_city) && !cityKey(destination_city)) return fitsCity(service, fromCity);
  return cityKey(origin_city) === from && cityKey(destination_city) === to;
}
