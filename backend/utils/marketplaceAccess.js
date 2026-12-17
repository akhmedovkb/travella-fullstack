const products = require('../config/marketplaceCategories.json');
const { getAllowedProviderServiceCategories } = require('./providerServiceCatalog');
const aliases = require('../config/providerServiceAliases.json');
const { denyOrganizer } = require('./authorTourAccess');

const catalog = new Map(Object.entries(products).map(([role, ids]) => [role, new Set(ids)]));
catalog.set('tour_agent', catalog.get('agent'));
for (const type of ['transport','restaurant','activity','media']) {
  catalog.set(type, new Set(getAllowedProviderServiceCategories(type).map(id => aliases[id] || id)));
}

function marketplaceAllowed(type, category) {
  return catalog.get(String(type || '').trim().toLowerCase())?.has(category) === true;
}

function categoryDenied(res, category) {
  if (category === 'author_tour') return denyOrganizer(res);
  return res.status(403).json({ code: 'MARKETPLACE_CATEGORY_FORBIDDEN',
    message: 'Эта категория недоступна для вашего типа поставщика.' });
}

const accommodationTypes = new Set(['hotel', 'agent', 'tour_agent', 'agency', 'supplier', 'tour_operator', 'dmc']);
function managesAccommodation(type) {
  return accommodationTypes.has(String(type || '').trim().toLowerCase());
}

function requireAccommodation(db) {
  return async (req, res, next) => {
    try {
      const user = req.user || {};
      const roles = [user.role, user.type, ...(Array.isArray(user.roles) ? user.roles : [])];
      if (user.is_admin === true || roles.some(r => ['admin','moderator'].includes(r))) return next();
      const { rows } = await db.query('SELECT type FROM providers WHERE id=$1', [user.id]);
      if (!managesAccommodation(rows[0]?.type)) return res.status(403).json({ code:'ACCOMMODATION_FORBIDDEN' });
      return next();
    } catch (error) { return next(error); }
  };
}

module.exports = { marketplaceAllowed, categoryDenied, managesAccommodation, requireAccommodation };
