import {useEffect,useRef} from 'react';
import './TikkaBusinessMobile.css';
import {Link,NavLink,Outlet} from 'react-router-dom';
import {ArrowLeft} from 'lucide-react';
import {TIKKA_BUSINESS_BASE as base} from '../../utils/donasNavigation';

const sections=[['business-concept','Концепция'],['product-bible',"Библия"],['product-lab',"Разработка рецептур"],['menu','Ингредиенты и блюда'],['inventory','Склад'],['finance','Финансы']];
export default function TikkaBusiness(){
  const shell=useRef(null);
  useEffect(()=>{const viewport=window.visualViewport;const update=()=>shell.current?.style.setProperty('--tk-visual-height',`${Math.round(viewport?.height||window.innerHeight)}px`);update();viewport?.addEventListener('resize',update);window.addEventListener('resize',update);return()=>{viewport?.removeEventListener('resize',update);window.removeEventListener('resize',update);};},[]);
  return <section ref={shell} className="tk-business-shell">
    <Link className="tk-text-link" to={base}><ArrowLeft size={16}/> Все бизнес-разделы</Link>
    <nav className="tk-business-nav" aria-label="Бизнес-разделы приложения">
      {sections.map(([path,label])=><NavLink key={path} to={`${base}/${path}`}>{label}</NavLink>)}
    </nav>
    <div className="tk-business-module"><Outlet/></div>
  </section>;
}
