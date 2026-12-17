const products = require('../config/marketplaceCategories.json');
const { AUTHOR_SUPPLIER_SERVICES, getAllowedProviderServiceCategories } = require('./providerServiceCatalog');
const aliases = require('../config/providerServiceAliases.json');
const { denyOrganizer } = require('./authorTourAccess');

const catalog = new Map(Object.entries(products).map(([role, ids]) => [role, new Set(ids)]));
catalog.set('tour_agent', catalog.get('agent'));
catalog.set('transport', new Set(getAllowedProviderServiceCategories('transport').map(id => aliases[id] || id)));
catalog.set('restaurant', new Set(AUTHOR_SUPPLIER_SERVICES
  .filter(item => item.kind === 'meals' && item.label !== 'Halal питание')
  .map(item => aliases[item.id] || item.id)));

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
