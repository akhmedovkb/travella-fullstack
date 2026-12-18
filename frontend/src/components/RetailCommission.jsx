import React from 'react';
import {useTranslation} from 'react-i18next';
import {retailPlan} from '../utils/tourRetail.mjs';

export function previewRetail(cost,pax,markup,rate,currency){
  if(rate==null||rate===''||markup==='')return null;
  return retailPlan(Number(cost),Number(pax),Number(markup),Number(rate),currency);
}

export default function RetailCommission({rate,onChange,currency,pricing}){
  const {i18n}=useTranslation();
  const lang=i18n.language?.slice(0,2);
  const t=(ru,uz,en)=>lang==='en'?en:lang==='uz'?uz:ru;
  const fmt=n=>n.toLocaleString('ru-RU')+' '+currency;
  return <div className="my-3 space-y-3 rounded-xl border border-slate-300 bg-slate-50 p-4 text-sm text-slate-900" data-retail-settings>
    <label className="flex items-start gap-2 font-semibold">
      <input className="mt-1 accent-orange-600" type="checkbox" checked={rate!=null} onChange={e=>onChange(e.target.checked?7:null)}/>
      {t('Учитывать комиссию в розничной цене','Chakana narxga komissiyani qo‘shish','Include commission in the retail price')}
    </label>
    {rate!=null&&<>
      <p className="text-xs text-slate-600">{t('Наценка задаёт прибыль от себестоимости после выплаты комиссии при полной группе.','To‘liq guruhda ustama komissiyadan keyingi foydani tannarxga nisbatan belgilaydi.','For a full group, markup sets the profit on cost after commission.')}</p>
      <label className="flex flex-wrap items-center justify-between gap-2">
        {t('Комиссия от розницы, %','Chakana narxdan komissiya, %','Commission on retail, %')}
        <input className="w-24 rounded-lg border bg-white p-2" type="number" inputMode="decimal" min="0" max="99.99" step="0.01" required value={rate} onChange={e=>onChange(e.target.value)}/>
      </label>
      <div aria-live="polite" className="space-y-2 border-t pt-3">
        {pricing?[
          [t('Розница за человека','Bir kishi uchun narx','Retail per person'),pricing.salePerPerson],
          [t('Агенту за человека','Har bir kishi uchun agentga','Commission per person'),pricing.commissionPerPerson],
          [t('Организатору за человека','Har bir kishi uchun tashkilotchiga','Organizer per person'),pricing.agentPerPerson],
          [t('Прибыль за группу · B2B','Guruh foydasi · B2B','Group profit · B2B'),pricing.grossProfit],
          [t('Прибыль за группу · B2C','Guruh foydasi · B2C','Group profit · B2C'),pricing.directProfit],
        ].map(([label,n])=><div key={label} className="flex flex-wrap justify-between gap-x-2"><span>{label}</span><b>{fmt(n)}</b></div>):
          <p role="alert">{t('Проверьте наценку, комиссию и размер группы','Ustama, komissiya va guruh sonini tekshiring','Check markup, commission and group size')}</p>}
      </div>
    </>}
  </div>;
}
