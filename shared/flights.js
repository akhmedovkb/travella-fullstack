export const FLIGHTS_PATH = '/flights';
const content = {
  ru: { title: 'Авиабилеты', intro: 'Сравните рейсы и цены. Оформление, оплата, обмен и возврат билета — на сайте выбранной авиакомпании или агентства.', loading: 'Загружаем поиск авиабилетов…' },
  uz: { title: 'Aviachiptalar', intro: 'Reyslar va narxlarni taqqoslang. Chiptani rasmiylashtirish, to‘lash, almashtirish va qaytarish tanlangan aviakompaniya yoki agentlik saytida amalga oshiriladi.', loading: 'Aviachiptalar qidiruvi yuklanmoqda…' },
  en: { title: 'Flights', intro: 'Compare flights and prices. Book, pay, change or refund your ticket on the selected airline or agency website.', loading: 'Loading flight search…' },
};
export const flightsContent = language => content[language] || content.ru;
