export function profileProgress(profile = {}) {
  const text = value => String(value || '').trim();
  const list = value => Array.isArray(value) ? value.filter(value => text(value)) : [];
  const checks = { name: !!text(profile.name), email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text(profile.email)), phone: text(profile.phone).replace(/\D/g, '').length >= 7, address: !!text(profile.address), location: list(profile.location).length > 0, languages: list(profile.languages).some(code => /^[a-z]{2}$/i.test(code)) };
  const missing = Object.keys(checks).filter(key => !checks[key]);
  return { checks, missing, completed: 6 - missing.length, total: 6, ready: missing.length === 0 };
}

export function tariffStatus(row, today = new Date().toISOString().slice(0, 10)) {
  let details = row.details || {};
  if (typeof details === 'string') { try { details = JSON.parse(details); } catch { details = {}; } }
  if (row.is_active === false) return 'paused';
  if (details.quote_valid_until && details.quote_valid_until.slice(0, 10) < today) return 'expired';
  if (!details.city_slug && !details.city && !details.origin_city) return 'incomplete';
  if (details.price_on_request) return 'on_request';
  if (String(row.category||'').startsWith('author_') && !details.price_unit) return 'incomplete';
  const priced = details.pricing_mode === 'packages' ? Number(details.half_day_price) > 0 && Number(details.full_day_price) > 0 : Number(row.price) > 0;
  return priced ? 'active' : 'unpriced';
}

export function calculationRows(project = {}) {
  const items = project.component_items || [];
  const covered = new Set(items.flatMap(item => (item.coverage_keys || []).filter(key => key !== item.key)));
  const chosen = (project.requests || []).filter(row => row.selected && row.cost_included !== false && !row.request_context?.obsolete && !covered.has(row.component_key));
  const missing = (project.calculation?.missing_details || []).filter(row => !covered.has(row.key));
  const itemFor = row => items.find(item => item.key === (row.component_key || row.key));
  const dayFor = row => {
    const item = itemFor(row);
    const days = row.request_context?.day_numbers || item?.day_numbers || item?.context?.day_numbers || [];
    if (item?.coverage_keys?.length || days.length > 1) return 'package';
    const day = Number(row.day_number || row.request_context?.day_number || item?.day_number || item?.context?.day_number || days[0]);
    return day > 0 ? String(day) : 'package';
  };
  return { chosen, missing, covered, dayFor, itemFor };
}

export function cityIdentity(value) {
 const raw=String(value||'').trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[ʻʼ‘’']/g,'').replace(/\s+/g,'-');
 const aliases={'new-delhi':'delhi','дели':'delhi','нью-дели':'delhi',deli:'delhi',toshkent:'tashkent','ташкент':'tashkent',samarqand:'samarkand','самарканд':'samarkand',buxoro:'bukhara','бухара':'bukhara','агра':'agra'};
 return aliases[raw]||raw;
}
