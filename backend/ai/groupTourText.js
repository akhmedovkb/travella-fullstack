// Local parser for unsolicited group text. Nothing from a group is sent to an LLM.
// Append new places without changing existing indices: saved alerts reference them.
const destinations = [
  [
    'Египет',
    'Миср',
    'Misr',
    'Egypt',
    /ег[ие]п[е]?т|егип|миср|eg[iy]p|egypt|misr/,
    'Шарм|Sharm|Хургад|Hurghada',
  ],
  ['Шарм-эль-Шейх', 'Шарм аш-Шайх', 'Sharm ash-Shayx', 'Sharm El Sheikh', /шарм|sharm/, 'Шарм|Sharm'],
  ['Хургада', 'Хургада', 'Xurgada', 'Hurghada', /хургад|hurghad|xurgad/, 'Хургад|Hurghad|Xurgad'],
  ['Дубай', 'Дубай', 'Dubay', 'Dubai', /дуба[ий]|dubai|dubay/],
  ['ОАЭ', 'БАА', 'BAA', 'UAE', /оаэ|эмират|^баа|^baa|^uae|emirates/, 'Dubai|Дубай|Abu Dhabi|Sharjah'],
  ['Анталья', 'Анталия', 'Antalya', 'Antalya', /антал|antal/, 'Антал|Antal'],
  ['Стамбул', 'Истанбул', 'Istanbul', 'Istanbul', /стамбул|истанбул|istanbul/],
  [
    'Турция',
    'Туркия',
    'Turkiya',
    'Turkey',
    /турци|турки|turki|turkey|türkiye/,
    'Антал|Стамбул|Istanbul|Antalya',
  ],
  ['Пхукет', 'Пхукет', 'Pxuket', 'Phuket', /пхукет|phuket|pxuket/],
  [
    'Таиланд',
    'Таиланд',
    'Tailand',
    'Thailand',
    /та[ий]ланд|tailand|thailand/,
    'Тайланд|Phuket|Пхукет|Pattaya',
  ],
  ['Фукуок', 'Фукуок', 'Fukuok', 'Phu Quoc', /фукуок|фукок|fukuok|phuquoc|^pqc$/, 'Фукуок|Phu Quoc|Phuquoc|Фукок|PQC'],
  [
    'Вьетнам',
    'Вьетнам',
    'Vyetnam',
    'Vietnam',
    /вь?етнам|vy?ietnam|vyetnam/,
    'Фукуок|Phu Quoc|Нячанг|Nha Trang',
  ],
  ['Хайнань', 'Хайнань', 'Xaynan', 'Hainan', /ха[йи]нан|хайнян|hainan|xaynan/, 'Хайнан|Санья|Sanya'],
  ['Мальдивы', 'Мальдив ороллари', 'Maldiv', 'Maldives', /маль?див|maldiv/, 'Мальдив|Maldiv'],
  ['Гоа', 'Гоа', 'Goa', 'Goa', /^гоа|^goa/],
  [
    'Индия',
    'Ҳиндистон',
    'Hindiston',
    'India',
    /инди[яию]|ҳиндистон|хиндистон|hindiston|india/,
    'Goa|Гоа|Дели|Delhi',
  ],
  ['Шри-Ланка', 'Шри-Ланка', 'Shri-Lanka', 'Sri Lanka', /ланк|lanka/, 'Шри Ланка'],
  ['Бали', 'Бали', 'Bali', 'Bali', /^бали|^bali/],
  ['Грузия', 'Грузия', 'Gruziya', 'Georgia', /груз[ия]|gruz|georgia/, 'Тбилиси|Батуми|Tbilisi|Batumi'],
  ['Баку', 'Боку', 'Boku', 'Baku', /баку|боку|baku|boku/],
  ['Доха', 'Доҳа', 'Doha', 'Doha', /до[хҳ]а|doha/],
  ['Самарканд', 'Самарқанд', 'Samarqand', 'Samarkand', /самар[кқ]анд|samar[kq]and/],
  ['Ташкент', 'Тошкент', 'Toshkent', 'Tashkent', /т[ао]шкент|t[ao]shkent/],
  ['Санья', 'Санья', 'Sanya', 'Sanya', /санья|sanya/],
  ['Нячанг', 'Нячанг', 'Nyachang', 'Nha Trang', /нячанг|nyachang|nhatrang/],
  ['Паттайя', 'Паттайя', 'Pattaya', 'Pattaya', /патта|pattaya/],
  [
    'Саудовская Аравия',
    'Саудия',
    'Saudiya',
    'Saudi Arabia',
    /сауд|saudi/,
    'Джидда|Мекка|Медина|Jeddah|Mecca|Medina',
  ],
  ['Вьентьян', 'Вьентьян', 'Vientiane', 'Vientiane', /вьентьян|vientiane/],
  ['Малайзия', 'Малайзия', 'Malayziya', 'Malaysia', /малайзи|malay[sz]i/, 'Куала|Kuala'],
  ['Китай', 'Хитой', 'Xitoy', 'China', /кита[йя]|хитой|xitoy|china/, 'Хайнан|Санья|Hainan|Sanya'],
  ['Маврикий', 'Маврикий', 'Mavrikiy', 'Mauritius', /маврики|mavriki|mauritius/],
  ['Абу-Даби', 'Абу-Даби', 'Abu-Dabi', 'Abu Dhabi', /даби|dhabi/],
  [
    'Азербайджан',
    'Озарбайжон',
    'Ozarbayjon',
    'Azerbaijan',
    /азербайдж|озарбайж|ozarbayj|azerbaij/,
    'Баку|Боку|Baku|Boku',
  ],
];
const languages = ['ru', 'uzc', 'uz', 'en'];
const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[’ʻ‘ʼ`']/g, '')
    .replace(/\s+/g, ' ')
    .trim();
function language(s, fallback = 'ru') {
  if (/қанча|канча|бормикан|топиб|беринг|эртага|(?:^| )кк(?: |$)|(?:миср|дубай|туркия|египет|вьетнам|шарм)(?:га|ка)/.test(s)) return 'uzc';
  if (/\b(?:qancha|nechpul|bering|topib|ertaga|mavjudmi|kk|(?:misr|dubay|dubai|turkiya|egypt|vetnam|sharm)ga)\b/.test(s)) return 'uz';
  if (/бо[рp]\s*м[иі]|кере|керак|кеча|сурайман/.test(s)) return 'uzc';
  if (/bo[rр]\s*mi|kerak|kere|qidir|izlay/.test(s)) return 'uz';
  if (
    /[қўҳғ]|бо[рp]\s*м[иі]|одам|киши|кера?к|йоки|(?:^| )еки |боши|бола|катта|неч[ат]|мисрга|нарх|турга/.test(
      s,
    )
  )
    return 'uzc';
  if (/bor\s*mi|odam|kishi|kera?k|yoki|bosh[i]|bola|katta|nech[at]|misrga|narx|qidir|ad[aо]mga/.test(s))
    return 'uz';
  if (/ищ[уе]|есть|нуж|чел|взр|дет|реб|кого|подбер|найти/.test(s)) return 'ru';
  if (
    /\b(any|need|tour[s]?|trip|flight|adults?|kids?|children|looking|people|available|package|for)\b/.test(s)
  )
    return 'en';
  return fallback;
}
const city = (value, lang) => {
  const i = places(norm(value)).destination;
  return i == null ? value : label(i, lang);
};
const label = (i, lang) => destinations[i]?.[languages.indexOf(lang)];
const aliases = (i) =>
  [
    ...new Set([...destinations[i].slice(0, 4), ...(destinations[i][5] || '').split('|')].filter(Boolean)),
  ].slice(0, 8);
function places(s) {
  let origin, destination;
  for (const word of s
    .replace('phu quoc', 'phuquoc')
    .replace('nha trang', 'nhatrang')
    .matchAll(/[\p{L}]+/gu)) {
    const i = destinations.findIndex((d) => d[4].test(word[0]));
    if (i < 0) continue;
    if (/(?:^|\s)(из|с|from)\s*$/.test(s.slice(0, word.index)) || /(дан|dan|ден)$/.test(word[0])) origin = i;
    else if (destination == null || i === 1 || i === 2) destination = i;
  }
  return { origin, destination };
}
const months = [
  'январ|yanvar|januar|jan',
  'феврал|fevral|feb',
  'март|mart|march|mar',
  'апрел|aprel|apr',
  'май|мая|may',
  'июн|iyun|jun',
  'июл|iyul|jul',
  'август|avgust|aug',
  'сентябр|sentabr|sentyabr|sep',
  'октябр|oktabr|oktyabr|oct',
  'ноябр|noyabr|nov',
  'декабр|dekabr|dec',
];
function dates(s, today) {
  const windows = [];
  const rel = s.match(/послезавтра|завтра|индинга|эртага|ertaga|indinga|day after tomorrow|tomorrow/);
  if (rel) {
    const d = new Date(Date.parse(today) + (/после|индин|indin|after/.test(rel[0]) ? 2 : 1) * 86400000)
      .toISOString()
      .slice(0, 10);
    windows.push([d, d]);
  }
  const add = (m, d, y, to = d, endMonth = m, explicitEndYear) => {
    const md = String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    if (!y && endMonth === m && m === +today.slice(5, 7) && to < +today.slice(8)) return;
    const year = y
      ? Number(y)
      : Number(today.slice(0, 4)) +
        Number(md < today.slice(5) && !((endMonth > m || (to > d && +today.slice(8) <= to)) && +today.slice(5, 7) === m));
    const endYear = explicitEndYear ? Number(explicitEndYear) : year + Number(endMonth < m);
    const start = year + '-' + md,
      end = endYear + '-' + String(endMonth).padStart(2, '0') + '-' + String(to).padStart(2, '0');
    if (
      !m ||
      m > 12 ||
      d < 1 ||
      to > 31 ||
      !endMonth ||
      endMonth > 12 ||
      to < 1 ||
      end < start ||
      end < today ||
      Date.parse(end) > Date.parse(today) + 367 * 86400000
    )
      return;
    if (![start, end].every((x) => Number.isFinite(Date.parse(x)) && new Date(x).toISOString().startsWith(x)))
      return;
    windows.push([start < today ? today : start, end]);
  };
  for (const a of s.matchAll(/(?<!\d)(\d{1,2})[./](\d{1,2})(?:[./](20\d\d))?(?!\d)(?:\s*[-–—]\s*(\d{1,2})[./](\d{1,2})(?:[./](20\d\d))?(?!\d))?/g)) {
    if (a[4]) add(+a[2], +a[1], a[3], +a[4], +a[5], a[6]);
    else add(+a[2], +a[1], a[3]);
  }
  for (const [i, p] of months.entries()) {
    const re = new RegExp('(?<![\\p{L}])(?:' + p + ')[\\p{L}]*', 'gu');
    for (const a of s.matchAll(re)) {
      const left = s.slice(0, a.index),
        right = s.slice(a.index + a[0].length);
      const day = left.match(/(?:^|[^\d])(\d{1,2})(?:\s*[-–—]\s*(\d{1,2}))?\s*[- ]?$/);
      const early =
        /^(?:\s+20\d\d)?\s+(?:бош|bosh)/.test(right) ||
        /(?:начал[аое]|первых числах|early|beginning of)\s*$/.test(left);
      const forward = right.match(/^\s+(\d{1,2})(?!\d)/);
      if (early) add(i + 1, 1, right.match(/^\s+(20\d\d)/)?.[1], 10);
      else if (day) add(i + 1, +day[1], right.match(/^\s+(20\d\d)/)?.[1], +(day[2] || day[1]));
      else if (forward && !/^\s+\d+\s*(?:одам|киши|odam|kishi|взр|чел|adult|people)/.test(right))
        add(i + 1, +forward[1], right.match(/^\s+\d{1,2},?\s+(20\d\d)/)?.[1]);
    }
  }
  return windows.sort((a, b) => a[0].localeCompare(b[0])).slice(0, 4);
}

function party(s) {
  s = s.replace(/(?:^|\s)(?:икки|ikki)(?=\s*(?:киши|одам|катта|kishi|odam|katta))/g, ' 2')
    .replace(/(?:^|\s)на\s+(\d{1,2})[- ]?[хx](?!\p{L})/gu, ' $1 чел');
  const combo = s.match(/(?:^|\s)(\d{1,2})\s*\+\s*(\d)(?:\s*\+\s*(\d))?(?!\d)/);
  if (combo) return { adults: +combo[1], children: +combo[2], infants: +combo[3] || 0 };
  const total =
    s.match(
      /(?:^|\D)(\d{1,2})\s*(?:та\s*|ta\s*)?(?:одам|киши|odam|kishi|чел|турист|people|pax|человек|мест)/,
    )?.[1] || (/на двоих|вдвоем/.test(s) ? 2 : /на троих/.test(s) ? 3 : /на четверых/.test(s) ? 4 : null);
  const adults = s.match(/(?:^|\D)(\d{1,2})\s*(?:та\s*|ta\s*)?(?:катта|katta|взр|adult|adt)/)?.[1];
  const children = s.match(/(\d{1,2})\s*(?:та\s*|ta\s*)?(?:бола|bola|дет|реб|child|kid|chd)/)?.[1];
  const infants = s.match(/(\d+)\s*(?:та\s*|ta\s*)?(?:чақалоқ|chaqaloq|млад|inf)/)?.[1];
  if (adults && (!/бола|bola|дет|реб|child|kid/.test(s) || children || /без дет|no kid|no child/.test(s)))
    return { adults: +adults, children: +children || 0, infants: +infants || 0 };
  return total ? { total: +total } : null;
}
// A short request may contain only a destination, date and party. Restrict the
// vocabulary of implicit requests so questions about a trip aren't mistaken for orders.
function compactRequest(s) {
  // A date, party and advertised price can look like a bare group request.
  if (/[$€₽]|(?:\d{3,})(?![\d./])/.test(s.replace(/[./]20\d\d(?!\d)/g, ''))) return false;
  const words = s.match(/[\p{L}]+/gu) || [];
  return words.every(word =>
    destinations.some(d => d[4].test(word)) ||
    monthWord.test(word) ||
    /^(?:на|в|во|из|с|до|по|от|или|и|а|есть|ли|кто|у|кого|что|какие|варианты?|цена|цены|сколько|стоит|нужно|нужны|тур[аыов]*|отказн[а-я]*|горящ[а-я]*|завтра|послезавтра|начале|двоих|троих|четверых|чел[а-я]*|взр[а-я]*|дет[а-я]*|реб[а-я]*|человек|пакс|pax|adt|chd|inf|х|x|та|ta|киши[а-я]*|kishi\w*|odam\w*|одам[а-я]*|катта|katta|бола|bola|икки|ikki|tur|turlar|йоки|ёки|еки|yoki|бошига|boshiga|эртага|ertaga|га|ga|учун|uchun|бор|bor|ми|mi|narx\w*|нарх[а-я]*|қанча|канча|qancha|вариант|variant|салом|salom|привет|коллеги|пожалуйста)$/u.test(word));
}
const monthWord = new RegExp('^(?:' + months.join('|') + ')[\\p{L}]*$', 'u');

function inspectRequest(text, today, previous) {
  const s = norm(text);
  if (!s || s.length > 550 || /^(\/|@)|https?:|t\.me\/|@\w+|(?:\d[ -]?){9,}/.test(s)) return;
  // Sales, general conversation and contact posts never enter either journal.
  if (/кому (?:еще )?(?:нуж|надо|интерес)|кимга (?:керак|кере)|kimga (?:kerak|kere)|предлаг[аю]|предложение дня|прода[юм]|продам|^в наличии|сотилади|sotiladi|mavjud(?!\s*mi)|есть в продаже|не нужен|не ищу|не надо|керак эмас|kerak emas|пишите|пиши в|мурожаат|murojaat|погод|об-?ҳаво|ob-?havo|кто (?:летит|был|едет)|впечатлен|отзыв|оплатил|купил|забронировал|состоялся/.test(s)) return;

  const tour = /(?:^|[^\p{L}])(?:отка[зс]н|otka[zs]n|тур(?:ы|а|ов|лар|га)?(?!\p{L})|tur(?:lar|ga)?(?!\p{L})|tours?\b|путев|put[yie]+v|package|саехат|сае[ҳх]ат|sayohat)/u.test(s);
  const place = places(s);
  const range = dates(s, today), pax = party(s);
  const lang = language(s, previous?.lang);
  const skip = reason => ({ reason, lang });
  const hasPlace = place.destination != null;
  const details = !!(range.length || pax);
  const question = s.includes('?');
  const seek = /бо[рp]\s*м[иі]|bo[rр]\s*mi|кера?к|кере|kera?k|kere|izlay|qidir|қидир|нархи|narxi|у кого|есть ли|ли есть|есть .*\?|ищ[ум]|ищем|нуж[неа]|подбер|поищ|посовет|looking for|\bneed\b|any .*tour|available\??|есть\?|есть$/.test(s);
  const colloquial = /(?:^|[^\p{L}])(?:дай(?:те)?|покажи(?:те)?|скинь(?:те)?|найди(?:те)?|подскажи(?:те)?|предложи(?:те)?|хочу|интересу[ею]т|ищется|поч[её]м|есть что|кто может|кк|бор[а-я]*ми|топиб|беринг|бормикан|қанча|канча|keremi|kk|bormi\w*|mavjudmi|topib|bering|qancha|nechpul)(?!\p{L})/u.test(s);
  const compact = hasPlace && compactRequest(s);
  const compactParty = pax && (range.length || /на (?:двоих|троих|четверых)|кишига|kishiga|одамга|odamga/.test(s));
  const request = seek || colloquial || (compact && (question || compactParty));
  const other = /отель|отел[ьяеи]|hotel|ме[ҳх]монхона|mehmonxona|билет|авиа|flight|ticket|chipta|чипта|visa|виза|попутчи|ҳамроҳ|hamroh|трансфер|transfer/.test(s);
  if (other) return (request || question) && (tour || hasPlace || previous) ? skip('other_service') : undefined;

  if (!previous) {
    const hint = /вариант|variant|отказ|otkaz|нарх|narx|пакет|пут[её]в|горящ|цен[аы]|почем|қанча|qancha/.test(s);
    const availability = /бо[рp]\s*м[иі]|bo[rр]\s*mi|керак|kerak|кер[еа]|kere|mavjudmi/.test(s) ||
      (compact && /есть|у кого/.test(s));
    const travel = tour || (details && /отказ(?:ы|а)? (?:в|на) /u.test(s)) || (hasPlace && (details || hint || availability));
    if (!request || !travel) {
      if ((tour || (hasPlace && (details || hint))) && (question || seek || colloquial))
        return skip('unclear_intent');
      if (hasPlace && question && compact) return skip('insufficient_context');
      return;
    }
  }
  if (previous && previous.budget && /за всех|за человека|total|per person|жами|jami|кишига|kishiga/.test(s))
    return { query: { ...previous, basis: /за всех|total|жами|jami/.test(s) ? 'total' : 'person' } };
  if (
    previous &&
    !pax &&
    !range.length &&
    place.destination == null &&
    !/^(?:все взрослые|ҳаммаси катта|хаммаси катта|hammasi katta|all adults)$/.test(s)
  )
    return;
  const q = { ...previous, lang, category: 'refused_tour' };
  if (place.destination != null) q.destination = place.destination;
  if (place.origin != null) q.origin = place.origin;
  if (range.length || !q.windows) q.windows = range;
  if (range.length) delete q.newYear;
  if (!range.length && /(?:^| )на новый год(?![а-я])/u.test(s) && !/\d{4}/.test(s)) {
    const year = Number(today.slice(0,4));
    q.newYear = year + '-12-31';
    q.windows = [[today, q.newYear]];
  }
  if (pax) q.party = pax;
  else if (q.party?.total && /все взрослые|[ҳх]аммаси катта|hammasi katta|all adults/.test(s))
    q.party = { adults: q.party.total, children: 0, infants: 0 };
  if (
    q.party &&
    (!Number.isInteger(q.party.total || q.party.adults) ||
      !(q.party.total || q.party.adults) ||
      Object.values(q.party).reduce((a, b) => a + b, 0) > 20)
  )
    delete q.party;
  const budget = s.match(/(\d{2,6})\s*(?:usd|\$|долл|dollar)/);
  if (budget) q.budget = +budget[1];
  if (q.budget && /per person|за человека|на человека|кишига|kishiga/.test(s)) q.basis = 'person';
  if (q.budget && /total|за всех|итого|жами|jami/.test(s)) q.basis = 'total';
  return { query: q };
}
function parse(text, today, previous) {
  return inspectRequest(text, today, previous)?.query;
}
const todayAt = (ms) => new Date(ms + 18000000).toISOString().slice(0, 10);
function destinationNames(text) {
  const name = norm(text).replace(/^(?:в|на|to) /u,'').replace(/[.!?]+$/u,'');
  if (!/^[\p{L}][\p{L} -]{1,58}$/u.test(name)) return [];
  const i = places(name).destination;
  return i == null ? [name] : aliases(i);
}
const knownDestination = name => places(norm(name)).destination != null;
module.exports = { knownDestination, destinationNames, parse, inspectRequest, city, label, aliases, todayAt, language };
