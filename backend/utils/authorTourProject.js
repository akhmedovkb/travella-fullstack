const fail = (message) => { const e = new Error(message); e.status = 400; throw e; };
const line = (v, n = 500) => String(v ?? '').trim().slice(0, n);
const isoDate = v => v instanceof Date ? v.toISOString().slice(0,10) : String(v || '').slice(0,10);
function money(v) {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n) || n < 0 || n > 1e10) fail('Invalid non-negative amount');
  return Math.round(n * 100) / 100;
}
function projectImages(value) {
  const images=Array.isArray(value)?value:[];
  if(images.length>10)fail('Можно добавить не более 10 фотографий');
  let uploadedBytes=0;
  return images.map(value=>{
    if(typeof value!=='string')fail('Некорректный формат фотографии');
    const src=value.trim();if(!src)return null;
    if(/^https:\/\//i.test(src)){
      try{const url=new URL(src);if(src.length>2000||!url.hostname||url.username||url.password)throw Error();return src;}catch{fail('Укажите корректную HTTPS-ссылку на фотографию');}
    }
    // The Marketplace file picker stores images as data URLs, not remote URLs.
    // Keep the complete raster payload; truncating it corrupts the saved picture.
    const match=/^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(src);
    if(!match)fail('Загрузите фото PNG, JPEG, WebP, GIF или AVIF либо укажите HTTPS-ссылку');
    const encoded=match[2];if(encoded.length>8*1024*1024)fail('Фотографии слишком большие: общий размер файлов — до 6 МБ');
    const bytes=Buffer.from(encoded,'base64');
    if(bytes.toString('base64').replace(/=+$/,'')!==encoded.replace(/=+$/,''))fail('Файл фотографии повреждён');
    const type=match[1].toLowerCase();
    const valid=type==='png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):
      ['jpeg','jpg'].includes(type)?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:
      type==='gif'?['GIF87a','GIF89a'].includes(bytes.subarray(0,6).toString('ascii')):
      type==='webp'?bytes.subarray(0,4).toString('ascii')==='RIFF'&&bytes.subarray(8,12).toString('ascii')==='WEBP':
      bytes.subarray(4,8).toString('ascii')==='ftyp'&&/avif|avis/.test(bytes.subarray(8,40).toString('ascii'));
    if(!valid)fail('Содержимое файла не соответствует формату фотографии');
    uploadedBytes+=bytes.length;if(uploadedBytes>6*1024*1024)fail('Фотографии слишком большие: общий размер файлов — до 6 МБ');
    return src;
  }).filter(Boolean);
}
function normalizeComponentItems(value){
 if(value==null)return [];if(!Array.isArray(value)||value.length>500)fail('Maximum 500 named tour positions');
 if(value.some(x=>x.coverage_keys!==undefined&&(!Array.isArray(x.coverage_keys)||x.coverage_keys.length>120||x.coverage_keys.some(k=>typeof k!=='string'||!k.startsWith('tour:')||k.length>100))))fail('Invalid package coverage');
 const rows=value.map(x=>({key:line(x.key,100),parent_key:line(x.parent_key,100),label:line(x.label,180),period:x.period,...(x.coverage_keys?{coverage_keys:[...new Set(x.coverage_keys)]}:{}),...(x.draft_quote?{draft_quote:{supplier_name:line(x.draft_quote.supplier_name,180),terms:line(x.draft_quote.terms,5000),valid_until:line(x.draft_quote.valid_until,10),price_basis:x.draft_quote.price_basis==='person'?'person':'group'}}:{})}));
 if(rows.some(x=>!x.key.startsWith('tour:')||!x.parent_key.startsWith('tour:')||!x.label||!['day','evening'].includes(x.period))||new Set(rows.map(x=>x.key)).size!==rows.length)fail('Invalid named tour positions');return rows;
}
function normalizeProject(b = {}) {
  const title = line(b.title, 180);
  const pax = Number(b.pax ?? 2);
  const currency = line(b.currency || 'USD').toUpperCase();
  if (!title || !Number.isInteger(pax) || pax < 1 || pax > 500) fail('Title and valid group size are required');
  if (!['USD','UZS','INR','EUR'].includes(currency)) fail('Unsupported currency');
  if (!Array.isArray(b.days) || b.days.length > 60) fail('Invalid itinerary');
  const days = b.days.map(d => ({ city: line(d.city,120), daytime: line(d.daytime,5000), evening: line(d.evening,5000) }));
  const images = projectImages(b.images);
  const commission_pct=b.commission_pct==null?null:Number(b.commission_pct);
  if(commission_pct!==null&&(b.markup_type==='fixed'||!['number','string'].includes(typeof b.commission_pct)||
     !String(b.commission_pct).trim()||!Number.isFinite(commission_pct)||commission_pct<0||commission_pct>=100||
     Number(commission_pct.toFixed(2))!==commission_pct||money(b.markup_value)>1000))
    fail('Invalid commission or percentage markup');
  return {commission_pct,component_items:normalizeComponentItems(b.component_items),title,pax,currency,country:line(b.country,100),days,images,included:line(b.included,5000),excluded:line(b.excluded,5000),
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
  const costing = rows.filter(x=>x.cost_included!==false);
  const activeBundles=(p.component_items||[]).filter(x=>x.coverage_keys?.length);
  const covered=new Set(activeBundles.flatMap(x=>x.coverage_keys.filter(key=>key!==x.key)));
  const chosen = costing.filter(x => x.selected&&!covered.has(x.component_key));
  const plan=require('./authorTourRequestPlan').buildRequestPlan(p,p.sourcing_context||{});
  const expected=costing.some(x=>x.request_context?.source==='tour_elements')?plan.filter(item=>item.selected).map(item=>item.key):[];
  const keys = [...new Set([...costing.filter(x=>(x.selected&&!covered.has(x.component_key))||x.request_context?.source!=='tour_elements').map(x=>x.component_key),...expected])];
  let missing = keys.filter(k=>!chosen.some(x=>x.component_key===k));
  let invalid = chosen.filter(x=>x.status!=='quoted' || !x.confirmed || !x.valid_until || isoDate(x.valid_until)<today || x.net_price==null || x.request_context?.net_unconfirmed || x.request_context?.taxes_unconfirmed || x.request_context?.validity_unconfirmed);
  const settings=p.launch_options||{};
  const estimates=[],guarantees=[],deadlines=[];
  let adjustment=0,confirmed_net=0;
  for(const key of keys){
    const r=chosen.find(x=>x.component_key===key);
    const row=settings.costs?.find(x=>x.key===key&&x.pax===Number(p.pax)&&x.currency===p.currency&&x.quote===(r?.id||null));
    const amount=r?money(Number(r.net_price||0)*(r.price_basis==='person'?Number(p.pax):1)):0;
    const title=plan.find(x=>x.key===key)?.title||r?.title||key;
    const issue=!r?'missing':invalid.includes(r)?(!r.valid_until?'undated':isoDate(r.valid_until)<today?'expired':'unconfirmed'):null;
    if(row&&issue&&row.guaranteed&&row.until>=today){
      adjustment+=row.amount-amount;
      missing=missing.filter(x=>x!==key);
      invalid=invalid.filter(x=>x!==r);
      guarantees.push({key,title,amount:row.amount,until:row.until});
      deadlines.push(row.until);
    }else if(issue)estimates.push({key,title,issue,amount:row?.amount??amount,quote:r?.id||null,until:row?.until||isoDate(r?.valid_until)});
    else {confirmed_net+=amount;deadlines.push(isoDate(r.valid_until));}
  }
  const supplier_net = money(adjustment+chosen.reduce((sum,x)=>sum+Number(x.net_price||0)*(x.price_basis==='person'?Number(p.pax):1),0));
  const net = money(supplier_net+Number(p.own_cost)+Number(p.reserve_cost));
  const markup = money(p.markup_type==='fixed'?p.markup_value:net*Number(p.markup_value)/100);
  const pricing=p.commission_pct==null?null:require('./tourRetail').retailPlan(net,Number(p.pax),
    Number(p.markup_value),Number(p.commission_pct),p.currency);
  if(p.commission_pct!=null&&!pricing)fail('Invalid protected retail price');
  const fixed=settings.currency===p.currency&&settings.fixed_price>0?money(settings.fixed_price):null;
  const gross = money(fixed?fixed*Number(p.pax):pricing?pricing.saleTotal:net+markup);
  const commission=fixed?money(gross*Number(p.commission_pct||0)/100):0;
  const forecast=money(net+estimates.reduce((sum,x)=>{const q=chosen.find(r=>r.component_key===x.key);return sum+x.amount-(q?Number(q.net_price||0)*(q.price_basis==='person'?Number(p.pax):1):0)},0));
  const missing_details=missing.map(key=>{const item=plan.find(x=>x.key===key),row=costing.find(x=>x.component_key===key);return {key,title:item?.title||row?.title||key,day_number:item?.day_number||row?.day_number||null};});
  return {missing_details,supplier_net,net,markup:fixed?money(Math.abs(gross-commission-net))*Math.sign(gross-commission-net):pricing?pricing.grossProfit:markup,gross,...(pricing&&!fixed?{pricing}:{}),per_person:fixed||money(gross/Number(p.pax)),missing,invalid:invalid.map(x=>x.title),
    confirmed_net:money(confirmed_net),estimates,guarantees,forecast,fixed_price:fixed,valid_until:deadlines.sort()[0]||null,
    ready: keys.length>0 && !missing.length && !invalid.length && gross>0 && p.days.length>0 && p.days.every(d=>d.city&&(d.daytime||d.evening))};
}
function supplierView(row) {
  // Explicit whitelist: no project cost, markup, other suppliers or customer data.
  return Object.fromEntries(['id','project_id','supplier_provider_id','component_key','title','brief','brief_revision','request_context','program','day_number','period','status','selected','net_price','price_basis','terms','valid_until','confirmed','project_title','currency','pax','city','organizer_name'].map(k=>[k,row[k]]));
}
module.exports={normalizeComponentItems,money,normalizeProject,normalizeQuote,calculateProject,supplierView,line,fail,isoDate,projectImages};
