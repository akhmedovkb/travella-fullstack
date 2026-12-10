import React from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Circle } from 'lucide-react';
import { profileProgress } from '../utils/supplierExperience';
export default function ProviderCompleteness({ profile = {}, onFix }) {
 const {t}=useTranslation(),progress=profileProgress(profile);
 return <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
 <div className="flex items-center justify-between gap-3"><h2 className="font-black">{t('supplier_ux.profile_readiness')}</h2><span className="font-bold">{progress.completed}/{progress.total}</span></div>
 <p className="mt-2 text-sm text-slate-500">{t('supplier_ux.required_progress',{count:progress.completed,total:progress.total})}</p>
 <div className="mt-3 h-2 overflow-hidden rounded bg-slate-100" role="progressbar" aria-label={t('supplier_ux.profile_readiness')} aria-valuemin={0} aria-valuemax={6} aria-valuenow={progress.completed}><div className="h-full bg-orange-500" style={{width:(progress.completed/6*100)+'%'}}/></div>
 <ul className="mt-4 space-y-2">{Object.entries(progress.checks).map(([key,ok])=><li key={key} className="flex items-center gap-2 text-sm">{ok?<CheckCircle2 className="text-emerald-600" size={16}/>:<Circle className="text-slate-400" size={16}/>}<span className="flex-1">{t('service_profile_gate.fields.'+key)}</span>{!ok&&<button type="button" className="font-bold text-orange-700" onClick={()=>onFix?.(key==='location'?'location':key==='languages'?'languages':'contacts')}>{t('profile.completeness.fill')}</button>}</li>)}</ul>
 <details className="mt-5 border-t border-slate-100 pt-3"><summary className="cursor-pointer text-sm font-bold">{t('supplier_ux.optional_profile')}</summary><p className="mt-2 text-xs leading-5 text-slate-500">{t('supplier_ux.optional_hint')}</p><div className="mt-3 flex flex-wrap gap-3"><button type="button" className="text-sm text-orange-700" onClick={()=>onFix?.('logo')}>{t('profile.completeness.items.logo')}</button><button type="button" className="text-sm text-orange-700" onClick={()=>onFix?.('certificate')}>{t('certificate')}</button></div></details>
 </section>;
}
