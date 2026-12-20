// backend/utils/cities.js

// Универсально приводим к массиву строк
function toArray(input) {
  if (input == null) return [];
  if (Array.isArray(input)) return input;
  if (typeof input === "string") return [input];
  if (typeof input === "object") {
    try {
      // на случай { city: "Самарканд" } / {0:"Самарканд",1:"…"}
      return Object.values(input);
    } catch {
      return [];
    }
  }
  return [];
}

const { slugifyCity } = require('./citySlug.mjs');

/**
 * Главная функция: принять string|string[]|object|null → вернуть массив slug'ов (уникальных)
 * Сигнатура оставлена совместимой: (pool, inputs), pool не обязателен.
 */
async function resolveCitySlugs(_pool, inputs) {
  const arr = toArray(inputs)
    .map(v => (v == null ? "" : String(v)))
    .map(v => v.trim())
    .filter(Boolean);

  const slugs = arr
    .map(slugifyCity)
    .filter(Boolean);

  // уникализируем
  return Array.from(new Set(slugs));
}

function addServiceCity(location, citySlugs, city) {
  const displayCity = String(city || "").trim().replace(/(^|[\s-])\p{L}/gu, (letter) => letter.toUpperCase());
  const slug = slugifyCity(displayCity);
  const locations = toArray(location).map((value) => String(value || "").trim()).filter(Boolean);
  const slugs = toArray(citySlugs).map((value) => String(value || "").trim()).filter(Boolean);
  if (!slug) return { location: locations, city_slugs: Array.from(new Set(slugs)), added: false };

  const hasCity = locations.some((value) => slugifyCity(value) === slug);
  return {
    location: hasCity ? locations : [...locations, displayCity],
    city_slugs: Array.from(new Set([...slugs, slug])),
    added: !hasCity || !slugs.includes(slug),
  };
}

module.exports = {
  resolveCitySlugs,
  slugifyCity,
  addServiceCity,
};
