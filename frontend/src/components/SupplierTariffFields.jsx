import React from 'react';
const units={group:['За группу / пакет','Per group / package','Guruh / paket uchun'],person:['За человека','Per person','Bir kishi uchun'],person_day:['Человек / день','Person / day','Kishi / kun'],room_night:['Номер / ночь','Room / night','Xona / tun'],vehicle_day:['Машина / день','Vehicle / day','Avtomobil / kun'],day:['За день','Per day','Bir kun uchun'],hour:['За час','Per hour','Bir soat uchun'],item:['За единицу','Per item','Bir dona uchun']};
export default function SupplierTariffFields({value,onChange,language}){
 const index=language.startsWith('ru')?0:language.startsWith('uz')?2:1;
 const text=(ru,en,uz)=>[ru,en,uz][index],field='mt-1 w-full rounded-lg border bg-white p-2 text-sm';
 return <div className="my-4 grid gap-3 rounded-xl border border-orange-100 bg-orange-50/40 p-4 sm:grid-cols-2">
 <label className="text-sm font-semibold">{text('Название услуги / объекта / варианта','Service / property / option name','Xizmat / obyekt / variant nomi')}<input className={field} maxLength={180} value={value.serviceName||''} onChange={e=>onChange('serviceName',e.target.value)}/></label>
 <label className="text-sm font-semibold">{text('Валюта','Currency','Valyuta')}<select className={field} value={value.currency||'USD'} onChange={e=>onChange('currency',e.target.value)}>{['USD','UZS','INR','EUR'].map(c=><option key={c}>{c}</option>)}</select></label>
 <label className="text-sm font-semibold">{text('Единица цены','Price unit','Narx birligi')}<select className={field} value={value.priceUnit||''} onChange={e=>onChange('priceUnit',e.target.value)}><option value="">{text('Выберите единицу','Choose a unit','Birlikni tanlang')}</option>{Object.entries(units).map(([key,labels])=><option key={key} value={key}>{labels[index]}</option>)}</select></label>
 <label className="text-sm font-semibold">{text('Предложение действительно до','Quotation valid until','Taklif amal qilish muddati')}<input type="date" className={field} value={value.quoteValidUntil||''} onChange={e=>onChange('quoteValidUntil',e.target.value)}/></label>
 <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!value.netRate} onChange={e=>onChange('netRate',e.target.checked)}/>{text('Цена NET для организатора','NET rate for organiser','Tashkilotchi uchun NET narx')}</label>
 <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!value.taxIncluded} onChange={e=>onChange('taxIncluded',e.target.checked)}/>{text('Все налоги включены в цену','All taxes included in price','Barcha soliqlar narxga kiritilgan')}</label>
 <label className="text-sm font-semibold sm:col-span-2">{text('Состав, ограничения, оплата и отмена','Inclusions, restrictions, payment and cancellation','Tarkib, cheklovlar, to‘lov va bekor qilish')}<textarea className={field} rows={3} maxLength={5000} value={value.rateTerms||''} onChange={e=>onChange('rateTerms',e.target.value)}/></label>
 </div>;
}
