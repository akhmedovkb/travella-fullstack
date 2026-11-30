const fail = (message) => { const e = new Error(message); e.status = 400; throw e; };
const line = (v, n = 500) => String(v ?? '').trim().slice(0, n);
const isoDate = v => v instanceof Date ? v.toISOString().slice(0,10) : String(v || '').slice(0,10);
function money(v) {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n) || n < 0 || n > 1e10) fail('Invalid non-negative amount');
  return Math.round(n * 100) / 100;
}
function normalizeProject(b = {}) {
  const title = line(b.title, 180);
  const pax = Number(b.pax ?? 2);
  const currency = line(b.currency || 'USD').toUpperCase();
  if (!title || !Number.isInteger(pax) || pax < 1 || pax > 500) fail('Title and valid group size are required');
  if (!['USD','UZS','INR','EUR'].includes(currency)) fail('Unsupported currency');
  if (!Array.isArray(b.days) || b.days.length > 60) fail('Invalid itinerary');
  const days = b.days.map(d => ({ city: line(d.city,120), daytime: line(d.daytime,5000), evening: line(d.evening,5000) }));
  const images = (Array.isArray(b.images) ? b.images : []).map(x => line(x,2000)).filter(Boolean).slice(0,10);
  if (images.some(x => !/^https:\/\//i.test(x))) fail('Images must use HTTPS URLs');
  return {title,pax,currency,country:line(b.country,100),days,images,included:line(b.included,5000),excluded:line(b.excluded,5000),
    own_cost:money(b.own_cost),reserve_cost:money(b.reserve_cost),markup_type:b.markup_type === 'fixed' ? 'fixed' : 'percent',markup_value:money(b.markup_value)};
}
function normalizeQuote(b = {}, today = new Date().toISOString().slice(0,10)) {
  if (!['quoted','declined'].includes(b.status)) fail('Quote or decline the request');
  if (b.status === 'declined') return {status:'declined',net_price:null,price_basis:'group',terms:line(b.terms,5000),valid_until:null,confirmed:false};
  const date = line(b.valid_until,10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date || date < today) fail('A valid quote expiry date is required');
  if (b.net_price == null || b.net_price === '') fail('NET price is required');
  if (!['group','person'].includes(b.price_basis)) fail('Select a price basis');
  return {status:'quoted',net_price:money(b.net_price),price_basis:b.price_basis,terms:line(b.terms,5000),valid_until:date,confirmed:b.confirmed === true};
}
function calculateProject(p, rows = [], today = new Date().toISOString().slice(0,10)) {
  const chosen = rows.filter(x => x.selected);
  const keys = [...new Set(rows.map(x=>x.component_key))];
  const missing = keys.filter(k=>!chosen.some(x=>x.component_key===k));
  const invalid = chosen.filter(x=>x.status!=='quoted' || !x.confirmed || !x.valid_until || isoDate(x.valid_until)<today || x.net_price==null);
  const supplier_net = money(chosen.reduce((sum,x)=>sum+Number(x.net_price||0)*(x.price_basis==='person'?Number(p.pax):1),0));
  const net = money(supplier_net+Number(p.own_cost)+Number(p.reserve_cost));
  const markup = money(p.markup_type==='fixed'?p.markup_value:net*Number(p.markup_value)/100);
  const gross = money(net+markup);
  return {supplier_net,net,markup,gross,per_person:money(gross/Number(p.pax)),missing,invalid:invalid.map(x=>x.title),
    ready: keys.length>0 && !missing.length && !invalid.length && gross>0 && p.days.length>0 && p.days.every(d=>d.city&&(d.daytime||d.evening))};
}
function supplierView(row) {
  // Explicit whitelist: no project cost, markup, other suppliers or customer data.
  return Object.fromEntries(['id','project_id','supplier_provider_id','component_key','title','brief','brief_revision','program','day_number','period','status','selected','net_price','price_basis','terms','valid_until','confirmed','project_title','currency','pax','city','organizer_name'].map(k=>[k,row[k]]));
}
module.exports={money,normalizeProject,normalizeQuote,calculateProject,supplierView,line,fail,isoDate};
