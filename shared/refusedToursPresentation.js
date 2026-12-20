import {money, stayNights, travellersText, supplementLines} from './offerPresentation.js';

const messages = {
  ru: {
    eyebrow: 'ПОДБОРКА TRAVELLA', browse: 'Выбрать тур', how: 'Как бронировать',
    summary: 'Даты, отель и условия цены — в одной карточке. Выберите предложение и подтвердите наличие до оплаты.',
    count: 'Предложений', nearest: 'Сначала ближайшие вылеты', refreshed: 'Каталог обновлён', refreshHint: 'Это обновление списка, а не подтверждение свободных мест.',
    destination: 'Направление', allDestinations: 'Все направления', departure: 'Вылет', anytime: 'Любые даты', week: 'Ближайшие 7 дней', month: 'Ближайшие 30 дней', clearOnly: 'Только с полными условиями цены', reset: 'Сбросить фильтры', noMatches: 'По этим условиям туров пока нет. Измените даты или направление.',
    price: 'Цена для туристов', calculated: 'Итого по объявлению', base: 'Цена поставщика',
    basis: {person: 'за 1 человека', room: 'за 1 номер', total: 'за весь пакет'}, period: {full: 'за весь срок', night: 'за ночь'},
    missingBasis: 'Не указано, за кого цена', missingPeriod: 'Период цены не указан', unknownPrice: 'Цену нужно уточнить',
    noFees: 'Обязательных доплат нет', knownFees: 'Обязательные доплаты учтены', unknownFees: 'Поставщик не указал доплаты',
    baseLine: 'Основная цена',
    confirm: 'Уточнить наличие', sale: 'Продажа до', noDeadline: 'Срок продажи уточняется', datesUnknown: 'Даты вылета уточняются',
    supplier: 'Поставщик', nights: 'ноч.', details: 'Расчёт доплат', optional: 'Доплаты по желанию — отдельно',
    trustTitle: 'Как забронировать отказной тур',
    trust: [
      ['Уточните наличие', 'Выберите тур и отправьте поставщику запрос из карточки.'],
      ['Получите итоговую цену', 'Поставщик подтверждает места, состав пакета и полную сумму для ваших туристов.'],
      ['Согласуйте оформление', 'До оплаты получите условия переоформления, оплаты и возврата.'],
    ],
    terms: 'Условия использования', contacts: 'Контакты Travella',
  },
  uz: {
    eyebrow: 'TRAVELLA TANLOVI', browse: 'Turni tanlash', how: 'Qanday bron qilinadi', summary: 'Sanalar, mehmonxona va narx shartlari bitta kartada. Taklifni tanlang va to‘lovdan oldin mavjudligini tasdiqlating.',
    count: 'Takliflar', nearest: 'Eng yaqin parvozlar avval', refreshed: 'Ro‘yxat yangilandi', refreshHint: 'Bu ro‘yxat yangilanishi, bo‘sh joylar tasdig‘i emas.',
    destination: 'Yo‘nalish', allDestinations: 'Barcha yo‘nalishlar', departure: 'Uchish sanasi', anytime: 'Istalgan sana', week: 'Yaqin 7 kun', month: 'Yaqin 30 kun', clearOnly: 'Faqat narx shartlari to‘liq takliflar', reset: 'Filtrlarni tozalash', noMatches: 'Bu shartlarga mos tur yo‘q. Sana yoki yo‘nalishni o‘zgartiring.',
    price: 'Sayyohlar uchun narx', calculated: 'E’lon shartlari bo‘yicha jami', base: 'Yetkazib beruvchi narxi', basis: {person: '1 kishi uchun', room: '1 xona uchun', total: 'butun paket uchun'}, period: {full: 'butun muddat uchun', night: 'bir kecha uchun'},
    missingBasis: 'Narx kim uchun ekani ko‘rsatilmagan', missingPeriod: 'Narx davri ko‘rsatilmagan', unknownPrice: 'Narxni aniqlang', noFees: 'Majburiy qo‘shimcha to‘lov yo‘q', knownFees: 'Majburiy to‘lovlar hisobga olingan', unknownFees: 'Qo‘shimcha to‘lovlar ko‘rsatilmagan', baseLine: 'Qo‘shimcha to‘lovsiz', confirm: 'Mavjudligini so‘rash', sale: 'Sotuv muddati', noDeadline: 'Sotuv muddatini aniqlang', datesUnknown: 'Uchish sanasini aniqlang', supplier: 'Ta’minotchi', nights: 'kecha', details: 'Qo‘shimcha to‘lovlar hisobi', optional: 'Ixtiyoriy to‘lovlar — alohida',
    trustTitle: 'Turni qanday bron qilish mumkin',
    trust: [
      ['Mavjudligini so‘rang', 'Turni tanlab, kartadan yetkazib beruvchiga so‘rov yuboring.'],
      ['Yakuniy narxni oling', 'Yetkazib beruvchi joylarni, paket tarkibini va jami narxni tasdiqlaydi.'],
      ['Bron shartlarini kelishing', 'To‘lovdan oldin qayta rasmiylashtirish, to‘lov va qaytarish shartlarini oling.'],
    ],
    terms: 'Foydalanish shartlari', contacts: 'Travella bilan aloqa',
  },
  en: {
    eyebrow: 'TRAVELLA SELECTION', browse: 'Explore tours', how: 'How to book', summary: 'Dates, hotels and price terms in one card. Choose an offer and confirm availability before paying.',
    count: 'Offers', nearest: 'Nearest departures first', refreshed: 'Catalogue updated', refreshHint: 'This is a list refresh, not confirmation of available places.', destination: 'Destination', allDestinations: 'All destinations', departure: 'Departure', anytime: 'Any dates', week: 'Next 7 days', month: 'Next 30 days', clearOnly: 'Only offers with complete price terms', reset: 'Reset filters', noMatches: 'No tours match these conditions. Change the dates or destination.',
    price: 'Tourist price', calculated: 'Total under the advertised terms', base: 'Supplier price', basis: {person: 'per person', room: 'per room', total: 'for the whole package'}, period: {full: 'for the full stay', night: 'per night'}, missingBasis: 'Who this price covers is not stated', missingPeriod: 'Price period is not stated', unknownPrice: 'Confirm the price', noFees: 'No mandatory supplements', knownFees: 'Mandatory supplements included', unknownFees: 'Supplier has not listed extra charges', baseLine: 'Before supplements', confirm: 'Check availability', sale: 'Sale ends', noDeadline: 'Confirm the sale deadline', datesUnknown: 'Confirm departure dates', supplier: 'Supplier', nights: 'nights', details: 'Supplement breakdown', optional: 'Optional extras cost more',
    trustTitle: 'How to book a resale tour',
    trust: [
      ['Ask about availability', 'Choose a tour and send the supplier an enquiry from the card.'],
      ['Get a final price', 'The supplier confirms available places, what the package includes and the total for your group.'],
      ['Agree the booking terms', 'Get the name-change, payment and refund terms before paying.'],
    ],
    terms: 'Terms of use', contacts: 'Contact Travella',
  },
};
export const resaleCopy = lang => messages[lang] || messages.ru;
export function hasCompletePrice(item) {
  return Number.isFinite(item.total) && item.total > 0 && ['person','room','total'].includes(item.priceBasis) && ['full','night'].includes(item.pricePeriod) && ['none','known'].includes(item.surchargesStatus);
}
export function resalePrice(item, lang='ru') {
  const c=resaleCopy(lang), complete=hasCompletePrice(item);
  const numeric=Number.isFinite(item.price)&&item.price>0;
  const amount=complete?item.total:numeric?item.price:null;
  const unit=c.basis[item.priceBasis]||c.missingBasis;
  return {
    complete, amount:amount==null?c.unknownPrice:money(amount,item.currency||'USD',lang),
    label:complete?c.calculated:c.base,
    terms: item.priceBasis || item.pricePeriod
      ? [unit, c.period[complete ? 'full' : item.pricePeriod] || c.missingPeriod].join(' · ')
      : ({ru: 'За кого указана цена, уточнит поставщик', uz: 'Narx kim uchun ekanini yetkazib beruvchi aniqlaydi', en: 'Ask the supplier who the price covers'}[lang] || messages.ru.missingBasis),
    party:travellersText(item,lang),
    feeLabel:complete?(item.surchargesStatus==='none'?c.noFees:c.knownFees):item.surchargesStatus==='none'?c.noFees:c.unknownFees,
    base:complete&&item.total!==item.price?money(item.price,item.currency||'USD',lang):null,
    optional:(item.surcharges||[]).some(f=>!f.required)||item.gala?.status==='optional',
    supplements:supplementLines(item,lang), nights:stayNights(item),
  };
}
export function filterResaleTours(items,{destination='',days='',completeOnly=false}={},now=Date.now()) {
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tashkent',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
  const end=days?new Date(Date.parse(today+'T00:00:00Z')+(Number(days)-1)*86400000).toISOString().slice(0,10):null;
  return items.filter(s=>(!destination||s.destination===destination)&&(!end||(s.start>=today&&s.start<=end))&&(!completeOnly||hasCompletePrice(s)));
}

