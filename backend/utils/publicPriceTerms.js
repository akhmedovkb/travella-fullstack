const publicPriceBasis = require('./publicPriceBasis.json');

// Only declared price units are migrated. Guest count and room type are not
// evidence that a price applies to the entire party.
function publicPriceTerms(details = {}) {
  const value = String(details.priceBasis ?? details.priceFor ?? details.pricePer ?? '').trim().toLowerCase();
  const basis = Object.hasOwn(publicPriceBasis, value) ? publicPriceBasis[value] : null;
  const period = ['full', 'night'].includes(details.pricePeriod) ? details.pricePeriod : null;
  return {basis, period};
}
module.exports = {publicPriceTerms};
