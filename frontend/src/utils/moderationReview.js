import {calculate,feeText,validateFee} from './refusalPricing.js';
import { editorServiceDate, parseEditorDate } from './moderationEditor.js';
const first = (...values) => values.find(v => v !== undefined && v !== null && String(v).trim() !== '') ?? '';
const number = v => Number(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
const text = v => v == null || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v);
const statuses = { approved: 'Подтверждено', rejected: 'Отклонено', pending: 'Не проверено' };
export function reviewFacts(form = {}, d = {}) {
  const q=calculate({...d,price:d.netPrice??d.net_price??form.net_price,category:form.category});
  return [
    ['Название', form.title], ['Категория', form.category], ['Описание', form.description], ['Дополнительный контакт', d.additionalContact],
    ['Вылет из', first(d.directionFrom,d.fromCity)], ['Направление', first(d.directionTo,d.direction,d.toCity)],
    ['Начало', editorServiceDate(d,form.category,'start')], ['Окончание', editorServiceDate(d,form.category,'end')], ['Ночей', d.nights],
    ['Отель / объект',first(d.hotel,d.hotelName,d.eventName)], ['Номер',first(d.roomCategory,d.accommodationCategory)], ['Размещение',d.accommodation], ['Питание',first(d.food,d.meal)],
    ['Цена для коллег',first(d.netPrice,d.net_price,form.net_price)], ['Цена для туристов',first(d.grossPrice,d.gross_price,form.gross_price,d.price,form.price)], ['Валюта',form.currency], ['Базовая цена',form.price], ['Страна',first(d.directionCountry,d.country,form.country)], ['Город',form.city], ['Локация',form.location], ['Транспорт',form.vehicle_model], ['Доступность',form.availabilityJson],
    ['Взрослых', first(d.adt,d.adults)], ['Детей',first(d.chd,d.children)], ['Младенцев',d.inf],
    ['Цена за человека',first(d.pricePerPerson,d.perPersonPrice)], ['Срок продажи',first(form.expiration_at,d.expiration)],
    ['Единица цены',({total:'За всё предложение',person:'За человека',room:'За номер'})[d.priceBasis] || d.priceBasis], ['Период цены',({full:'За весь срок',night:'За ночь'})[d.pricePeriod] || d.pricePeriod],
    ['Условия доплат',({none:'Доплат нет',unknown:'Нужно уточнить',known:'Есть доплаты'})[d.surchargesStatus] || d.surchargesStatus],
    ['Доплаты',Array.isArray(d.surcharges)&&d.surchargesStatus==='known'?d.surcharges.map(f=>{try{return feeText(validateFee(f,{category:form.category}));}catch{return String(f.name||'Доплата')+' — проверьте условия';}}).join('\n'):''],
    ['Гала-ужин',d.galaDinner? [({included:'Включён в цену',mandatory:'Обязательная доплата',optional:'Доплата по желанию',none:'Нет',unknown:'Нужно уточнить'})[d.galaDinner.status],d.galaDinner.date,d.galaDinner.adultPrice!=null?'За взрослого: '+d.galaDinner.adultPrice+' '+d.galaDinner.currency:null,d.galaDinner.childPrice!=null?'За ребёнка: '+d.galaDinner.childPrice+' '+d.galaDinner.currency:null,d.galaDinner.childConditions,d.galaDinner.notes].filter(Boolean).join(' · '):''],
    ['Итог для туристов',(!form.currency||form.currency==='USD')&&q.total!==null?q.total+' USD':'Требует уточнения'],
    ['Проверка подтверждений',statuses[d.proofReviewStatus || 'pending'] || d.proofReviewStatus], ['Причина отклонения',d.proofReviewNote],
  ];
}
export function moderationChanges(before = {}, after = {}) {
  const result = [], oldFacts = new Map(reviewFacts(before.form,before.details));
  for(const [label,value] of reviewFacts(after.form,after.details)) if(text(value)!==text(oldFacts.get(label))) result.push({label,before:text(oldFacts.get(label)),after:text(value)});
  const ignored = new Set(['additionalContact','priceBasis','pricePeriod','surchargesStatus','surcharges','galaDinner','title','hotelName','hotel','eventName','roomCategory','accommodationCategory','accommodation','food','meal','directionFrom','fromCity','directionTo','direction','toCity','startDate','endDate','checkIn','checkInDate','checkOut','checkOutDate','arrivalDate','departureDate','returnDate','departureFlightDate','returnFlightDate','startFlightDate','endFlightDate','nights','netPrice','net_price','grossPrice','gross_price','price','adt','adults','chd','children','inf','pricePerPerson','perPersonPrice','expiration','proofReviewStatus','proofReviewNote','proofImages']);
  for(const key of new Set([...Object.keys(before.details||{}),...Object.keys(after.details||{})])) if(!ignored.has(key) && text(before.details?.[key])!==text(after.details?.[key])) result.push({label:key,before:text(before.details?.[key]),after:text(after.details?.[key])});
  for(const [label,a,b] of [['Фото карточки',before.images||[],after.images||[]],['Подтверждения',before.details?.proofImages||[],after.details?.proofImages||[]]]) if(JSON.stringify(a)!==JSON.stringify(b)) result.push({label,before:`${a.length} файлов`,after:`${b.length} файлов · состав изменён`});
  return result;
}
export function moderationWarnings(form = {}, d = {}, now = Date.now()) {
  const warnings=[]; const start=parseEditorDate(editorServiceDate(d,form.category,'start')), end=parseEditorDate(editorServiceDate(d,form.category,'end'));
  const days=Number.isFinite(start)&&Number.isFinite(end)?Math.round((end-start)/86400000):null;
  if(days!==null && d.nights!==undefined && d.nights!=='' && number(d.nights)!==days) warnings.push({field:'nights',message:`По датам — ${days} ночей, указано ${d.nights}. Проверьте ночной перелёт и проживание.`});
  const expiry=parseEditorDate(first(form.expiration_at,d.expiration));
  if(Number.isFinite(expiry)&&expiry<now) warnings.push({field:'expiration_at',message:'Срок продажи истёк. Проверьте актуальность предложения.'});
  if(Number.isFinite(expiry)&&Number.isFinite(start)&&expiry>start+86400000) warnings.push({field:'expiration_at',message:'Срок продажи позже даты начала услуги. Проверьте срок.'});
  const adults=number(first(d.adt,d.adults)),children=number(first(d.chd,d.children)),gross=number(first(d.grossPrice,d.gross_price,form.gross_price)), per=number(first(d.pricePerPerson,d.perPersonPrice));
  // Only compare when the supplier explicitly confirmed a total package price.
  if(d.priceBasis==='total'&&adults>0&&children===0&&gross>0&&per>0&&Math.abs(gross/adults-per)>1) warnings.push({field:'pricePerPerson',message:`Цена за человека отличается от ${Math.round(gross/adults*100)/100} ${form.currency||'USD'} (${gross} ÷ ${adults}). Проверьте единицу цены.`});
  if(d.proofReviewStatus==='rejected'&&!String(d.proofReviewNote||'').trim()) warnings.push({field:'proofReviewNote',message:'Укажите, почему подтверждение не подходит.'});
  return warnings;
}
