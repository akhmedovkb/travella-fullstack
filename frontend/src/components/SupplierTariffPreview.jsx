import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { tariffStatus } from '../utils/supplierExperience';

export default function SupplierTariffPreview({ row, profile, title, onClose, onEdit }) {
  const { t }=useTranslation(),dialog=useRef(null);
  let details=row.details||{};if(typeof details==='string'){try{details=JSON.parse(details);}catch{details={};}}
  useEffect(()=>{const previous=document.activeElement;dialog.current?.showModal();return()=>previous?.focus?.();},[]);
  const status=tariffStatus(row);
  return <dialog ref={dialog} onCancel={onClose} className="se-preview-dialog" aria-labelledby="tariff-preview-title">
    <header><div><span className="se-eyebrow">{t('supplier_ux.buyer_preview')}</span><h2 id="tariff-preview-title">{title||row.title}</h2></div><button type="button" onClick={onClose} aria-label={t('supplier_ux.close')}>×</button></header>
    <p className="se-muted">{profile.name}</p><span className="se-status" data-status={status}>{t(`supplier_ux.status.${status}`)}</span>
    <div className="se-preview-price">{details.price_on_request?t('supplier_ux.status.on_request'):details.pricing_mode==='packages'?`${details.half_day_price} / ${details.full_day_price} ${row.currency||'USD'}`:`${Number(row.price||0).toLocaleString()} ${row.currency||'USD'}`}</div>
    <dl className="se-preview-details"><div><dt>{t('supplier_ux.unit')}</dt><dd>{t(`supplier_ux.units.${details.price_unit||'service'}`,{defaultValue:details.price_unit||t('supplier_ux.per_service')})}</dd></div><div><dt>{t('supplier_ux.geography')}</dt><dd>{[details.city_slug||details.city||details.origin_city,details.destination_city].filter(Boolean).join(' → ')||'—'}</dd></div><div><dt>{t('supplier_ux.languages')}</dt><dd>{(profile.languages||[]).join(', ')||'—'}</dd></div><div><dt>{t('supplier_ux.valid_until')}</dt><dd>{details.quote_valid_until||t('supplier_ux.not_specified')}</dd></div></dl>
    {details.pricing_mode==='packages'&&<p>{t('supplier_ux.half_day')}: {details.half_day_price} · {t('supplier_ux.full_day')}: {details.full_day_price} {row.currency}</p>}
    <p className="se-help">{t(details.taxes_included?'supplier_ux.taxes_included':'supplier_ux.taxes_check')}</p>
    <h3>{t('supplier_ux.terms')}</h3><p className="se-preview-terms">{details.rate_terms||t('supplier_ux.not_specified')}</p>
    <p className="se-help">{t('supplier_ux.preview_scope')}</p>
    <footer><button type="button" onClick={onClose}>{t('supplier_ux.close')}</button><button type="button" className="se-primary" onClick={onEdit}>{t('supplier_ux.edit')}</button></footer>
  </dialog>;
}
