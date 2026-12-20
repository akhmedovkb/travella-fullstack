const mealTraits = ['halal', 'vegetarian', 'vegan'];
const stayTraits = [...mealTraits, 'pets'];
const noTraits = [];
const withMeals = new Set(['restaurant', 'guide', 'city_tour_guide']);
const withStay = new Set(['refused_tour', 'refused_hotel', 'author_tour', 'hotel', 'hotel_room']);
const companions = new Set(['refused_tour', 'refused_hotel']);

export function marketplaceOptionScope(category, hasTransport) {
  const transport = category === 'transport' || hasTransport(category);
  return {
    transport,
    traits: transport ? ['pets'] : withStay.has(category) ? stayTraits : withMeals.has(category) ? mealTraits : noTraits,
    companion: companions.has(category),
  };
}
