import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import '../styles/supplierExperience.css';

export default function SupplierServiceShell({ children }) {
  const { t } = useTranslation();
  const { pathname, search } = useLocation();
  const view = new URLSearchParams(search).get('view') || 'catalog';
  const catalogue = pathname.endsWith('/tourbuilder');
  const links = [
    ['/dashboard/services/tourbuilder?view=catalog', 'catalog', catalogue && view === 'catalog'],
    ['/dashboard/services/tourbuilder?view=rates', 'rates', catalogue && view === 'rates'],
    ['/dashboard/services/marketplace', 'publications', /services\/(marketplace|my)$/.test(pathname)],
    ['/dashboard/requests', 'requests', pathname.endsWith('/requests') || (pathname.endsWith('/author-tours') && new URLSearchParams(search).get('inbox')==='1')],
  ];
  return <div className="supplier-experience"><div className="se-workspace-nav"><div><span className="se-eyebrow">TRAVELLA / {t('supplier_ux.workspace')}</span><h1>{t('supplier_ux.my_services')}</h1></div><nav aria-label={t('supplier_ux.my_services')}>{links.map(([to,key,active]) => <NavLink key={key} to={to} aria-current={active?'page':undefined} className={active?'is-current':''}>{t(`supplier_ux.${key}`)}</NavLink>)}</nav><p>{t('supplier_ux.channels_hint')}</p></div>{children}</div>;
}
