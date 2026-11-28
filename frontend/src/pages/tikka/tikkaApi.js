const GUEST='tikka.guest.v1';
const STAFF='tikka.staff.v1';
export function read(key,fallback){try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}}
export function write(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{/* Private browsing may disable persistence. */}}
export function guestToken(){const value=read(GUEST,null);return value&&/^[a-zA-Z0-9_-]{43}$/.test(value.token)?value.token:'';}
export function staffToken(){if(sessionStorage.getItem('tikka.staff.signed-out'))return '';return localStorage.getItem(STAFF)||localStorage.getItem('providerToken')||localStorage.getItem('token')||'';}
export function saveStaffToken(token){localStorage.setItem(STAFF,token);sessionStorage.removeItem('tikka.staff.signed-out');}
export function logoutStaff(){localStorage.removeItem(STAFF);sessionStorage.setItem('tikka.staff.signed-out','1');}
export async function api(path,{method='GET',body,auth='',signal}={}){
  const response=await fetch('/api/tikka'+path,{method,headers:{Accept:'application/json',...(body!==undefined?{'Content-Type':'application/json'}:{}),...(auth?{Authorization:`Bearer ${auth}`}:{})},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',credentials:'same-origin',signal});
  let data;try{data=await response.json();}catch{throw new Error('Сервер временно недоступен. Попробуйте ещё раз.');}
  if(!response.ok)throw Object.assign(new Error(data.error||'Не удалось выполнить действие'),{status:response.status,code:data.code});
  return data;
}
export async function ensureGuest(){let token=guestToken();const stored=read(GUEST,null);if(token&&Date.parse(stored.expires_at)>Date.now()+60000)return token;const guest=await api('/guest-session',{method:'POST'});write(GUEST,guest);return guest.token;}
export const staffApi=(path,options={})=>api('/admin'+path,{...options,auth:staffToken()});
export const money=value=>Math.round(Number(value)||0).toLocaleString('ru-RU')+' сум';
export const labels={new:'Ждёт подтверждения',accepted:'Заказ принят',preparing:'Готовится',ready:'Можно забирать',completed:'Выдан',cancelled:'Отменён'};
export const shortDate=value=>new Date(value).toLocaleString('ru-RU',{timeZone:'Asia/Tashkent',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
export const orderNumber=value=>'№ '+String(value).padStart(4,'0');
export const CART='tikka.cart.v1';
export const PENDING='tikka.pending.v1';
export function pendingOrder(){try{const p=JSON.parse(sessionStorage.getItem(PENDING)||'null');return p&&Date.now()-p.at<86400000?p:null;}catch{return null;}}
export function clearPending(){sessionStorage.removeItem(PENDING);localStorage.removeItem('tikka.pending-id.v1');}
export function cartLine(product,line){
  if(!product)return{valid:false,error:'Блюдо больше не опубликовано',unit_price:0,selected_labels:[]};
  let price=product.base_price;const selected_labels=[];
  if(Object.keys(line.selected||{}).some(k=>!product.options.some(g=>g.key===k)))return{valid:false,error:'Варианты блюда изменились',unit_price:price,selected_labels};
  for(const g of product.options){const choices=line.selected?.[g.key]||[];if(g.required&&!choices.length||!g.multiple&&choices.length>1)return{valid:false,error:`Выберите ${g.title.toLowerCase()}`,unit_price:price,selected_labels};
    for(const key of choices){const c=g.choices.find(c=>c.key===key&&c.is_available);if(!c)return{valid:false,error:'Выбранный вариант больше недоступен',unit_price:price,selected_labels};price+=c.price_delta;selected_labels.push(c.label);}}
  return{valid:product.is_available,error:product.is_available?'':'Блюдо временно закончилось',unit_price:price,selected_labels};
}