export const shortcuts = {
 ru: ['Вылеты за 7 дней','Сначала дешевле','По направлениям','По датам','Уведомить о турах','Подобрать в Telegram','Войдите, чтобы выбрать направление и получать уведомления о новых турах.','Войти как клиент','Войти как поставщик','Сравните цены, даты вылета и условия питания. Откройте карточку тура, чтобы уточнить наличие мест и полную стоимость у поставщика.','Все даты','Направления','Даты вылета','По возрастанию цены внутри каждой валюты. Условия цены смотрите в карточке.'],
 uz: ['7 kun ichida','Avval arzonlari','Yo‘nalishlar','Sanalar','Tur xabarlari','Telegramda tanlash','Yo‘nalishni tanlash va yangi turlar haqida xabar olish uchun tizimga kiring.','Mijoz sifatida kirish','Yetkazib beruvchi sifatida kirish','Narxlar, uchish sanalari va ovqatlanishni solishtiring. Joylar va yakuniy narxni yetkazib beruvchidan aniqlang.','Barcha sanalar','Yo‘nalishlar','Uchish sanalari','Har bir valyuta bo‘yicha narx o‘sish tartibida. Shartlarni kartada ko‘ring.'],
 en: ['Next 7 days','Lowest price','Destination','Dates','Get tour alerts','Find on Telegram','Sign in to choose a destination and get alerts for new tours.','Customer login','Supplier login','Compare prices, departure dates and meal plans. Open a tour to confirm availability and the full price with the supplier.','All dates','Destinations','Departure dates','Prices sorted within each currency. Check the pricing terms on each card.']
};

export function visibleTours(items, {day,low}) {
  const rows=day?items.filter(s=>s.start===day):[...items];
  if(!low)return rows;
  const amount=s=>hasCompletePrice(s)?s.total:(Number.isFinite(s.price)&&s.price>0?s.price:Infinity);
  return rows.sort((a,b)=>Number(!isFinite(amount(a)))-Number(!isFinite(amount(b))) ||
    (a.currency||'USD').localeCompare(b.currency||'USD') || amount(a)-amount(b));
}
