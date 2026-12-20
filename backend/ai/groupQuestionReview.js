const { language } = require('./groupTourText');

// Review only. Never require a destination or tour vocabulary, and never use
// these deliberately broader signals as permission to send a group reply.
const ru = /(?:^|[^\p{L}])(?:кто|кого|кому|откуда|куда|где|когда|как|како(?:й|е|го|му)|какая|какую|какие|чей|чем|что|почем|сколько|почему|зачем|можно|есть ли|есть места|будет ли|бывает ли|подскажите|подскажи|ищу|ищем|нуж(?:ен|ны|но|на)|надо|скиньте|посоветуйте|помогите|хочу|хотим|дайте|интересует)(?!\p{L})/u;
const uz = /\b(?:kim(?:da|ga|dan|lar)?|qayer\w*|qachon\w*|qanaqa|qanday|qaysi|qancha\w*|necha\w*|nechpul|nechta|nima\w*|narx\w*|bormi\w*|bor\s+mi|kerak\w*|kere|kk|izlay\w*|qidir\w*|bering\w*|mumkinmi|boladimi|\w{3,}mi)\b/i;
const uzc = /(?:^|[^\p{L}])(?:ким(?:да|га|дан|лар)?|[қк]аер\p{L}*|[қк]ачон\p{L}*|[қк]андай|[қк]айси|[қк]анча\p{L}*|неча\p{L}*|нечпул|нечта|нима\p{L}*|нарх\p{L}*|борми\p{L}*|бор\s+ми|керак\p{L}*|кере|кк|излаяп\p{L}*|[қк]идир\p{L}*|беринг\p{L}*|мумкинми|б[ўу]ладими)(?!\p{L})/u;
const en = /\b(?:who|what|when|which|where|how|why|does|anyone|anybody|any|looking for|can (?:i|we|you)|need)\b/;
const shorthand = /(?:^|\D)\d{1,2}\s*\+\s*\d(?!\d)|\d+\s*(?:взр|чел|пакс|чд|катта|киши|одам|pax|adt|chd|kish[iı]|katta|odam)|(?:^|\s)(?:[0-2]?\d|3[01])[./](?:0?[1-9]|1[012])(?=\s|$)/;
const promo = /(?:^|\s)(?:продаю|продам|продаем|предлагаю|предлагаем|кому (?:еще )?(?:нуж|надо|интерес)|сотилади|sotiladi|кимга керак|kimga kerak|акция!|пишите в личку|бронируйте|book now)/;

function reviewQuestion(text) {
  const s = String(text || '').toLowerCase().replace(/ё/g,'е').replace(/[’ʻ‘ʼ'`]/g,'')
    .replace(/(?:https?:\/\/|www\.|t\.me\/)\S+/g,' ').replace(/\s+/g,' ').trim();
  if (!s || promo.test(s) || !/[\p{L}\d]/u.test(s)) return;
  const hint = uzc.test(s) ? 'uzc' : uz.test(s) ? 'uz' : ru.test(s) ? 'ru' : en.test(s) ? 'en' : null;
  const question = /[?？؟❓❔⁇⁈⁉]/u.test(s);
  if (!question && /^(?:спасибо|рахмат|раҳмат|rahmat|thanks)(?!\p{L})/u.test(s)) return;
  if (!question && !hint) {
    if (!shorthand.test(s) || /[$€₽]|\b(?:usd|eur|uzs)\b|\d+\s*(?:сум|долл)/.test(s)) return;
  }
  const fallback = hint || (/[а-я]/.test(s) ? 'ru' : 'und');
  return { reason: 'unrecognized', lang: language(s, fallback) };
}

module.exports = { reviewQuestion };
