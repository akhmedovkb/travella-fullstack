import React,{useState} from 'react';
import {useTranslation} from 'react-i18next';
import {apiPut} from '../api';

export default function HotelOfferTerms({hotelId,offer,editable,apiRole,onSaved}) {
  const {i18n}=useTranslation(),t=(ru,en,uz)=>i18n.language.startsWith('ru')?ru:i18n.language.startsWith('uz')?uz:en;
  const [terms,setTerms]=useState(()=>({...offer.terms})),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const update=(key,value)=>setTerms(before=>({...before,[key]:value}));
  const save=async()=>{
    setBusy(true);setError('');
    try{await apiPut(`/api/hotels/${hotelId}/offers/${offer.id}`,{currency:offer.currency,title:offer.title,valid_from:offer.valid_from?.slice(0,10),valid_to:offer.valid_to?.slice(0,10),status:offer.status==='active'?'paused':offer.status,terms},apiRole);await onSaved();}
    catch(e){setError(e.message);}finally{setBusy(false);}
  };
  return <details className="my-4 rounded-xl border border-slate-200 bg-slate-50 p-4"><summary className="cursor-pointer font-bold">{t('Условия предложения для калькуляции тура','Offer terms for tour costing','Tur hisob-kitobi uchun taklif shartlari')}</summary><div className="mt-3 space-y-3">
    <p className="text-sm text-slate-500">{t('Срок действия предложения — дата, до которой можно принять цену. Он отличается от дат проживания. После изменения опубликованные условия приостанавливаются до повторной отправки на модерацию.','Quotation validity is the deadline for accepting the price, separate from stay dates. Changing published terms pauses the offer until resubmitted for review.','Taklif muddati — narxni qabul qilishning oxirgi sanasi; u yashash sanalaridan farq qiladi. E’lon qilingan shartlar o‘zgarsa, taklif qayta moderatsiyaga yuborilguncha to‘xtatiladi.')}</p>
    <label className="flex items-center gap-2"><input type="checkbox" disabled={!editable||busy} checked={terms.is_net===true} onChange={e=>update('is_net',e.target.checked)}/>{t('Цена NET для организатора','NET price for organiser','Tashkilotchi uchun NET narx')}</label>
    <label className="flex items-center gap-2"><input type="checkbox" disabled={!editable||busy} checked={terms.taxes_included===true} onChange={e=>update('taxes_included',e.target.checked)}/>{t('Все налоги включены в цену','All taxes included in rate','Barcha soliqlar narxga kiritilgan')}</label>
    <label className="block text-sm">{t('Предложение действительно до','Quotation valid until','Taklif amal qilish muddati')}<input type="date" disabled={!editable||busy} className="mt-1 block rounded-lg border p-2" value={terms.quote_valid_until||''} onChange={e=>update('quote_valid_until',e.target.value)}/></label>
    <label className="block text-sm">{t('Оплата, отмена и состав услуг','Payment, cancellation and inclusions','To‘lov, bekor qilish va xizmat tarkibi')}<textarea disabled={!editable||busy} className="mt-1 w-full rounded-lg border p-2" rows="3" value={terms.rate_terms||''} onChange={e=>update('rate_terms',e.target.value)}/></label>
    {error&&<p role="alert" className="text-red-700">{error}</p>}
    {editable&&<button type="button" disabled={busy} onClick={save} className="rounded-lg bg-slate-950 px-4 py-2 font-bold text-white disabled:opacity-40">{t('Сохранить условия','Save terms','Shartlarni saqlash')}</button>}
  </div></details>;
}
