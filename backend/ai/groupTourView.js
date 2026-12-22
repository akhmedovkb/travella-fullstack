const { city, label, aliases } = require('./groupTourText');
const copy = {
  uzc: [
    'Ва алайкум ассалом!',
    '📍 Йўналишни аниқлай олмадим.\n✍️ Шу хабарга шаҳар ёки мамлакат номини аниқ ёзиб жавоб беринг. Масалан, Фукуок ёки Вьетнам.',
    'Қайси санада учмоқчисиз? Масалан, 28.12.',
    'Нечта катта ва нечта бола боради?',
    'киши',
    'Ҳаммаси каттами ёки ораларида болалар ҳам борми?',
    'Шу хабарга жавоб беринг. Масалан,',
    'катта',
    'бола',
    'чақалоқ',
    'Ҳаммаси катта',
    'Ҳозирча шу шартларга мос тур топилмади.',
    'Янги тур чиқса, шахсий чатда хабар берайми?',
    'Хабар бериш',
    'Мос турлар',
    'Турни кўриш',
    'жами',
    'киши бошига',
    'Мавжудлигини тур ташкилотчиси тасдиқлайди.',
    'Бу сўров муаллифига мўлжалланган.',
    'Сўров муддати тугади. Гуруҳда қайта ёзинг.',
    'Шу шартларга мос янги турлар ҳақида хабар олишни хоҳлайсизми?',
    'Обуна бўлиш',
    'Обуна фаол.',
    'Обунадан чиқиш',
    'Обуна бекор қилинди.',
    'Янги таклиф',
    'Ҳозир қидирув ишламайапти. Бироздан кейин қайта уриниб кўринг.',
    'Бюджет жамими ёки киши бошигами?',
    'Гуруҳдаги хабарга жавобан ёзинг.',
    'Нархни аниқлаш керак',
    'Аввал эски обуналардан бирини бекор қилинг.',
  ],
  uz: [
    'Va alaykum assalom!',
    '📍 Yo‘nalishni aniqlay olmadim.\n✍️ Shu xabarga shahar yoki mamlakat nomini aniq yozib javob bering. Masalan, Fukuok yoki Vyetnam.',
    'Qaysi sanada uchmoqchisiz? Masalan, 28.12.',
    'Nechta katta va nechta bola boradi?',
    'kishi',
    'Hammasi kattami yoki oralarida bolalar ham bormi?',
    'Shu xabarga javob bering. Masalan,',
    'katta',
    'bola',
    'chaqaloq',
    'Hammasi katta',
    'Hozircha shu shartlarga mos tur topilmadi.',
    'Yangi tur chiqsa, shaxsiy chatda xabar beraymi?',
    'Xabar berish',
    'Mos turlar',
    'Turni ko‘rish',
    'jami',
    'kishi boshiga',
    'Mavjudligini tur tashkilotchisi tasdiqlaydi.',
    'Bu so‘rov muallifiga mo‘ljallangan.',
    'So‘rov muddati tugadi. Guruhda qayta yozing.',
    'Shu shartlarga mos yangi turlar haqida xabar olishni xohlaysizmi?',
    'Obuna bo‘lish',
    'Obuna faol.',
    'Obunadan chiqish',
    'Obuna bekor qilindi.',
    'Yangi taklif',
    'Hozir qidiruv ishlamayapti. Birozdan keyin qayta urinib ko‘ring.',
    'Budjet jamimi yoki kishi boshigami?',
    'Guruhdagi xabarga javoban yozing.',
    'Narxni aniqlash kerak',
    'Avval eski obunalardan birini bekor qiling.',
  ],
  ru: [
    'Здравствуйте!',
    '📍 Не удалось определить направление.\n✍️ Ответьте на это сообщение точным названием города или страны. Например, Фукуок или Вьетнам.',
    'Уважаемый коллега, отправьте, пожалуйста, диапазон дат заезда.',
    'Сколько взрослых и детей поедет?',
    'чел.',
    'Все взрослые или с вами будут дети?',
    'Ответьте на это сообщение. Например,',
    'взр.',
    'дет.',
    'млад.',
    'Все взрослые',
    'Сейчас подходящих туров нет.',
    'Сообщить в личном чате, когда появится подходящий тур?',
    'Уведомить меня',
    'Подходящие туры',
    'Открыть тур',
    'за всех',
    'за человека',
    'Наличие подтверждает организатор.',
    'Кнопка доступна автору запроса.',
    'Срок запроса истёк. Напишите в группу ещё раз.',
    'Получать уведомления о новых турах по этим условиям?',
    'Подписаться',
    'Подписка активна.',
    'Отписаться',
    'Подписка отключена.',
    'Новое предложение',
    'Поиск временно недоступен. Попробуйте позже.',
    'Бюджет за всех или за человека?',
    'Ответьте на сообщение в группе.',
    'Цену нужно уточнить',
    'Сначала отключите одну из текущих подписок.',
  ],
  en: [
    'Hello!',
    '📍 I couldn’t identify the destination.\n✍️ Reply with the city or country name, for example Phu Quoc or Vietnam.',
    'When would you like to depart? For example, 28.12.',
    'How many adults and children are travelling?',
    'travellers',
    'Are all travellers adults or are there children too?',
    'Reply to this message. For example,',
    'adult(s)',
    'child(ren)',
    'infant(s)',
    'All adults',
    'No matching tours right now.',
    'Would you like a private message when a matching tour appears?',
    'Notify me',
    'Matching tours',
    'View tour',
    'total',
    'per person',
    'The organiser confirms availability.',
    'Only the person who asked can use this button.',
    'This request has expired. Please ask again in the group.',
    'Get alerts for new tours matching this search?',
    'Subscribe',
    'Alerts enabled.',
    'Unsubscribe',
    'Alerts are off.',
    'New offer',
    'Search is temporarily unavailable. Please try again later.',
    'Is this budget total or per person?',
    'Reply to the message in the group.',
    'Check the price with the organiser',
    'Please unsubscribe from an existing alert first.',
  ],
};
function words(lang) {
  const [
    hello,
    where,
    when,
    howMany,
    people,
    all,
    example,
    adults,
    children,
    infants,
    allButton,
    none,
    ask,
    watch,
    found,
    open,
    total,
    each,
    availability,
    owner,
    expired,
    consent,
    subscribe,
    active,
    stop,
    stopped,
    newOffer,
    error,
    budget,
    reply,
    price,
    limit,
  ] = copy[lang] || copy.ru;
  return {
    hello,
    where,
    when,
    howMany,
    people,
    all,
    example,
    adults,
    children,
    infants,
    allButton,
    none,
    ask,
    watch,
    found,
    open,
    total,
    each,
    availability,
    owner,
    expired,
    consent,
    subscribe,
    active,
    stop,
    stopped,
    newOffer,
    error,
    budget,
    reply,
    price,
    limit,
  };
}
const fmt = (d) => d.split('-').reverse().join('.');
function summary(q) {
  const w = words(q.lang),
    p = q.party;
  const route = [label(q.origin, q.lang), label(q.destination, q.lang)].filter(Boolean).join(' → ');
  const dates = q.newYear ? 'Новый год ' + (Number(q.newYear.slice(0,4))+1) : q.windows.map(([a, b]) => (a === b ? fmt(a) : fmt(a) + '–' + fmt(b))).join(' / ');
  const people = !p
    ? ''
    : p.total
      ? p.total + ' ' + w.people
      : [
          p.adults + ' ' + (q.lang === 'en' ? (p.adults === 1 ? 'adult' : 'adults') : w.adults),
          p.children &&
            p.children + ' ' + (q.lang === 'en' ? (p.children === 1 ? 'child' : 'children') : w.children),
          p.infants && p.infants + ' ' + w.infants,
        ]
          .filter(Boolean)
          .join(' + ');
  return [
    route,
    dates,
    people,
    q.budget && q.budget + ' USD ' + (q.basis === 'total' ? w.total : q.basis ? w.each : ''),
  ]
    .filter(Boolean)
    .join(' · ');
}
function clarification(q) {
  const w = words(q.lang);
  if (q.destination == null) return w.where;
  if (!q.windows.length) return w.when;
  if (!q.party || q.party.total) {
    const n = q.party?.total || 2;
    if (q.lang === 'uzc')
      return (
        w.howMany +
        '\nШу хабарга, масалан, «' +
        n +
        ' катта»' +
        (n > 1 ? ' ёки «' + Math.ceil(n / 2) + '+' + Math.floor(n / 2) + '»' : '') +
        ' деб жавоб беринг.'
      );
    if (q.lang === 'uz')
      return (
        w.howMany +
        '\nShu xabarga, masalan, «' +
        n +
        ' katta»' +
        (n > 1 ? ' yoki «' + Math.ceil(n / 2) + '+' + Math.floor(n / 2) + '»' : '') +
        ' deb javob bering.'
      );
    if (q.lang === 'ru')
      return (
        w.howMany +
        '\nОтветьте на это сообщение, например «' +
        n +
        ' взр.»' +
        (n > 1 ? ' или «' + (n - 1) + '+1»' : '') +
        '.'
      );
    return (
      (q.party ? w.all : w.howMany) +
      '\n' +
      w.example +
      ' «' +
      n +
      ' ' +
      w.adults.replace(/\(s\)|\./g, '') +
      '»' +
      (n > 1 ? ' / «' + (n - 1) + '+1»' : '') +
      '.'
    );
  }
  if (q.budget && !q.basis) return w.budget;
}
async function find(q, search, today) {
  const p = q.party;
  if (clarification(q)) return [];
  const start = q.windows[0][0],
    end = q.windows.at(-1)[1];
  if (end < today) return [];
  const offers = await search({
    category: q.category,
    destination: aliases(q.destination),
    origin: q.origin == null ? [] : aliases(q.origin),
    start: start < today ? today : start,
    end,
    ...(q.budget ? { budget: q.budget, currency: 'USD', priceBasis: q.basis } : {}),
  });
  return offers.filter(
    (o) =>
      o.start >= today &&
      (!q.newYear || o.end > q.newYear) &&
      q.windows.some(([a, b]) => o.start >= a && o.start <= b) &&
      (o.adults ?? o.guests) === p.adults &&
      (o.children || 0) === p.children &&
      (o.infants || 0) === p.infants,
  );
}
function cards(q, offers, title) {
  const w = words(q.lang),
    buttons = [];
  const lines = offers.slice(0, 3).map((o, i) => {
    const n = i + 1;
    const amount =
      o.price > 0 &&
      ['person', 'total'].includes(o.priceBasis) &&
      /^(USD|EUR|UZS|RUB|KZT|AED)$/i.test(o.currency || '')
        ? o.price + ' ' + o.currency + ' ' + (o.priceBasis === 'person' ? w.each : w.total)
        : w.price;
    const route = [o.origin, o.destination]
      .map((v) => city(v, q.lang))
      .filter((x) => x && /^[\p{L}\p{M} \-ʼ’']{2,50}$/u.test(x))
      .join(' → ');
    buttons.push([
      { text: n + ' · ' + w.open, url: 'https://travella.uz/marketplace?opened=' + Number(o.id) },
    ]);
    return n + '. ' + [fmt(o.start), route, amount].filter(Boolean).join(' · ');
  });
  return { text: [title || w.found, summary(q), '', ...lines, '', w.availability].join('\n'), buttons };
}
module.exports = { words, summary, clarification, find, cards };
