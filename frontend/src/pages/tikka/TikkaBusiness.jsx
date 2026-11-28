import {Link,NavLink,Outlet} from 'react-router-dom';
import {ArrowLeft} from 'lucide-react';
import {TIKKA_BUSINESS_BASE as base} from '../../utils/donasNavigation';

const sections=[['business-concept','Концепция'],['product-bible','Bible'],['product-lab','Рецептуры R&D'],['menu','Ингредиенты и блюда'],['inventory','Склад'],['finance','Финансы']];
export default function TikkaBusiness(){
  return <section className="tk-business-shell">
    <Link className="tk-text-link" to={base}><ArrowLeft size={16}/> Все бизнес-разделы</Link>
    <nav className="tk-business-nav" aria-label="Бизнес-разделы приложения">
      {sections.map(([path,label])=><NavLink key={path} to={`${base}/${path}`}>{label}</NavLink>)}
    </nav>
    <div className="tk-business-module"><Outlet/></div>
  </section>;
}
