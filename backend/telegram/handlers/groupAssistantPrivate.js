const { createGroupAssistantFlow, addressed, stripAssistantName, formatOffers, offerButtons } = require('./groupAssistantFlow');
const { createGroupAssistantStore } = require('../../ai/groupAssistantStore');
const { createGroupAssistantHandoffs } = require('../../ai/groupAssistantHandoffs');
const { searchGroupOffers } = require('../../ai/groupAssistantSearch');
const {createGroupAssistantModel}=require('../../ai/groupAssistantModel');
const {groupCatalogueView,chronologicalOffers}=require('../../ai/groupAssistantCatalogue');
const { randomBytes } = require('node:crypto');
const { outcome } = require('../../services/telegramGroupIncoming');

function createPrivateGroupAssistant({ pool, env=process.env, store=createGroupAssistantStore(pool), handoffs=createGroupAssistantHandoffs(pool), search:searchSource=filters=>searchGroupOffers(pool,filters), now=Date.now, groupPreview=true, analytics=null, ...options }={}) {
  const search=async filters=>chronologicalOffers(await searchSource(filters));
  const automatic=options.autoTours && require('./groupTourAuto').createTourAuto({pool,store,search,now,inbox:options.tourInbox});
  const origins=new Map(),previewBusy=new Set(),catalogues=new Map(),catalogueBusy=new Set();
  const previewModel=options.model||createGroupAssistantModel({env});
  const groupId=id=>Number(id)>0 ? origins.get(String(id))?.origin?.groupId : id;
  const scopedStore={
    initialize:()=>store.initialize?.(), enabled:id=>groupId(id) ? store.enabled(groupId(id)) : false,
    reserve:id=>groupId(id) ? store.reserve(groupId(id)) : false,
    autoEnabled:id=>Number(id)<0 ? store.autoEnabled?.(id) : false,
    activate:(...args)=>store.activate(...args),setAuto:(...args)=>store.setAuto(...args),
  };
  const username=ctx=>ctx.botInfo?.username || env.TELEGRAM_CLIENT_BOT_USERNAME || 'OTKAZNYX_TUROV_UZB_BOT';
  const topic=ctx=>{const message=ctx.message||ctx.callbackQuery?.message;return message?.is_topic_message ? message.message_thread_id : null;};
  async function entryLink(ctx,question='',edit=false,reason='') {
    const token=await handoffs.create({ownerId:question ? ctx.from.id : null,groupId:ctx.chat.id,topicId:topic(ctx),title:ctx.chat.title,question});
    const text=reason||'🔎 Подбор — в личном чате\n\nВыберите условия и получите предложения в боте. Поделиться результатами с группой можно отдельной кнопкой.';
    const extra={reply_markup:{inline_keyboard:[[{text:'🔎 Подобрать в личном чате',url:`https://t.me/${username(ctx)}?start=pick_${token}`}]]}};
    if(edit&&ctx.editMessageText)return ctx.editMessageText(text,extra).catch(()=>{});
    return ctx.reply(text,{...extra,...(topic(ctx)?{message_thread_id:topic(ctx)}:{})});
  }
  const prompts = new Map();
  const { destinationNames, knownDestination } = require('../../ai/groupTourText');
  const { words } = require('../../ai/groupTourView');
  function remember(ctx, message, intent) {
    if (!message?.message_id) return;
    for (const [key, item] of prompts) if (item.expires <= now()) prompts.delete(key);
    if (prompts.size >= 1000) prompts.delete(prompts.keys().next().value);
    prompts.set([ctx.chat.id,topic(ctx),message.message_id].join(':'), {
      owner:ctx.from.id, intent, expires:now()+15*60000
    });
  }
  async function askPlace(ctx,intent) {
    const message = await ctx.reply(words(intent.language || 'ru').where, {
      reply_parameters:{message_id:ctx.message.message_id},
      ...(topic(ctx)?{message_thread_id:topic(ctx)}:{})
    });
    remember(ctx,message,intent);
    return message;
  }
  async function preview(ctx,question,corrected){
    const key=String(ctx.chat.id)+':'+ctx.from.id;
    if(previewBusy.has(key))return entryLink(ctx,question,false,'⏳ Предыдущий поиск ещё выполняется.\n\nЭтот запрос можно продолжить в личном чате.');
    previewBusy.add(key);
    try{
      if(!previewModel.ready())return await entryLink(ctx,question,false,'⏳ Поиск временно недоступен. Попробуйте позже в личном чате.');
      if(!await store.reserve(ctx.chat.id))return await entryLink(ctx,question,false,'⏳ Лимит поиска в группе на сегодня исчерпан. Попробуйте завтра.');
      const intent=corrected || await previewModel.interpret(question);
      if (['search','clarify'].includes(intent.kind) && intent.filters &&
          !intent.filters.anyDestination && !intent.filters.destination?.length &&
          (intent.filters.budget==null || (intent.filters.currency && intent.filters.priceBasis)))
        return askPlace(ctx,intent);
      if(intent.kind!=='search'||(!intent.filters?.destination?.length&&!intent.filters?.anyDestination))return await entryLink(ctx,question,false,'✏️ Нужно уточнить условия поиска.\n\nПродолжите в личном чате — запрос уже перенесён.');
      const offers=await search(intent.filters);
      if(!await store.enabled(ctx.chat.id))return;
      // Search first so destinations outside the dictionary can still return real offers.
      if (!offers.length && !intent.filters.anyDestination &&
          !intent.filters.destination.some(knownDestination)) return await askPlace(ctx,intent);
      const token=await handoffs.create({ownerId:ctx.from.id,groupId:ctx.chat.id,topicId:topic(ctx),title:ctx.chat.title,question,intent});
      const url=`https://t.me/${username(ctx)}?start=pick_${token}`;
      for(const [key,value] of catalogues)if(value.expires<=now())catalogues.delete(key);
      const listToken=randomBytes(8).toString('hex');
      const state={ownerId:ctx.from.id,groupId:ctx.chat.id,groupTitle:ctx.chat.title,destination:intent.filters.destination[0]||'Все направления',topicId:topic(ctx),filters:intent.filters,language:intent.language||'ru',url,expires:now()+15*60000,page:0,ids:chronologicalOffers(offers).map(o=>o.id)};
      let view=groupCatalogueView(offers,{...state,token:listToken,formatOffers});
      const retry = !offers.length && intent.filters.destination.length && !intent.filters.anyDestination;
      if (retry) {
        const hint = {ru:'📍 Проверьте направление. Если в названии ошибка, ответьте на это сообщение правильным названием города или страны. Например, Фукуок.',
          uz:'📍 Nomda xato bo‘lsa, shu xabarga shahar yoki mamlakat nomini yozib javob bering.',
          en:'📍 Check the spelling. Reply with the correct city or country to try again.'};
        view.text += '\n\n' + (hint[state.language] || hint.ru);
      }
      if(analytics){await analytics.record({...state,kind:'search',key:'search:'+ctx.chat.id+':'+ctx.message?.message_id}).catch(()=>{});view=await analytics.decorate(view,state);}
      const message=await ctx.reply(view.text,{...view.extra,...(topic(ctx)?{message_thread_id:topic(ctx)}:{})});
      if(retry) remember(ctx,message,intent);
      if(message?.message_id){state.messageId=message.message_id;if(catalogues.size>=1000)catalogues.delete(catalogues.keys().next().value);catalogues.set(listToken,state);}
      return message;
    }catch{return await entryLink(ctx,question,false,'⚠️ Не удалось выполнить поиск.\n\nПовторите запрос или продолжите в личном чате.');}finally{previewBusy.delete(key);}
  }
  async function cataloguePage(ctx,data){
    const match=data.match(/^grp_list:(\d{1,6}):([a-f0-9]{16})$/);
    const state=match&&catalogues.get(match[2]);
    if(!state||state.expires<=now())return ctx.answerCbQuery('⏳ Список устарел. Отправьте запрос боту ещё раз.').catch(()=>{});
    if(state.ownerId!==ctx.from.id||state.groupId!==ctx.chat.id||state.messageId!==ctx.callbackQuery.message?.message_id||state.topicId!==topic(ctx))return ctx.answerCbQuery('Листать этот список может автор запроса. Для своего поиска обратитесь к боту.').catch(()=>{});
    if(catalogueBusy.has(match[2]))return ctx.answerCbQuery('⏳ Обновляю список.').catch(()=>{});
    if(!await store.enabled(ctx.chat.id))return ctx.answerCbQuery('Помощник выключен.').catch(()=>{});
    catalogueBusy.add(match[2]);
    try{
      await ctx.answerCbQuery().catch(()=>{});
      const fresh=(await search(state.filters)).filter(o=>state.ids.includes(o.id));
      let view=groupCatalogueView(fresh,{...state,page:Number(match[1]),token:match[2],formatOffers});
      if(view.page===state.page)return;
      if(analytics)view=await analytics.decorate(view,state);
      await ctx.editMessageText(view.text,view.extra);
      state.page=view.page;
      if(analytics)await analytics.record({...state,kind:'page',key:'page:'+ctx.callbackQuery.id}).catch(()=>{});
      state.expires=now()+15*60000;
    }catch(error){if(!String(error.message).includes('message is not modified'))await ctx.reply('⚠️ Не удалось обновить список. Нажмите стрелку ещё раз.',{...(topic(ctx)?{message_thread_id:topic(ctx)}:{})});}
    finally{catalogueBusy.delete(match[2]);}
  }
  async function member(ctx,origin,publish=false) {
    const value=await ctx.telegram.getChatMember(origin.groupId,ctx.from.id);
    if(['creator','administrator'].includes(value?.status))return true;
    if(value?.status==='restricted')return value.is_member===true&&(!publish||value.can_send_messages===true);
    if(value?.status!=='member')return false;
    if(publish&&ctx.telegram.getChat){const chat=await ctx.telegram.getChat(origin.groupId);if(chat.permissions?.can_send_messages===false)return false;}
    return true;
  }
  async function share(ctx,state) {
    const origin=state.origin;
    if(!origin || !state.results?.ids?.length)throw new Error('NO_SHARE_RESULTS');
    if(!await store.enabled(origin.groupId)||!await member(ctx,origin,true))return {sent:false,text:'Не удалось подтвердить доступ к исходной группе. Ничего не опубликовано.'};
    const latest=(await search(state.results.filters)).filter(offer=>state.results.ids.includes(offer.id)).slice(0,5);
    if(!latest.length)return {sent:false,text:'Эти предложения уже не соответствуют поиску. Ничего не опубликовано — обновите подбор.'};
    const token=await handoffs.create({groupId:origin.groupId,topicId:origin.topicId,title:origin.title});
    const extra=offerButtons(latest,state.results.language);
    extra.reply_markup=extra.reply_markup||{inline_keyboard:[]};
    extra.reply_markup.inline_keyboard.push([{text:'🔎 Подобрать для себя',url:`https://t.me/${username(ctx)}?start=pick_${token}`}]);
    const message=await ctx.telegram.sendMessage(origin.groupId,formatOffers(latest,state.results.language),{
      ...extra,disable_web_page_preview:true,...(origin.topicId?{message_thread_id:origin.topicId}:{}),
    });
    if(!message?.message_id)throw new Error('SHARE_DELIVERY_UNCONFIRMED');
    return {sent:true,text:'✅ Подбор опубликован в исходной группе.'};
  }
  const core=createGroupAssistantFlow({pool,env,...options,now,store:scopedStore,search,handoffs,onShare:share});
  const menu=/^(главное меню|мои услуги|мой профиль|профиль|корзина|бронирования|заявки|мои отзывы|обучение|поддержка|настройки|найти услугу|подписки на отказы)$/;
  const middleware=async(ctx,next)=>{
    const type=ctx.chat?.type;
    if(['group','supergroup'].includes(type)){
      if(!ctx.from||ctx.from.is_bot||ctx.message?.sender_chat)return;
      const data=String(ctx.callbackQuery?.data||'');
      if(ctx.callbackQuery){
        if(data.startsWith('grp_list:'))return cataloguePage(ctx,data);
        await ctx.answerCbQuery('Подбор теперь в личном чате с ботом.').catch(()=>{});
        if(data.startsWith('grp_ai:')&&await store.enabled(ctx.chat.id))return entryLink(ctx,'',true);
        return;
      }
      const command=String(ctx.message?.text||'').match(/^\/(travella_on|travella_off|travella_auto_on|travella_auto_off)(?:@[a-z0-9_]+)?(?:\s|$)/i);
      if(command&&addressed(ctx))return core(ctx,next);
      const parent=ctx.message?.reply_to_message;
      if (groupPreview && parent?.from?.id===ctx.botInfo?.id && parent?.message_id && ctx.message.text) {
        const key=[ctx.chat.id,topic(ctx),parent.message_id].join(':');
        const pending=prompts.get(key);
        if (pending && pending.expires>now()) {
          if (pending.owner!==ctx.from.id || ctx.message.forward_origin || ctx.message.via_bot) return;
          if (!await store.enabled(ctx.chat.id)) return;
          const destination=destinationNames(ctx.message.text);
          if (!destination.length) return askPlace(ctx,pending.intent);
          const intent={...pending.intent,kind:'search',clarification:'',filters:{
            ...pending.intent.filters,destination,anyDestination:false
          }};
          return preview(ctx,ctx.message.text,intent);
        }
      }
      if(automatic && (!addressed(ctx)||ctx.message?.reply_to_message?.from?.id===ctx.botInfo?.id)){
        try{if(await automatic.group(ctx))return;}catch{outcome(ctx,'handler_error','error');console.warn('[group-tour] automatic response unavailable');return;}
        if(!addressed(ctx))return;
      }
      if(addressed(ctx)){
        outcome(ctx,'addressed');
        if(!await store.enabled(ctx.chat.id))return ctx.reply('Помощник выключен. Администратор может включить его командой /travella_on.');
        const text=stripAssistantName(ctx.message?.text).replace(/^\/(ask|travella_help)(?:@[a-z0-9_]+)?\s*/i,'').replace(new RegExp(`@${username(ctx)}\\b`,'gi'),'').trim();
        return groupPreview&&text?preview(ctx,text):entryLink(ctx,text);
      }
      return core(ctx,next); // Only local auto detection; invitations are deep links.
    }
    if(type!=='private'||String(ctx.chat.id)!==String(ctx.from?.id))return next();
    if(automatic && await automatic.direct(ctx))return;
    const id=String(ctx.from.id),text=String(ctx.message?.text||''),data=String(ctx.callbackQuery?.data||'');
    for(const [key,value] of origins)if(value.expires<=now())origins.delete(key);
    const pick=text.match(/^\/start(?:@[a-z0-9_]+)?\s+pick_([a-f0-9]{48})\s*$/i);
    if(pick){
      try{
        const origin=await handoffs.get(pick[1],ctx.from.id);
        if(!origin||!await store.enabled(origin.groupId)||!await member(ctx,origin))return ctx.reply('Ссылка недоступна или предназначена автору запроса. Откройте новую кнопку подбора в группе.');
        if(origins.size>=1000&&!origins.has(id))return ctx.reply('Сейчас много запросов. Попробуйте позже.');
        const entry={origin,expires:now()+15*60000,revision:randomBytes(6).toString('hex')};origins.set(id,entry);
        if(analytics)await analytics.privateStarted(pick[1],ctx.update?.update_id||randomBytes(16).toString('hex')).catch(()=>{});
        ctx.__travellaAssistantPrivate={origin,isCurrent:()=>origins.get(id)===entry,onClose:()=>{if(origins.get(id)===entry)origins.delete(id);}};
        return await core.openPrivate(ctx,origin.question||'',origin.intent);
      }catch{return ctx.reply('Не удалось открыть подбор. Попробуйте ещё раз кнопкой из группы.');}
    }
    const normalized=text.replace(/[^\p{L}\p{N}\s]/gu,'').trim().toLowerCase();
    if((/^\/(?!ask(?:\s|@|$)|travella_help(?:\s|@|$))/.test(text))||menu.test(normalized)||(data&&!data.startsWith('grp_ai:'))||(!ctx.message?.text&&!data)){
      origins.delete(id);return next();
    }
    const entry=origins.get(id);
    if(!entry){
      if(data.startsWith('grp_ai:'))return ctx.answerCbQuery('Откройте подбор кнопкой из группы заново.').catch(()=>{});
      if(/^\/ask(?:\s|@|$)/i.test(text))return ctx.reply('Начните подбор кнопкой в группе — все дальнейшие шаги и результаты будут здесь.');
      return next();
    }
    entry.expires=now()+15*60000;
    ctx.__travellaAssistantPrivate={origin:entry.origin,isCurrent:()=>origins.get(id)===entry,onClose:()=>{if(origins.get(id)===entry)origins.delete(id);}};
    return core(ctx,next);
  };
  middleware.initialize=async()=>{await handoffs.initialize?.();await core.initialize();if(automatic)await automatic.initialize();};
  if(automatic)middleware.checkAlerts=automatic.tick;
  return middleware;
}
module.exports={createPrivateGroupAssistant};
