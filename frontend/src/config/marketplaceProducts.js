import products from '../../../backend/config/marketplaceCategories.json';
import { HOTEL_SERVICE_GROUPS, TRANSPORT_SERVICE_GROUPS, unifiedProviderServiceGroups } from './providerServiceCatalog';

const hotelIds = new Set(products.hotel.filter(id => id !== 'hotel_transfer'));
const guideIds = new Set(products.guide);
const transportIds = new Set(TRANSPORT_SERVICE_GROUPS.flatMap(group => group.services.map(service => service.id)));

export function marketplaceGroups(type) {
  if (type === 'agent' || type === 'tour_agent') {
    const services = products.agent.map(id => ({ id }));
    return [
      { id: 'agent_products', label: 'Marketplace', services: services.filter(({ id }) => !transportIds.has(id) && !guideIds.has(id) && !hotelIds.has(id)) },
      { id: 'marketplace_transport', label: 'Транспорт и трансферы', labels: { ru: 'Транспорт и трансферы', en: 'Transport and transfers', uz: 'Transport va transferlar' }, services: services.filter(({ id }) => transportIds.has(id)) },
      { id: 'marketplace_guides', label: 'Гиды', labels: { ru: 'Гиды', en: 'Guides', uz: 'Gidlar' }, services: services.filter(({ id }) => guideIds.has(id)) },
      { ...HOTEL_SERVICE_GROUPS[0], services: services.filter(({ id }) => hotelIds.has(id)) },
    ];
  }
  if (type === 'hotel') return HOTEL_SERVICE_GROUPS;
  if (['guide', 'transport', 'restaurant', 'activity', 'media'].includes(type)) return unifiedProviderServiceGroups(type);
  return [];
}
