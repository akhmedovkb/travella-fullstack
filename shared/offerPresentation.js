import ui from './publicUi.json' with {type:'json'};
export const offerCopy=lang=>ui[lang]||ui.ru;
const transferAliases = {
 included: 'included', yes: 'included', true: 'included', 1: 'included',
 'включено': 'included', 'включён': 'included', 'включен': 'included', 'да': 'included',
 none: 'notIncluded', excluded: 'notIncluded', not_included: 'notIncluded', no: 'notIncluded', false: 'notIncluded', 0: 'notIncluded',
 'нет': 'notIncluded', 'не включено': 'notIncluded', 'не включён': 'notIncluded',
 private: 'individual', individual: 'individual', private_transfer: 'individual', individual_transfer: 'individual',
 group: 'group', shared: 'group', group_transfer: 'group', shared_transfer: 'group',
 on_request: 'onRequest', upon_request: 'onRequest', on_demand: 'onRequest', 'по запросу': 'onRequest',
};
export function transferStatus(value){
 const normalized=String(value ?? '').trim().toLowerCase().replace(/[\s-]+/g,'_');
 const raw=String(value ?? '').trim().toLowerCase();
 if(Object.hasOwn(transferAliases,raw)) return transferAliases[raw];
 return Object.hasOwn(transferAliases,normalized) ? transferAliases[normalized] : null;
}
export function displayValue(value,lang='ru',kind=''){
 lang=lang.toLowerCase().split('-')[0];
 if (!Object.hasOwn(ui,lang)) lang='ru';
 const raw=String(value ?? '').trim(),key=raw.toLowerCase(),c=offerCopy(lang);
 if(kind==='transfer'){
  const status=transferStatus(value);
  return status==='included' ? c.includedShort : status ? c[status] : raw;
 }
 if(kind==='duration')return Object.hasOwn(c.transportDuration,key)?c.transportDuration[key]:raw;
 if(kind==='format'){
  const status=transferStatus(raw);
  return ['individual','group'].includes(status) ? c[status] : raw;
 }
 const meals={BB:['Завтраки','Nonushta','Breakfast'],HB:['Завтрак и ужин','Nonushta va kechki ovqat','Breakfast and dinner'],FB:['Полный пансион','To‘liq pansion','Full board'],AI:['Всё включено','Barchasi kiritilgan','All inclusive'],UAI:['Ультра всё включено','Ultra barchasi kiritilgan','Ultra all inclusive'],RO:['Без питания','Ovqatlanishsiz','Room only']};
 if(kind==='food'&&meals[raw.toUpperCase()])return raw.toUpperCase()+' · '+meals[raw.toUpperCase()][['ru','uz','en'].indexOf(lang)];
 const rooms={SGL:['Одноместное','Bir kishilik','Single'],DBL:['Двухместное','Ikki kishilik','Double'],TWN:['Две отдельные кровати','Ikkita alohida karavot','Twin'],TRPL:['Трёхместное','Uch kishilik','Triple'],QDPL:['Четырёхместное','To‘rt kishilik','Quadruple']};
 if(kind==='accommodation'){
  const upper=raw.toUpperCase();
  const aliases={SINGLE:'SGL',DOUBLE:'DBL',TWIN:'TWN',TRIPLE:'TRPL',TPL:'TRPL',QUAD:'QDPL',QUADRUPLE:'QDPL'};
  const code=Object.hasOwn(aliases,upper)?aliases[upper]:upper;
  if(Object.hasOwn(rooms,code))return code+' · '+rooms[code][['ru','uz','en'].indexOf(lang)];
 }
 const codes={ru:'ru',russian:'ru',русский:'ru',uz:'uz',uzbek:'uz',"o‘zbekcha":'uz',en:'en',english:'en',английский:'en'};
 if(kind==='languages')return raw.split(/[,;]+/).map(v=>{const code=codes[v.trim().toLowerCase()];if(!code)return v.trim();return ({ru:{ru:'Русский',uz:'Узбекский',en:'Английский'},uz:{ru:'Ruscha',uz:'O‘zbekcha',en:'Inglizcha'},en:{ru:'Russian',uz:'Uzbek',en:'English'}})[lang]?.[code]||v.trim();}).join(', ');
 return raw;
}
export function stayNights(item){const a=Date.parse(item.start),b=Date.parse(item.end),n=(b-a)/86400000;return item.category!=='refused_flight'&&Number.isInteger(n)&&n>0?n:null;}
export function money(value,currency,lang='ru'){return new Intl.NumberFormat({ru:'ru-RU',uz:'uz-UZ',en:'en-GB'}[lang],{maximumFractionDigits:2}).format(value)+' '+currency;}
export function expiryText(value,lang='ru'){
 if(!value||!Number.isFinite(Date.parse(value)))return '';
 if(lang==='uz'){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tashkent',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value));
  const part=type=>parts.find(p=>p.type===type)?.value;
  return `${part('day')}.${part('month')}.${part('year')}, ${part('hour')}:${part('minute')} · ${offerCopy(lang).tashkent}`;
 }
 return new Intl.DateTimeFormat(lang==='en'?'en-GB':'ru-RU',{timeZone:'Asia/Tashkent',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(value))+' · '+offerCopy(lang).tashkent;
}
export const destinationPages={
 'phu-quoc':{tokens:['phu quoc','фукуок','pqc'],names:{ru:'Фукуок',uz:'Fukuok',en:'Phu Quoc'}},
 'phuket':{tokens:['phuket','пхукет','hkt'],names:{ru:'Пхукет',uz:'Pxuket',en:'Phuket'}},
 'dubai':{tokens:['dubai','дубай','дубаи','dxb'],names:{ru:'Дубай',uz:'Dubay',en:'Dubai'}},
 'maldives':{tokens:['maldives','мальдив','малдив','мале','male','mle'],names:{ru:'Мальдивы',uz:'Maldiv orollari',en:'Maldives'}}
};
export const destinationKey=item=>Object.keys(destinationPages).find(key=>destinationPages[key].tokens.some(token=>[item.destination,item.country].filter(Boolean).join(' ').toLowerCase().includes(token)));
export function destinationContent(key,lang='ru'){
 const name=destinationPages[key]?.names[lang];if(!name)return null;
 return {name,title:({ru:'Туры и предложения: ',uz:'Turlar va takliflar: ',en:'Tours and offers: '})[lang]+name,
 intro:({ru:'Опубликованные предложения поставщиков Travella. Сравните даты, состав туристов, питание и цену. Перед оплатой подтвердите наличие и условия переоформления.',uz:'Travella ta’minotchilarining e’lon qilingan takliflari. Sanalar, sayyohlar tarkibi, ovqatlanish va narxlarni taqqoslang. To‘lovdan oldin mavjudlik va qayta rasmiylashtirish shartlarini tasdiqlang.',en:'Published offers from Travella suppliers. Compare dates, travellers, meals and prices. Confirm availability and transfer conditions before payment.'})[lang],
 faq:lang==='ru'?[['Что входит в цену?','Состав пакета зависит от предложения. Проверьте проживание, питание, перелёт, трансфер и обязательные доплаты в карточке.'],['Можно ли поменять туристов?','Возможность и стоимость переоформления подтверждает поставщик до оплаты.'],['Что делать, если подходящих дат нет?','Откройте все предложения и измените направление или даты поиска.']]:lang==='uz'?[['Narxga nimalar kiradi?','Paket tarkibi taklifga bog‘liq. Kartada yashash, ovqatlanish, parvoz, transfer va majburiy qo‘shimcha to‘lovlarni tekshiring.'],['Sayyohni almashtirish mumkinmi?','Qayta rasmiylashtirish imkoniyati va narxini to‘lovdan oldin ta’minotchi tasdiqlaydi.'],['Mos sanalar bo‘lmasa-chi?','Barcha takliflarni oching va yo‘nalish yoki qidiruv sanalarini o‘zgartiring.']]:[['What does the price include?','The package depends on the offer. Check accommodation, meals, flights, transfers and mandatory supplements on the offer page.'],['Can travellers be changed?','The supplier must confirm whether transfer is possible and its cost before payment.'],['What if the dates do not suit me?','Browse all offers and change the destination or travel dates.']]};
}
export function relatedOffers(item,items){const key=destinationKey(item);return items.filter(s=>s.id!==item.id&&s.category===item.category&&(key?destinationKey(s)===key:s.destination&&s.destination===item.destination)).sort((a,b)=>String(a.start||'').localeCompare(String(b.start||''))||a.id-b.id).slice(0,3);}
export function supplementLines(item,lang='ru'){
 const c=offerCopy(lang),units={ru:{person:'за человека',room:'за номер',total:'за всё предложение'},uz:{person:'kishi uchun',room:'xona uchun',total:'butun taklif uchun'},en:{person:'per person',room:'per room',total:'for the whole offer'}}[lang];
 const lines=(item.surcharges||[]).map(f=>[f.name,[money(f.amount,f.currency,lang),units[f.basis],f.period==='night'?({ru:'за ночь',uz:'bir kecha uchun',en:'per night'})[lang]:c.once,f.required?c.required:c.optional].filter(Boolean).join(' · ')]);
 if(item.gala){const g=item.gala;lines.push([c.gala,[g.status==='included'?c.included:g.status==='mandatory'?c.required:c.optional,g.adultPrice?money(g.adultPrice,g.currency,lang)+' · '+({ru:'за взрослого',uz:'katta kishi uchun',en:'per adult'})[lang]:'',g.date].filter(Boolean).join(' · ')]);}
 return lines;
}

export function travellersText(item,lang='ru'){
 const plural=(n,forms)=>forms[new Intl.PluralRules(lang).select(n)]||forms.other;
 const labels=lang==='ru'?[{one:'взрослый',other:'взрослых'},{one:'ребёнок',few:'ребёнка',other:'детей'}]:lang==='uz'?[{other:'katta kishi'},{other:'bola'}]:[{one:'adult',other:'adults'},{one:'child',other:'children'}];
 return item.adults?item.adults+' '+plural(item.adults,labels[0])+(item.children?' · '+item.children+' '+plural(item.children,labels[1]):''):'';
}
