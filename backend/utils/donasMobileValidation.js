const crypto=require('node:crypto');
const invalid=(message,status=400,code='invalid_input')=>Object.assign(new Error(message),{status,code});
function text(value,name,max,optional=false){if(typeof value!=='string'||value.length>max||(!optional&&!value.trim()))throw invalid(`Проверьте поле «${name}»`);return value.trim();}
function integer(value,name,min=0,max=10000000){if(!/^\d+$/.test(String(value))||!Number.isSafeInteger(Number(value))||Number(value)<min||Number(value)>max)throw invalid(`Проверьте поле «${name}»`);return Number(value);}
function id(value){if(!/^[1-9]\d{0,17}$/.test(String(value)))throw invalid('Некорректный идентификатор');return String(value);}
function uuid(value){if(typeof value!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))throw invalid('Некорректный номер запроса');return value.toLowerCase();}
function flag(value,name){if(typeof value!=='boolean')throw invalid(`Проверьте «${name}»`);return value;}
function phone(value,optional=false){const input=text(value,'Телефон',35,optional);if(optional&&!input)return '';let digits=input.replace(/\D/g,'');if(digits.length===9)digits='998'+digits;if(!/^\d{10,15}$/.test(digits))throw invalid('Введите телефон с кодом страны, например +998 90 123 45 67');return '+'+digits;}
function key(value){return text(value,'Вариант',80);}
function product(body){
  if(!body||!Array.isArray(body.options)||body.options.length>8)throw invalid('Допускается до 8 групп вариантов');
  const groupKeys=new Set();const options=body.options.map(g=>{
    if(!g||typeof g!=='object')throw invalid('Проверьте группу вариантов');
    const k=key(g.key);if(groupKeys.has(k))throw invalid('Группы вариантов должны различаться');groupKeys.add(k);
    if(!Array.isArray(g.choices)||!g.choices.length||g.choices.length>20)throw invalid('В группе требуется от 1 до 20 вариантов');
    const choiceKeys=new Set();const choices=g.choices.map(c=>{if(!c||typeof c!=='object')throw invalid('Проверьте вариант блюда');const ck=key(c.key);if(choiceKeys.has(ck))throw invalid('Варианты должны различаться');choiceKeys.add(ck);return{key:ck,label:text(c.label,'Название варианта',100),price_delta:integer(c.price_delta,'Доплата',0,1000000),is_available:flag(c.is_available,'Доступность варианта')};});
    if(g.required&&!choices.some(c=>c.is_available))throw invalid('В обязательной группе нужен доступный вариант');
    return{key:k,title:text(g.title,'Название группы',100),required:flag(g.required,'Обязательный выбор'),multiple:flag(g.multiple,'Несколько вариантов'),choices};
  });
  const image_url=text(body.image_url??'','Фото',2000,true);
  if(image_url&&!/^\/tikka\/[a-zA-Z0-9/_\-.]+$/.test(image_url)){let u;try{u=new URL(image_url);}catch{throw invalid('Фото должно быть ссылкой HTTPS');}if(u.protocol!=='https:'||u.username||u.password)throw invalid('Фото должно быть ссылкой HTTPS');}
  const result={title:text(body.title,'Название',160),description:text(body.description??'','Описание',1500,true),category:text(body.category,'Категория',80),portion:text(body.portion??'','Порция',100,true),image_url,allergens:text(body.allergens??'','Состав и аллергены',600,true),base_price:integer(body.base_price,'Цена'),options,is_published:flag(body.is_published,'Публикация'),is_available:flag(body.is_available,'Доступность'),sort_order:integer(body.sort_order??0,'Порядок',0,10000),internal_note:text(body.internal_note??'','Внутренняя заметка',1000,true)};
  if(result.is_published&&(!result.base_price||!result.description))throw invalid('Для публикации заполните цену и описание');
  return result;
}
function settings(body){
  if(!body||!Array.isArray(body.hours)||body.hours.length!==7)throw invalid('Укажите график на 7 дней');
  const hours=body.hours.map(h=>{if(!h||typeof h.open!=='string'||typeof h.close!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(h.open)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(h.close)||h.open>=h.close)throw invalid('Проверьте время открытия и закрытия');return{enabled:flag(h.enabled,'Рабочий день'),open:h.open,close:h.close};});
  const result={accepting_orders:flag(body.accepting_orders,'Приём заказов'),city:text(body.city,'Город',100),pickup_address:text(body.pickup_address??'','Адрес',500,true),pickup_phone:phone(body.pickup_phone??'',true),hours,prep_minutes:integer(body.prep_minutes,'Время приготовления',5,180),public_note:text(body.public_note??'','Сообщение покупателям',500,true)};
  if(result.accepting_orders&&(!result.pickup_address||!result.pickup_phone||!hours.some(h=>h.enabled)))throw invalid('До открытия приёма заказов укажите адрес, телефон и рабочие дни');
  return result;
}
function openNow(settings,now=new Date()){
  if(!settings.accepting_orders||!settings.pickup_address||!settings.pickup_phone||!Array.isArray(settings.hours)||settings.hours.length!==7)return false;
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tashkent',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now);
  const values=Object.fromEntries(parts.map(p=>[p.type,p.value]));const index=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].indexOf(values.weekday);const h=settings.hours[index];const time=`${values.hour}:${values.minute}`;
  return !!h?.enabled&&time>=h.open&&time<h.close;
}
function order(body){
  if(!body||!Array.isArray(body.items)||!body.items.length||body.items.length>30)throw invalid('В корзине должно быть от 1 до 30 позиций');
  const items=body.items.map(i=>{
    if(!i||!i.selected||typeof i.selected!=='object'||Array.isArray(i.selected)||Object.keys(i.selected).length>8)throw invalid('Проверьте варианты блюда');
    const selected=Object.create(null);for(const k of Object.keys(i.selected).sort()){const values=i.selected[k];if(!Array.isArray(values)||values.length>20||values.some(v=>typeof v!=='string'||v.length>80)||new Set(values).size!==values.length)throw invalid('Проверьте выбранные варианты');selected[key(k)]=[...values].sort();}
    return{product_id:id(i.product_id),product_revision:integer(i.product_revision,'Версия блюда',1,2147483647),quantity:integer(i.quantity,'Количество',1,20),selected};
  });
  if(items.reduce((sum,i)=>sum+i.quantity,0)>100)throw invalid('В одном заказе допускается до 100 порций');
  return{request_id:uuid(body.request_id),customer_name:text(body.customer_name,'Имя',100),customer_phone:phone(body.customer_phone),kitchen_note:text(body.kitchen_note??'','Комментарий для кухни',500,true),items};
}
function priceItem(product,item){
  if(!product.is_published||!product.is_available)throw invalid('Блюдо сейчас недоступно. Обновите корзину.',409,'menu_changed');
  if(product.revision!==item.product_revision)throw invalid('Меню обновилось. Проверьте корзину перед заказом.',409,'menu_changed');
  if(Object.keys(item.selected).some(k=>!product.options.some(g=>g.key===k)))throw invalid('Варианты блюда изменились. Обновите корзину.',409,'menu_changed');
  let unit_price=product.base_price;const selected_options=[];
  for(const group of product.options){const values=item.selected[group.key]||[];
    if(group.required&&!values.length||!group.multiple&&values.length>1)throw invalid(`Выберите «${group.title}»`);
    for(const value of values){const choice=group.choices.find(c=>c.key===value&&c.is_available);if(!choice)throw invalid('Выбранный вариант недоступен. Обновите корзину.',409,'menu_changed');unit_price+=choice.price_delta;selected_options.push({group:group.title,label:choice.label,price_delta:choice.price_delta});}
  }
  if(unit_price<=0||unit_price>10000000)throw invalid('Проверьте цену блюда',409,'menu_changed');
  return{product_id:String(product.id),product_revision:product.revision,title:product.title,selected_options,quantity:item.quantity,unit_price,line_total:unit_price*item.quantity};
}
const digest=value=>crypto.createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
const publicProduct=p=>({id:p.id,revision:p.revision,title:p.title,description:p.description,category:p.category,portion:p.portion,image_url:p.image_url,allergens:p.allergens,base_price:p.base_price,options:p.options,is_available:p.is_available});
module.exports={invalid,text,integer,id,uuid,phone,product,settings,openNow,order,priceItem,digest,publicProduct};
