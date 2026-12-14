import {hasCompletePrice} from './refusedToursPresentation.js';
export const REFUSED_TOURS_PATH = '/otkaznye-tury-iz-tashkenta';

const content = {
  ru: {
    title: 'Отказные туры из Ташкента',
    seoTitle: 'Отказные туры из Ташкента — актуальные цены',
    menu: 'Отказные туры',
    intro: 'Актуальные отказные туры с вылетом из Ташкента: сравните направления, даты, отели и цены. Наличие мест, итоговую стоимость и возможность переоформления подтвердит поставщик до оплаты.',
    offers: 'Актуальные предложения с вылетом из Ташкента',
    empty: 'Сейчас опубликованных отказных туров с вылетом из Ташкента нет. Посмотрите все предложения или вернитесь позже: подборка обновляется автоматически.',
    loading: 'Загружаем актуальные предложения…',
    error: 'Не удалось обновить предложения. Попробуйте ещё раз позже.',
    back: 'Все предложения',
    faqTitle: 'Как выбрать и забронировать отказной тур',
    faq: [
      ['Что такое отказной тур?', 'Это ранее забронированная поездка, от которой отказались туристы. Возможность передачи тура другим путешественникам зависит от правил авиакомпании, отеля и поставщика.'],
      ['Чем отказной тур отличается от горящего?', 'Отказной тур связан с отменой конкретной брони. Горящее предложение может быть распродажей оставшихся мест. У отказного тура часто фиксированы даты, отель и состав туристов.'],
      ['За кого указана цена?', 'Смотрите условия цены в карточке: за человека, номер или весь пакет. Проверьте количество взрослых и детей, питание, багаж, трансфер, страховку и обязательные доплаты. Если условия не указаны, уточните их у поставщика.'],
      ['Как проверить наличие и забронировать?', 'Откройте предложение, изучите условия и отправьте запрос поставщику через Travella. До оплаты получите подтверждение наличия, полной стоимости, срока продажи и порядка оформления документов.'],
      ['Можно ли изменить даты или переоформить туристов?', 'Это зависит от конкретного предложения. До оплаты уточните возможность и стоимость смены имени, ограничения по датам и срок предоставления документов.']
    ]
  },
  uz: {
    title: 'Toshkentdan qaytarilgan turlar', seoTitle: 'Toshkentdan qaytarilgan turlar — joriy narxlar', menu: 'Qaytarilgan turlar',
    intro: 'Toshkentdan uchadigan qaytarilgan turlar: yo‘nalishlar, sanalar, mehmonxonalar va narxlarni taqqoslang. To‘lovdan oldin yetkazib beruvchi joylar, yakuniy narx va qayta rasmiylashtirish imkoniyatini tasdiqlaydi.',
    offers: 'Toshkentdan uchadigan joriy takliflar', empty: 'Hozir Toshkentdan uchadigan qaytarilgan turlar yo‘q. Barcha takliflarni ko‘ring yoki keyinroq qayting: ro‘yxat avtomatik yangilanadi.', loading: 'Joriy takliflar yuklanmoqda…', error: 'Takliflarni yangilab bo‘lmadi. Keyinroq qayta urinib ko‘ring.', back: 'Barcha takliflar', faqTitle: 'Turni tanlash va bron qilish',
    faq: [['Qaytarilgan tur nima?', 'Bu avval bron qilingan, sayyohlar voz kechgan safar. Uni boshqa sayyohlarga o‘tkazish aviakompaniya, mehmonxona va yetkazib beruvchi qoidalariga bog‘liq.'], ['Narx kim uchun ko‘rsatilgan?', 'Kartada narx bir kishi, xona yoki butun paket uchun ekanini tekshiring. Kattalar va bolalar soni, ovqatlanish, bagaj, transfer, sug‘urta va qo‘shimcha to‘lovlarni aniqlang.'], ['Qanday bron qilinadi?', 'Taklifni oching va Travella orqali yetkazib beruvchiga so‘rov yuboring. To‘lovdan oldin joylar, to‘liq narx, sotuv muddati va hujjatlarni tasdiqlating.'], ['Sanalar yoki sayyohlarni o‘zgartirish mumkinmi?', 'Shartlar taklifga bog‘liq. Ismni almashtirish imkoniyati, narxi va hujjat topshirish muddatini to‘lovdan oldin aniqlang.']]
  },
  en: {
    title: 'Resale tours from Tashkent', seoTitle: 'Resale tours from Tashkent — current prices', menu: 'Resale tours',
    intro: 'Browse resale tour packages departing from Tashkent. Compare destinations, dates, hotels and prices. The supplier must confirm availability, the final price and transfer conditions before payment.',
    offers: 'Current offers departing from Tashkent', empty: 'There are no published resale tours departing from Tashkent right now. Browse all offers or check back later: this list updates automatically.', loading: 'Loading current offers…', error: 'Offers could not be refreshed. Please try again later.', back: 'All offers', faqTitle: 'Choosing and booking a resale tour',
    faq: [['What is a resale tour?', 'A previously booked trip that the original travellers can no longer use. Transfer to new travellers depends on the airline, hotel and supplier rules.'], ['Who is the price for?', 'Check whether the price is per person, per room or for the whole package. Confirm the number of adults and children, meals, baggage, transfers, insurance and mandatory supplements.'], ['How do I book?', 'Open an offer and send the supplier a request through Travella. Before paying, obtain confirmation of availability, the full price, the sale deadline and the required documents.'], ['Can I change dates or travellers?', 'Conditions vary by offer. Confirm name changes, any additional charges and document deadlines before paying.']]
  }
};
export const refusedToursContent = (lang = 'ru') => content[lang] || content.ru;

export function isTashkentRefusedTour(item, now = Date.now()) {
  const origin = String(item.origin || '').normalize('NFKC').toLowerCase().trim();
  const fromTashkent = /^(?:ташкент|tashkent|toshkent|tas)(?:$|[\s,(/-])/.test(origin);
  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(now));
  return item.category === 'refused_tour' && fromTashkent
    && (!item.saleEnds || Date.parse(item.saleEnds) > now)
    && (!item.start || item.start >= today);
}

export function selectRefusedTours(items, now = Date.now()) {
  return items.filter(item => isTashkentRefusedTour(item, now)).sort((a, b) => String(a.start || '9999').localeCompare(String(b.start || '9999')) || Number(hasCompletePrice(b))-Number(hasCompletePrice(a)) || b.id - a.id);
}

// The public API paginates by ID before applying availability rules. Follow its
// cursor even if a page has no currently available offers.
export async function loadRefusedTours(loadPage) {
  const items = new Map();
  let after = 0;
  for (;;) {
    const page = await loadPage(after);
    if (!page || !Array.isArray(page.items)) throw new Error('INVALID_OFFERS_RESPONSE');
    for (const item of page.items) items.set(item.id, item);
    if (page.nextCursor == null) break;
    if (!Number.isSafeInteger(page.nextCursor) || page.nextCursor <= after) throw new Error('INVALID_OFFERS_CURSOR');
    after = page.nextCursor;
  }
  return selectRefusedTours([...items.values()]);
}
