import {createContext,useContext,useEffect,useRef,useState} from 'react';
import {Link,NavLink,Outlet,useLocation} from 'react-router-dom';
import {ArrowLeft,ArrowRight,Check,ChefHat,Flame,Home,LockKeyhole,ShoppingBag,WifiOff,X} from 'lucide-react';
import {api,CART,read,write} from './tikkaApi';
import './tikka.css';
import {useTikkaUpdate} from './useTikkaUpdate';
import {useTikkaBusinessNavigation} from '../../utils/donasNavigation';
const Context=createContext(null);
export const useTikka=()=>useContext(Context);
export function Mark(){return <span className="tk-mark" aria-hidden="true"><Flame strokeWidth={2.4}/></span>;}
export function Brand(){return <span className="tk-brand"><Mark/><span>DONA’S <strong>TIKKA</strong><small>INDIAN FIRE GRILL</small></span></span>;}
export function Notice({children,error=false}){return <div className={error?'tk-notice tk-error':'tk-notice'} role={error?'alert':'status'}>{children}</div>;}
export function Empty({title,children,icon:Icon=ShoppingBag}){return <div className="tk-empty"><span className="tk-empty-icon"><Icon/></span><h2>{title}</h2><p>{children}</p></div>;}
export function Sheet({title,children,onClose}){const dialog=useRef();useEffect(()=>{const node=dialog.current;node.showModal();const handle=e=>{e.preventDefault();onClose();};node.addEventListener('cancel',handle);return()=>{node.removeEventListener('cancel',handle);node.close();};},[]);return <dialog ref={dialog} className="tk-sheet" aria-label={title} onClick={e=>{if(e.target===e.currentTarget)onClose();}}><div className="tk-sheet-head"><h2>{title}</h2><button type="button" className="tk-icon-button" aria-label="Закрыть" onClick={onClose}><X/></button></div>{children}</dialog>;}
export function TikkaApp(){
  useTikkaBusinessNavigation();
  const update=useTikkaUpdate();
  const [catalog,setCatalog]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  const [cart,setCart]=useState(()=>{const saved=read(CART,[]);return(Array.isArray(saved)?saved:[]).filter(r=>r&&typeof r.key==='string'&&typeof r.product_id==='string'&&Number.isInteger(r.quantity)&&r.quantity>0&&r.quantity<=20&&r.selected&&typeof r.selected==='object'&&!Array.isArray(r.selected)&&Object.values(r.selected).every(v=>Array.isArray(v)&&v.every(k=>typeof k==='string'))).slice(0,30);});
  const [offline,setOffline]=useState(!navigator.onLine),[install,setInstall]=useState(null),[installOpen,setInstallOpen]=useState(false);
  const {pathname}=useLocation();const managing=pathname.startsWith('/tikka/manage');
  async function refresh(){setError('');try{const data=await api('/catalog');setCatalog(data);return data;}catch(e){setError(e.message);throw e;}finally{setLoading(false);}}
  useEffect(()=>{let active=true;api('/catalog').then(d=>{if(active)setCatalog(d);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[]);
  useEffect(()=>{write(CART,cart);},[cart]);
  useEffect(()=>{
    const online=()=>{setOffline(false);refresh().catch(()=>{});};const off=()=>setOffline(true);const offer=e=>{e.preventDefault();setInstall(e);};
    window.addEventListener('online',online);window.addEventListener('offline',off);window.addEventListener('beforeinstallprompt',offer);
    return()=>{window.removeEventListener('online',online);window.removeEventListener('offline',off);window.removeEventListener('beforeinstallprompt',offer);};
  },[]);
  useEffect(()=>{document.title=managing?'Команда · DONA’S TIKKA':'DONA’S TIKKA · Indian Fire Grill';const add=(tag,attrs,id)=>{let node=document.getElementById(id);if(!node){node=document.createElement(tag);node.id=id;Object.entries(attrs).forEach(([key,value])=>node.setAttribute(key,value));document.head.appendChild(node);}return node;};
    const manifest=add('link',{rel:'manifest',href:'/tikka/manifest.webmanifest'},'tikka-manifest');const icon=add('link',{rel:'apple-touch-icon',href:'/tikka/icon-192.png'},'tikka-touch');const theme=add('meta',{name:'theme-color',content:'#1e211d'},'tikka-theme');return()=>{manifest.remove();icon.remove();theme.remove();};
  },[managing]);
  useEffect(()=>{const previous=[];for(const [name,content] of [['robots','noindex, nofollow'],['description','DONA’S TIKKA. Четыре мира индийского вкуса. Готовимся к открытию в Ташкенте.']]){let node=document.querySelector(`meta[name="${name}"]`);const existed=!!node;if(!node){node=document.createElement('meta');node.name=name;document.head.appendChild(node);}previous.push({node,existed,content:node.content});node.content=content;}return()=>previous.forEach(p=>{if(p.existed)p.node.content=p.content;else p.node.remove();});},[]);
  const count=cart.reduce((s,r)=>s+r.quantity,0);
  function addToCart(product,selected,quantity){const signature=JSON.stringify([String(product.id),Object.entries(selected).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,[...v].sort()])]);setCart(old=>{const match=old.find(r=>r.signature===signature);if(match)return old.map(r=>r===match?{...r,quantity:Math.min(20,r.quantity+quantity)}:r);if(old.length>=30)return old;return[...old,{key:crypto.randomUUID(),signature,product_id:String(product.id),title:product.title,quantity,selected}];});}
  return <Context.Provider value={{catalog,refresh,loading,error,cart,setCart,addToCart,offline}}><div className={`tikka-app ${managing?'tk-managing':''}`}>
    <header className="tk-top"><Link to="/tikka/" aria-label="DONA’S TIKKA — меню"><Brand/></Link><div className="tk-top-actions">{managing?<Link className="tk-icon-button" to="/tikka/" aria-label="Открыть меню покупателей"><Home/></Link>:<><button className="tk-install-button" onClick={()=>setInstallOpen(true)}>На экран <ArrowRight size={14}/></button><Link className="tk-icon-button" to="/tikka/manage" aria-label="Кабинет команды"><LockKeyhole size={18}/></Link></>}</div></header>
    {offline?<div className="tk-offline" role="status"><WifiOff size={18}/> Нет интернета. Корзина сохранена на устройстве; заказы доступны после подключения.</div>:null}
    {update.available?<Notice>Доступна новая версия. Сохраните изменения в форме.<button type="button" className="tk-secondary" onClick={update.apply}>Обновить приложение</button></Notice>:null}
    <div className="tk-page"><Outlet/></div>
    {!managing?<nav className="tk-bottom" aria-label="Навигация покупателей"><NavLink to="/tikka/" end><Flame/><span>Меню</span></NavLink><NavLink to="/tikka/cart"><span className="tk-nav-icon"><ShoppingBag/>{count>0?<b>{count}</b>:null}</span><span>Корзина</span></NavLink><NavLink to="/tikka/orders"><ChefHat/><span>Заказы</span></NavLink></nav>:null}
    {installOpen?<Sheet title="DONA’S TIKKA на вашем телефоне" onClose={()=>setInstallOpen(false)}><div className="tk-install-art"><Brand/></div><p>Сохраните приложение на главный экран — меню и ваши заказы будут под рукой.</p>{install?<button className="tk-primary" onClick={async()=>{await install.prompt();await install.userChoice;setInstall(null);setInstallOpen(false);}}>Установить приложение <ArrowRight/></button>:null}<h3>iPhone / iPad</h3><p>Откройте страницу в Safari, нажмите «Поделиться» и выберите «На экран “Домой”».</p><h3>Android</h3><p>В меню браузера выберите «Установить приложение» или «Добавить на главный экран».</p><p className="tk-muted">Для оформления и отслеживания заказов нужен интернет.</p></Sheet>:null}
  </div></Context.Provider>;
}
export function TikkaNotFound(){return <div className="tk-container"><Empty title="Эта страница не найдена">Вернитесь в меню DONA’S TIKKA.</Empty><Link className="tk-primary" to="/tikka/">В меню <ArrowRight/></Link></div>;}
export function Privacy(){return <div className="tk-container tk-reading"><Link className="tk-text-link" to="/tikka/"><ArrowLeft size={16}/> В меню</Link><h1>Ваш заказ и ваши данные</h1><p>Для самовывоза нужны имя, телефон и состав заказа. Эти данные доступны вам и уполномоченной команде точки. Кухне телефон покупателя не показывается.</p><p>История заказов привязана к этому браузеру и устройству. Секретный ключ доступа хранится на устройстве; при очистке данных браузера история может стать недоступной. Номер заказа сам по себе не открывает доступ к нему.</p><p>Корзина сохраняется на устройстве. Во время отправки незавершённый запрос временно сохраняется в сессии вкладки, чтобы повторная отправка не создала второй заказ. После подтверждения эта копия удаляется.</p><p>Приложение не сохраняет ответы API с заказами и контактами в офлайн-кэш. Онлайн-оплаты в этой версии нет.</p></div>;}
