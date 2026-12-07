import React,{useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {apiPost} from '../../api';

export default function HotelOfferPicker({project,item,payload,onChoose,disabled}) {
  const {i18n}=useTranslation(),language=i18n.language.slice(0,2);
  const t=(ru,en,uz)=>language==='ru'?ru:language==='uz'?uz:en;
  const [offers,setOffers]=useState([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [selected,setSelected]=useState(''),[rooms,setRooms]=useState(''),[fx,setFx]=useState(''),[search,setSearch]=useState(''),[result,setResult]=useState(null);
  useEffect(()=>{
    let active=true;setLoading(true);setSelected('');setResult(null);
    apiPost(`/api/author-tour-projects/${project.id}/hotel-offers`,{...JSON.parse(payload),element_key:item.key},'provider')
      .then(rows=>{if(active){setOffers(rows);setError('');}}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[project.id,item.key,payload]);
  const offer=offers.find(row=>row.id===selected);
  const calculate=async()=>{
    setBusy(true);setError('');setResult(null);
    try{setResult(await apiPost(`/api/author-tour-projects/${project.id}/hotel-offers`,{...JSON.parse(payload),element_key:item.key,selection:{id:selected,rooms:Number(rooms),fx}},'provider'));}
    catch(e){setError(e.message);}finally{setBusy(false);}
  };
  const useRate=()=>{
    const {quote,selection,total,taxesConfirmed}=result;
    onChoose({hotel_selection:selection,supplier_name:`${offer.provider_name} · ${offer.hotel_name}`,net_price:total,price_basis:'group',valid_until:offer.terms?.quote_valid_until||'',validity_unconfirmed:!offer.terms?.quote_valid_until,confirmed:false,
      terms:`Hotel #${offer.hotel_id}; offer #${offer.offer_id}; quote ${quote.quote_version}.\n${offer.hotel_name}; ${offer.start_date} — ${offer.end_date}; ${rooms} × ${offer.room_type} (${offer.occupancy_code}); ${offer.meal_plan}; ${project.pax} guests.\n${quote.totals.total} ${quote.currency} × FX ${selection.fx} = ${total} ${project.currency} per group.\n${taxesConfirmed?'Taxes confirmed by supplier.':'Taxes require supplier confirmation.'}\n${offer.terms?.rate_terms||JSON.stringify(offer.terms||{})}\nAvailability checked for calculation only; no rooms reserved. Quotation validity: ${offer.terms?.quote_valid_until||'requires confirmation'}. ${offer.terms?.is_net===true?'NET confirmed.':'NET requires supplier confirmation.'}`});
  };
  return <details className="rounded-xl border border-orange-200 bg-orange-50/40 p-3"><summary className="cursor-pointer font-bold">{t('Выбрать отель и тариф','Choose hotel and rate','Mehmonxona va tarifni tanlash')}</summary><div className="mt-3 space-y-3">
    <p className="text-sm text-slate-600">{t('Тарифы из единой базы отелей. Расчёт проверяет наличие и allotment на даты проживания; номера резервируются отдельно при бронировании.','Rates from the shared hotel database. Calculation checks availability and allotment for the stay; rooms are reserved separately when booking.','Yagona mehmonxona bazasidagi tariflar. Hisoblash turar joy sanalaridagi mavjudlik va kvotani tekshiradi; xonalar bronlashda alohida band qilinadi.')}</p>
    {loading&&<p role="status">{t('Загружаю предложения…','Loading offers…','Takliflar yuklanmoqda…')}</p>}
    {error&&<p role="alert" className="text-red-700">{error}</p>}
    {!loading&&!offers.length&&<p>{t('Нет опубликованных тарифов на эти даты и регион. Можно сохранить полученное по почте предложение вручную.','No published rates for these dates and region. You can enter an emailed quotation manually.','Ushbu sana va hudud uchun e’lon qilingan tarif yo‘q. Email orqali olingan taklifni qo‘lda kiriting.')}</p>}
    {!!offers.length&&<label className="block text-sm">{t('Отель или поставщик','Hotel or supplier','Mehmonxona yoki yetkazib beruvchi')}<input type="search" className="mt-1 w-full rounded-lg border p-2" value={search} onChange={e=>setSearch(e.target.value)}/></label>}
    <div className="max-h-64 space-y-2 overflow-y-auto">{offers.filter(row=>(row.hotel_name+' '+row.provider_name).toLowerCase().includes(search.toLowerCase())).map(row=><article key={row.id} className="rounded-lg border bg-white p-3 text-sm">
      <strong>{row.hotel_name} · {row.provider_name}</strong><p>{row.room_type} · {row.occupancy_code} · {row.meal_plan} · {row.residency==='resident'?t('Резиденты','Residents','Rezidentlar'):row.residency==='non_resident'?t('Нерезиденты','Non-residents','Norezidentlar'):t('Все гости','All guests','Barcha mehmonlar')}</p>
      <p>{t('От','From','Boshlang‘ich')} {row.price} {row.currency} / {t('номер за ночь','room per night','xona / tun')} · {row.nights} {t('ночей','nights','tun')}</p>
      <button type="button" disabled={disabled||busy} className="mt-2 rounded-lg border px-3 py-2 font-semibold" onClick={()=>{setSelected(row.id);setRooms('');setFx('');setResult(null);setError('');}}>{t('Выбрать','Choose','Tanlash')}</button>
    </article>)}</div>
    {offer&&<div className="space-y-3 rounded-lg border bg-white p-3"><strong>{offer.hotel_name} · {offer.room_type} · {offer.meal_plan}</strong>
      <label className="block text-sm">{t('Количество номеров','Number of rooms','Xonalar soni')}<input type="number" min="1" max="100" step="1" className="mt-1 w-full rounded-lg border p-2" value={rooms} onChange={e=>{setRooms(e.target.value);setResult(null);}}/></label>
      <p className="text-xs text-slate-500">{t('Количество гостей','Guest count','Mehmonlar soni')}: {project.pax}. {t('Укажите количество номеров по выбранному размещению.','Enter the number of rooms for the selected occupancy.','Tanlangan joylashuvga mos xona sonini kiriting.')}</p>
      {offer.currency!==project.currency&&<label className="block text-sm">1 {offer.currency} = ? {project.currency}<input type="number" min="0" step="any" className="mt-1 w-full rounded-lg border p-2" value={fx} onChange={e=>{setFx(e.target.value);setResult(null);}}/></label>}
      <button type="button" className="rounded-lg border px-3 py-2 font-bold disabled:opacity-40" disabled={disabled||busy||!Number.isInteger(Number(rooms))||Number(rooms)<1||(offer.currency!==project.currency&&!(Number(fx)>0))} onClick={calculate}>{busy?t('Проверяю…','Checking…','Tekshirilmoqda…'):t('Проверить наличие и рассчитать','Check availability and calculate','Mavjudlikni tekshirish va hisoblash')}</button>
      {result&&<><p className="text-lg font-bold">{result.total} {project.currency} / {t('группа','group','guruh')}</p><p className="text-xs text-amber-800">{t('Срок действия предложения и неподтверждённые налоги нужно уточнить у поставщика.','Confirm quotation validity and any unconfirmed taxes with the supplier.','Taklif muddati va tasdiqlanmagan soliqlarni yetkazib beruvchidan aniqlang.')}</p><button type="button" disabled={disabled||busy} className="rounded-lg bg-[#FF5722] px-3 py-2 font-bold text-white" onClick={useRate}>{t('Подставить в эту позицию','Use for this item','Shu pozitsiyaga qo‘llash')}</button></>}
    </div>}
  </div></details>;
}
