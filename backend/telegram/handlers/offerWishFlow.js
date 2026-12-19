const {requests,today,wishAccounts}=require('../../services/offerWishes');
const types={refused_tour:'🏝 Тур',refused_hotel:'🏨 Отель',refused_flight:'✈️ Авиабилет'};
const date=d=>d.split('-').reverse().join('.');
function label(w){
 const p=w.prefs||w;
 return types[w.category]+' · '+(w.origin?w.origin+' → ':'')+(w.any||w.destination==='*'?'Любое направление':w.destination)+'\n📅 '+date(w.start)+' — '+date(w.end)+
 '\n'+[p.budget&&'До '+p.budget+' USD',p.guests&&'👤 '+p.guests,p.stars&&p.stars+'★+',p.meal,p.flex&&'±3 дня',p.drops&&'📉 Снижение цены'].filter(Boolean).join(' · ');
}
const btn=(text,key)=>({text,callback_data:'wish:'+key});
const back=[btn('← К подпискам','home')];
function dates(text){
 const parts=text.split(/\s*(?:—|–|-|\s+)\s*/);
 const iso=parts.map(d=>d.split('.').reverse().join('-'));
 if(parts.length>2||iso.some(d=>!/^\d{4}-\d\d-\d\d$/.test(d)||!Number.isFinite(Date.parse(d))||!new Date(d).toISOString().startsWith(d)))return;
 const [start,end=start]=iso;
 if(start>=today()&&end>=start&&Date.parse(end)<=Date.now()+366*86400000)return {start,end};
}
function createWishFlow(pool){
 return async (ctx,next)=>{
  if(ctx.chat?.type!=='private'||ctx.from?.id!==ctx.chat.id||ctx.from.is_bot)return next();
  const text=ctx.message?.text?.trim()||'',cb=ctx.callbackQuery?.data||'';
  const open=/^(?:🔔 Подписки на отказы|\/wishes(?:@\w+)?)$/i.test(text);
  ctx.session??={};
  const state=ctx.session.wish;
  if(!open&&!cb.startsWith('wish:')){
   if(!state?.step||state.step==="review")return next();
   if(cb||text.startsWith('/')||/^(?:\p{Extended_Pictographic}|меню$)/iu.test(text)){delete ctx.session.wish;return next()}
   if(!ctx.message)return next();
  }
  if(cb)await ctx.answerCbQuery().catch(()=>{});
  const show=(msg,...rows)=>ctx.reply(msg,{reply_markup:{inline_keyboard:rows}});
  const restart=()=>show('Эта кнопка устарела. Откройте подписки заново.',back);
  try{
   const rows=await wishAccounts(pool,ctx.from.id);
   const accounts=rows.filter(a=>rows.filter(b=>b.role===a.role).length===1);
   const preferred=open?ctx.session.role:(cb.startsWith('wish:role:')?cb.split(':')[2]:state?.role||ctx.session.wishRole);
   if(rows.length&&(!accounts.length||rows.filter(a=>a.role===preferred).length>1)){
    delete ctx.session.wish;
    return ctx.reply('⚠️ К этому Telegram привязано несколько профилей одной роли.\nОткройте «🆘 Поддержка», чтобы уточнить привязку.');
   }
   if(!accounts.length){
    delete ctx.session.wish;
    return ctx.reply('🔐 Не удалось подтвердить привязку Telegram.\nНажмите /start для проверки аккаунта. Если снова откроется меню, выберите «🆘 Поддержка».');
   }
   const [action,param,page]=open?['home']:cb.slice(5).split(':');
   const user=accounts.find(a=>a.role===(preferred||ctx.session.wishRole))||accounts[0];
   const provider=user.role==='provider';
   const reset=()=>{ctx.session.wishRole=user.role;return ctx.session.wish={...user}};
   if(['home','role'].includes(action)){
    reset();
    return show('🔔 Подписки на отказы · '+(provider?'поставщик':'клиент')+'\n\nСообщим здесь, когда появится подходящее предложение.',
     [btn('＋ Создать подписку','new')],[btn('📋 Мои подписки','list')],
     ...(provider?[[btn('📊 Что ищут','demand:0')]]:[]),
     ...(accounts.length>1?[[btn(provider?'Перейти к клиенту':'Перейти к поставщику','role:'+(provider?'client':'provider'))]]:[]));
   }
   if(action==='new'){
    reset();
    return show('🔎 Что ищете?',Object.entries(types).map(([k,v])=>btn(v,'type:'+k)),back);
   }
   if(action==='type'&&Object.hasOwn(types,param)){
    Object.assign(reset(),{category:param,step:'destination'});
    return show(types[param]+' · Куда хотите поехать?\nНапишите город или страну, например Фукуок.',[btn('🌍 Любое направление','anywhere')],back);
   }
   if(!state||state.role!==user.role||state.id!==user.id)return restart();
   const query=body=>requests(user,body);
   if(provider&&action==='suggest'){
    const w=(await query()).demand.find(w=>w.key===param);
    if(!w?.own.length)return restart();
    const n=Number(page)||0;
    return show(label(w)+'\nВыберите вашу опубликованную услугу.',...w.own.slice(n*5,n*5+5).map(o=>[btn('#'+o.id+' · '+date(o.date)+' · '+String(o.name||'').slice(0,30),'send:'+param+':'+o.id)]),...(w.own.length>(n+1)*5?[[btn('Ещё →','suggest:'+param+':'+(n+1))]]:[]),back);
   }
   if(provider&&action==='send'){
    await query({propose:param,service:page});
    return show('✅ Предложение отмечено в подборке. Повторные оповещения не отправляем.',back);
   }
   if(action==='list'||action==='demand'||action==='item'||action==='confirm'||action==='close'){
    reset();
    if(action==='demand'&&!provider)return restart();
    if(action==='close')await query({close:param});
    const {wishes,demand}=await query();
    if(action==='demand'){
     const p=Number(param)||0;
     const slice=demand.slice(p*5,p*5+5);
     const result=await show('📊 Что ищут · '+demand.length+'\n\n'+(slice.map((w,i)=>(i+1)+'. '+label(w)+'\nЗаявок · '+w.amount+' · Подходит услуг · '+w.supply).join('\n\n')||'Активных заявок пока нет.')+'\n\nОпубликуйте подходящий отказ. После одобрения сообщим авторам.',
     ...slice.flatMap((w,i)=>w.own.length?[[btn((i+1)+'. Предложить свой отказ','suggest:'+w.key)]]:[]),
     ...[ [p>0&&btn('←','demand:'+(p-1)+':page'),(p+1)*5<demand.length&&btn('→','demand:'+(p+1))].filter(Boolean) ].filter(r=>r.length),back);
     if(param==='0'&&!page&&ctx.callbackQuery?.id)await query({action:'board',key:'tg:'+ctx.callbackQuery.id}).catch(()=>{});
     return result;
    }
    if(action==='item'||action==='confirm'){
     const w=wishes.find(x=>String(x.id)===param);
     if(!w)return restart();
     if(action==='confirm')return show(label(w)+'\n\nОтключить уведомления и закрыть заявку на сайте и в боте?',[btn('Да, закрыть','close:'+param)],[btn('Оставить','item:'+param)]);
     const p=Number(page)||0;
     const nav=[p>0&&btn('←','item:'+param+':'+(p-1)),(p+1)*5<w.offers.length&&btn('→','item:'+param+':'+(p+1))].filter(Boolean);
     return show(label(w)+'\n\n'+(w.offers.length?'Совпадений · '+w.offers.length:'Пока совпадений нет. Сообщим, когда появятся.'),
      ...w.offers.slice(p*5,p*5+5).map(o=>[{text:(o.proposed?'⭐ ':'🌐 ')+date(o.date)+' · #'+o.id+(o.price?' · '+o.price+' '+o.currency:''),url:'https://travella.uz/marketplace?opened='+o.id+'&wish='+w.id}]),
      ...(nav.length?[nav]:[]),[btn('Отключить подписку','confirm:'+param)],[btn('← Мои подписки','list')]);
    }
    return show((action==='close'?'✅ Подписка закрыта.\n':'')+'📋 Активные подписки · '+wishes.length,
      ...wishes.map(w=>[btn(types[w.category]+' · '+(w.destination==='*'?'Любое направление':w.destination)+' · '+date(w.start)+' · '+w.offers.length,'item:'+w.id)]),[btn('＋ Создать','new')],back);
   }
   if(action==='save'&&state.step==='review'&&state.token===param){
    await query({...state,lang:'ru'});
    reset();
    return show('✅ Подписка активна до '+date(state.flex?new Date(Date.parse(state.end)+259200000).toISOString().slice(0,10):state.end)+' включительно. Проверяем текущие и новые предложения каждую минуту.',[btn('📋 Мои подписки','list')],back);
   }
   if(action==='filters'&&state.step==='review'){
    state.step='prefs';
    return show('⚙️ Введите условия через пробел\n\nЦена в объявлении до (USD) · всего туристов · минимум звёзд · питание\nПример: 3000 2 4 AI\nДля билета: 900 2\nПропуск: -\n\nЛимит сравниваем с ценой в карточке, в том числе за человека. Для сброса отправьте -.',back);
   }
   if(!cb&&state.step==='prefs'){
    const a=text.split(/\s+/).map(x=>x==='-'?'':x.toUpperCase());
    const [budget='',guests='',stars='',meal='']=a;
    const cfg={budget,guests,stars,meal};
    if(!text||a.length>(state.category==='refused_flight'?2:4)||!require('../../services/wishMatching').preferences(cfg))return show('⚠️ Пример: 3000 2 4 AI. Питание: RO, BB, HB, FB, AI, UAI. Пропуск: -',back);
    Object.assign(state,cfg);
   }else if(['flex','drops'].includes(action)&&state.step==='review'){
    state[action]=!state[action];
   }else if(action==='period'&&state.step==='dates'&&['7','30'].includes(param)){
    state.start=today();state.end=new Date(Date.parse(state.start)+(+param-1)*86400000).toISOString().slice(0,10);
   }else if(!cb&&state.step==='dates'){
    const range=dates(text);
    if(!range)return show('⚠️ Укажите одну дату или период в пределах года, начиная с сегодняшнего дня. Формат ДД.ММ.ГГГГ — ДД.ММ.ГГГГ.',back);
    Object.assign(state,range);
   }else if((!cb&&['destination','origin'].includes(state.step))||(action==='any'&&state.step==='origin')||(action==='anywhere'&&state.step==='destination')){
    if(!cb&&!/^[\p{L}][\p{L} '’ʻ‘-]{1,49}$/u.test(text))return show('Напишите только название города или страны, без цифр и контактов.',back);
    if(action==='anywhere')state.any=true;
    state[state.step]=cb?'':text;
    if(state.step==='destination'&&state.category!=='refused_hotel'){
     state.step='origin';return show('🛫 Напишите город вылета.',[btn('Любой город','any')],back);
    }
    state.step='dates';
    return show('📅 Когда '+(state.category==='refused_hotel'?'заезд':'вылет')+'?\nВыберите ближайшие 7 или 30 дней. Можно ввести одну дату или период в формате ДД.ММ.ГГГГ — ДД.ММ.ГГГГ.',
     [btn('7 дней','period:7'),btn('30 дней','period:30')],back);
   }else return restart();
   state.step='review';state.token=require('node:crypto').randomBytes(6).toString('hex');
   return show('Проверьте подписку\n\n'+label(state)+'\n\nПоставщики увидят условия без ваших контактов.',[btn('🔔 Подписаться','save:'+state.token)],[btn('⚙️ Цена и параметры','filters')],[btn((state.flex?'✅ ':'＋ ')+'±3 дня','flex'),btn((state.drops?'✅ ':'＋ ')+'Снижение цены','drops')],[btn('Изменить','new')],back);
  }catch(e){
   if(action==='send'||action==='suggest')return show('⚠️ Заявка или услуга недоступна. Обновите список.',[btn('Что ищут','demand:0')],back);
   return show(e.status===409?'Такая подписка уже есть или достигнут лимит в 10 заявок.':'⚠️ Не удалось выполнить действие. Проверьте подписки и попробуйте снова.',back);
  }
 };
}
module.exports={createWishFlow,dates};
