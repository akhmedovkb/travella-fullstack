import products from '../../../backend/config/marketplaceCategories.json';
import { HOTEL_SERVICE_GROUPS, unifiedProviderServiceGroups } from './providerServiceCatalog';

export function marketplaceGroups(type) {
  if (type === 'agent' || type === 'tour_agent') {
    return [{ id: 'agent_products', label: 'Marketplace', services: products.agent.map(id => ({ id })) }];
  }
  if (type === 'hotel') return HOTEL_SERVICE_GROUPS;
  if (['guide', 'transport', 'restaurant', 'activity', 'media'].includes(type)) return unifiedProviderServiceGroups(type);
  return [];
}
