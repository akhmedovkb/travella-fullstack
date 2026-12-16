export function parseEditorDate(value) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const parts = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/);
  if (!parts) return NaN;
  const [, year, month, day] = parts.map(Number);
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day) return NaN;
  return Date.parse(text);
}
function first(...values) { return values.find((v) => v !== undefined && v !== null && String(v).trim() !== ""); }
function money(value) {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const raw = String(value).replace(/\s/g, "").replace(",", ".");
  return /^\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : NaN;
}
export function validateModerationEditor(form = {}, details = {}) {
  const errors = {};
  const values = { price: form.price, netPrice: first(details.netPrice, details.net_price, form.net_price), grossPrice: first(details.grossPrice, details.gross_price, details.price, form.gross_price, form.price) };
  for (const [key, value] of Object.entries(values)) if (money(value) !== null && !Number.isFinite(money(value))) errors[key] = "Введите неотрицательное число, например 1250.50";
  const net = money(values.netPrice), gross = money(values.grossPrice);
  if (net !== null && gross !== null && Number.isFinite(net) && Number.isFinite(gross) && gross < net) errors.grossPrice = "Цена для туристов не должна быть ниже цены для коллег";
  const dates = { startDate: editorServiceDate(details, form.category, "start"), endDate: editorServiceDate(details, form.category, "end"), expiration_at: form.expiration_at };
  for (const [key, value] of Object.entries(dates)) if (value && !Number.isFinite(parseEditorDate(value))) errors[key] = "Укажите существующую дату в формате ГГГГ-ММ-ДД";
  if (!errors.startDate && !errors.endDate && dates.startDate && dates.endDate && parseEditorDate(dates.endDate) < parseEditorDate(dates.startDate)) errors.endDate = "Дата окончания не может быть раньше начала";
  return errors;
}
export function changedProviderContacts(form, original = {}) {
  return Object.fromEntries(["telegram_refused_chat_id", "telegram_web_chat_id", "telegram_chat_id"].filter((key) => String(form[key] ?? "") !== String(original[key] ?? "")).map((key) => [key, form[key]]));
}

// The editor and legacy cards must read the same date after an explicit edit.
export function serviceDateKeys(category, edge) {
  const hotel = category === 'refused_hotel';
  return edge === 'start'
    ? hotel ? ['startDate', 'checkIn', 'checkInDate', 'arrivalDate'] : ['startDate', 'departureFlightDate', 'departureDate', 'startFlightDate']
    : hotel ? ['endDate', 'checkOut', 'checkOutDate', 'departureDate'] : ['endDate', 'returnFlightDate', 'returnDate', 'endFlightDate'];
}
export function editorServiceDate(details, category, edge) {
  return first(...serviceDateKeys(category, edge).map(key => details[key])) || '';
}
export function updateEditorServiceDate(details, category, edge, value) {
  const keys = serviceDateKeys(category, edge);
  const next = { ...details, [keys[0]]: value };
  // Keep unrelated stay dates, flight times and the sale deadline unchanged.
  for (const key of keys.slice(1)) if (Object.hasOwn(details, key)) next[key] = value;
  return next;
}

export function updateLinkedDates(details,category,edge,value){
 const next=updateEditorServiceDate(details,category,edge,value);
 if(category==='refused_hotel'){
 const a=String(editorServiceDate(next,category,'start')).slice(0,10),b=String(editorServiceDate(next,category,'end')).slice(0,10);
 const start=parseEditorDate(a),end=parseEditorDate(b);if(Number.isFinite(start)&&Number.isFinite(end)&&end>start)next.nights=Math.round((end-start)/86400000);
 }
 return next;
}
export function editorErrorTarget(field){return {section:['netPrice','grossPrice','priceBasis','surcharges','galaDinner','pricePerPerson'].includes(field)?'pricing':['price','expiration_at','title'].includes(field)?'main':field==='proofReviewNote'?'proof':'details',field};}

export function editorRecoveryKey(scope,identity,id){if(!identity||!id)return null;let hash=2166136261;for(const c of String(identity))hash=Math.imul(hash^c.charCodeAt(0),16777619);return 'travella:editor:'+scope+':'+(hash>>>0).toString(16)+':'+id;}

export function readEditorBackup(raw,now=Date.now()){try{const value=JSON.parse(raw);if(typeof value.baseline!=='string'||typeof value.snapshot!=='string'||!Number.isFinite(value.at)||value.at>now||now-value.at>=86400000)return null;const snapshot=JSON.parse(value.snapshot);return snapshot&&typeof snapshot==='object'&&!Array.isArray(snapshot)?value:null;}catch{return null;}}

export function moderationEditorLink(id,section='main',language='ru',withinLanguageRouter=false){if(!Number.isSafeInteger(Number(id))||Number(id)<=0)throw new Error('Некорректный номер услуги');const lang=['ru','uz','en'].includes(language)?language:'ru';const target=({price:'pricing',photo:'photos',images:'photos',dates:'details',hotel:'details',contact:'main'})[section]||section;const params=new URLSearchParams({tab:'services',m_focus:String(id),m_open:'1',m_direct:'1',m_section:['main','details','pricing','photos','proof','history'].includes(target)?target:'main'});return (withinLanguageRouter?'':'/'+lang)+'/admin/operations?'+params;}

export function canSuggestPerPerson(details={}){return details.priceBasis==='total'&&details.pricePeriod==='full'&&details.surchargesStatus==='none'&&Number(details.adt??details.adults)>0&&Number(details.chd??details.children??0)===0&&!["mandatory","unknown"].includes(details.galaDinner?.status);}
