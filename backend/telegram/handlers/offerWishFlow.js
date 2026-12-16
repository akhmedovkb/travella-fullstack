const {requests,today}=require('../../services/offerWishes');
const types={refused_tour:'🏝 Тур',refused_hotel:'🏨 Отель',refused_flight:'✈️ Авиабилет'};
const date=d=>d.split('-').reverse().join('.');
const label=w=>types[w.category]+' · '+(w.origin?w.origin+' → ':'')+w.destination+'\n📅 '+date(w.start)+' — '+date(w.end);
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
   const {rows}=await pool.query("SELECT 'provider' AS role,id FROM providers WHERE telegram_refused_chat_id::text=$1 UNION ALL SELECT 'client',id FROM clients WHERE telegram_chat_id::text=$1",[String(ctx.from.id)]);
   const accounts=rows.filter(a=>rows.filter(b=>b.role===a.role).length===1);
   if(!accounts.length)return ctx.reply('🔐 Для подписок нужен привязанный аккаунт. Откройте /start или обратитесь в поддержку.');
   const [action,param,page]=open?['home']:cb.slice(5).split(':');
   const user=accounts.find(a=>a.role===(action==='role'?param:state?.role))||accounts[0];
   const provider=user.role==='provider';
   const reset=()=>ctx.session.wish={...user};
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
    return show(types[param]+' · Куда хотите поехать?\nНапишите город или страну, например Фукуок.',back);
   }
   if(!state||state.role!==user.role||state.id!==user.id)return restart();
   const query=body=>requests(user,body);
   if(action==='list'||action==='demand'||action==='item'||action==='confirm'||action==='close'){
    reset();
    if(action==='demand'&&!provider)return restart();
    if(action==='close')await query({close:param});
    const {wishes,demand}=await query();
    if(action==='demand'){
     const p=Number(param)||0;
     const slice=demand.slice(p*5,p*5+5);
     return show('📊 Что ищут · '+demand.length+'\n\n'+(slice.map(w=>label(w)+'\nЗаявок · '+w.amount).join('\n\n')||'Активных заявок пока нет.')+'\n\nОпубликуйте подходящий отказ. После одобрения сообщим авторам.',
     ...[ [p>0&&btn('←','demand:'+(p-1)),(p+1)*5<demand.length&&btn('→','demand:'+(p+1))].filter(Boolean) ].filter(r=>r.length),back);
    }
    if(action==='item'||action==='confirm'){
     const w=wishes.find(x=>String(x.id)===param);
     if(!w)return restart();
     if(action==='confirm')return show(label(w)+'\n\nОтключить уведомления и закрыть заявку на сайте и в боте?',[btn('Да, закрыть','close:'+param)],[btn('Оставить','item:'+param)]);
     const p=Number(page)||0;
     const nav=[p>0&&btn('←','item:'+param+':'+(p-1)),(p+1)*5<w.offers.length&&btn('→','item:'+param+':'+(p+1))].filter(Boolean);
     return show(label(w)+'\n\n'+(w.offers.length?'Совпадений · '+w.offers.length:'Пока совпадений нет. Сообщим, когда появятся.'),
      ...w.offers.slice(p*5,p*5+5).map(o=>[{text:'🌐 '+date(o.date)+' · #'+o.id,url:'https://travella.uz/marketplace?opened='+o.id}]),
      ...(nav.length?[nav]:[]),[btn('Отключить подписку','confirm:'+param)],[btn('← Мои подписки','list')]);
    }
    return show((action==='close'?'✅ Подписка закрыта.\n':'')+'📋 Активные подписки · '+wishes.length,
      ...wishes.map(w=>[btn(types[w.category]+' · '+w.destination+' · '+date(w.start)+' · '+w.offers.length,'item:'+w.id)]),[btn('＋ Создать','new')],back);
   }
   if(action==='save'&&state.step==='review'&&state.token===param){
    await query({category:state.category,destination:state.destination,origin:state.origin,start:state.start,end:state.end,lang:'ru'});
    reset();
    return show('✅ Подписка активна до '+date(state.end)+' включительно. Проверяем текущие и новые предложения каждую минуту.',[btn('📋 Мои подписки','list')],back);
   }
   if(action==='period'&&state.step==='dates'&&['7','30'].includes(param)){
    state.start=today();state.end=new Date(Date.parse(state.start)+(+param-1)*86400000).toISOString().slice(0,10);
   }else if(!cb&&state.step==='dates'){
    const range=dates(text);
    if(!range)return show('⚠️ Укажите одну дату или период в пределах года, начиная с сегодняшнего дня. Формат ДД.ММ.ГГГГ — ДД.ММ.ГГГГ.',back);
    Object.assign(state,range);
   }else if((!cb&&['destination','origin'].includes(state.step))||(action==='any'&&state.step==='origin')){
    if(!cb&&!/^[\p{L}][\p{L} '’ʻ‘-]{1,49}$/u.test(text))return show('Напишите только название города или страны, без цифр и контактов.',back);
    state[state.step]=cb?'':text;
    if(state.step==='destination'&&state.category!=='refused_hotel'){
     state.step='origin';return show('🛫 Напишите город вылета.',[btn('Любой город','any')],back);
    }
    state.step='dates';
    return show('📅 Когда '+(state.category==='refused_hotel'?'заезд':'вылет')+'?\nВыберите ближайшие 7 или 30 дней. Можно ввести одну дату или период в формате ДД.ММ.ГГГГ — ДД.ММ.ГГГГ.',
     [btn('7 дней','period:7'),btn('30 дней','period:30')],back);
   }else return restart();
   state.step='review';state.token=require('node:crypto').randomBytes(6).toString('hex');
   return show('Проверьте подписку\n\n'+label(state)+'\n\nПоставщики увидят направление и даты без ваших контактов.',[btn('🔔 Подписаться','save:'+state.token)],[btn('Изменить','new')],back);
  }catch(e){
   return show(e.status===409?'Такая подписка уже есть или достигнут лимит в 10 заявок.':'⚠️ Не удалось выполнить действие. Проверьте подписки и попробуйте снова.',back);
  }
 };
}
module.exports={createWishFlow,dates};
