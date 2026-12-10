import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { profileProgress } from '../utils/supplierExperience';
import '../styles/supplierExperience.css';

export default function ProviderProfileWizard({ value, onChange, geography, languages, photo, onSave, saving }) {
  const { t } = useTranslation();
  const [step, setStep] = useState(0);
  const section=useRef(null),firstRender=useRef(true);
  useEffect(()=>{if(firstRender.current){firstRender.current=false;return;}section.current?.scrollIntoView({behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth",block:"start"});},[step]);
  const [attempted, setAttempted] = useState(false);
  const progress = profileProgress(value);
  const fields = [['name','email','phone','address'],['location'],['languages']];
  const canContinue = fields[step].every(key => progress.checks[key]);
  const next = () => { setAttempted(true); if (canContinue) { setStep(value => Math.min(2,value+1)); setAttempted(false); } };
  return <section ref={section} className="se-profile-wizard" aria-label={t('supplier_ux.profile_setup')}>
    <header><div><span className="se-eyebrow">{t('supplier_ux.profile_setup')}</span><h2>{t('supplier_ux.required_progress',{count:progress.completed,total:progress.total})}</h2></div><span className="se-status" data-status={progress.ready?'active':'incomplete'}>{t(progress.ready?'supplier_ux.ready':'supplier_ux.incomplete')}</span></header>
    <nav className="se-steps" aria-label={t('supplier_ux.profile_setup')}>{['contacts','geography','languages'].map((key,index) => <button key={key} type="button" aria-current={step===index?'step':undefined} onClick={() => { setStep(index); setAttempted(false); }}><b>{index+1}</b><span>{t(`supplier_ux.${key}`)}</span></button>)}</nav>
    <div hidden={step!==0} className="se-wizard-fields">{fields[0].map(key => <label key={key}>{t(`service_profile_gate.fields.${key}`)}<input required type={key==='email'?'email':key==='phone'?'tel':'text'} autoComplete={key==='name'?'organization':key==='phone'?'tel':key} value={value[key]||''} readOnly={key==='email' && value.emailLocked} onChange={event=>onChange(key,event.target.value)} aria-invalid={attempted&&!progress.checks[key]}/></label>)}<label>Telegram <span className="se-muted">{t('supplier_ux.optional')}</span><input value={value.social||''} onChange={event=>onChange('social',event.target.value)} placeholder="@username"/></label><div>{photo}</div></div>
    <div hidden={step!==1}><h3>{t('service_profile_gate.fields.location')}</h3><p className="se-help">{t('supplier_ux.geography_hint')}</p>{geography}</div>
    <div hidden={step!==2}><h3>{t('service_profile_gate.fields.languages')}</h3><p className="se-help">{t('supplier_ux.languages_hint')}</p>{languages}</div>
    {attempted&&!canContinue&&<p role="alert" className="se-error">{t('supplier_ux.fill_step')}</p>}
    <footer><button type="button" onClick={()=>setStep(index=>Math.max(0,index-1))} disabled={step===0}>{t('supplier_ux.back')}</button>{step<2?<button type="button" className="se-primary" onClick={next}>{t('supplier_ux.next')}</button>:<button type="button" className="se-primary" onClick={onSave} disabled={saving||!progress.ready}>{t('supplier_ux.save_continue')}</button>}</footer>
  </section>;
}
