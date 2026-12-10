import React from 'react';
import {NavLink,useLocation} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {Layers3,WalletCards,Store,MessagesSquare,ArrowUpRight} from 'lucide-react';
import '../styles/supplierExperience.css';
import '../styles/supplierProduct.css';

export default function SupplierServiceShell({children}) {
 const {t}=useTranslation();
 const {pathname,search}=useLocation();
 const view=new URLSearchParams(search).get('view')||'catalog';
 const catalogue=pathname.endsWith('/tourbuilder');
 const links=[
  ['/dashboard/services/tourbuilder?view=catalog','catalog',catalogue&&view==='catalog',Layers3],
  ['/dashboard/services/tourbuilder?view=rates','rates',catalogue&&view==='rates',WalletCards],
  ['/dashboard/services/my','publications',/services\/(marketplace|my)$/.test(pathname),Store],
  ['/dashboard/requests','requests',pathname.endsWith('/requests')||(pathname.endsWith('/author-tours')&&new URLSearchParams(search).get('inbox')==='1'),MessagesSquare],
 ];
 const current=links.find(row=>row[2])?.[1]||(catalogue?'rates':'publications');
 return <div className="supplier-experience sp-workspace" data-section={current}>
  <header className="se-workspace-nav sp-header">
   <div className="sp-heading"><div><span className="se-eyebrow">TRAVELLA / {t('supplier_ux.workspace')}</span><h1>{t('supplier_ux.my_services')}</h1><p>{t(`supplier_workspace_ui.${current}_hint`)}</p></div><span className="sp-area-label"><ArrowUpRight size={16}/>{t(`supplier_ux.${current}`)}</span></div>
   <nav aria-label={t('supplier_ux.my_services')}>{links.map(([to,key,active,Icon])=><NavLink key={key} to={to} aria-current={active?'page':undefined} className={active?'is-current':''}><Icon size={17} aria-hidden="true"/><span>{t(`supplier_ux.${key}`)}</span></NavLink>)}</nav>
  </header>
  <div className="sp-content">{children}</div>
 </div>;
}
