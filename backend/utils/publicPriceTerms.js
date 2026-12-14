// Only declared price units are migrated. Guest count and room type are not
// evidence that a price applies to the entire party.
function publicPriceTerms(details = {}) {
  const value = String(details.priceBasis ?? details.priceFor ?? details.pricePer ?? '').trim().toLowerCase();
  const basis = {
    person: 'person', per_person: 'person', 'per person': 'person', 'за человека': 'person', 'за 1 человека': 'person',
    total: 'total', tour: 'total', package: 'total', 'за пакет': 'total', 'за всё предложение': 'total',
    room: 'room', per_room: 'room', 'per room': 'room', 'за номер': 'room',
  }[value] || null;
  const period = ['full', 'night'].includes(details.pricePeriod) ? details.pricePeriod : null;
  return {basis, period};
}
module.exports = {publicPriceTerms};
