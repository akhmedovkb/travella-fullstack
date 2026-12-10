import React, {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {apiGet} from '../api';

export default function RequestTelegramDelivery({requestId, delivery}) {
 const {i18n}=useTranslation();
 const lang=String(i18n.language||'ru').slice(0,2);
 const copy={ru:{sent:'Отправлено · подтверждено Telegram',failed:'Ошибка отправки',unconfirmed:'Отправка не подтверждена',pending:'Ожидает отправки',sending:'Отправляется',journal:'Журнал Telegram',refresh:'Обновить',historic:'Для этого запроса подтверждение ранее не сохранялось',hint:'Подтверждение Telegram означает принятие сообщения, а не прочтение получателем',error:'Не удалось загрузить журнал',empty:'Попытки отправки не зарегистрированы'},en:{sent:'Sent · confirmed by Telegram',failed:'Sending failed',unconfirmed:'Sending unconfirmed',pending:'Pending',sending:'Sending',journal:'Telegram log',refresh:'Refresh',historic:'No receipt was recorded for this historical request',hint:'Telegram confirmation means message acceptance, not that the recipient read it',error:'Could not load the log',empty:'No recorded attempts'},uz:{sent:'Yuborildi · Telegram tasdiqladi',failed:'Yuborishda xatolik',unconfirmed:'Yuborish tasdiqlanmadi',pending:'Yuborish kutilmoqda',sending:'Yuborilmoqda',journal:'Telegram jurnali',refresh:'Yangilash',historic:'Bu so‘rov uchun avval tasdiq saqlanmagan',hint:'Telegram tasdig‘i xabar qabul qilinganini bildiradi, o‘qilganini emas',error:'Jurnalni yuklab bo‘lmadi',empty:'Yuborish urinishlari qayd etilmagan'}};
 const c=copy[lang]||copy.ru;
 const [detail,setDetail]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const row=detail||delivery||{status:'unconfirmed',historical:true};
 const load=async()=>{setBusy(true);setError('');try{setDetail(await apiGet(`/api/requests/${requestId}/telegram-delivery`,'provider'));}catch{setError(c.error);}finally{setBusy(false);}};
 const date=value=>value?new Date(value).toLocaleString():'';
 return <details className="my-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm" onToggle={event=>{if(event.currentTarget.open&&!detail&&!busy)load();}}>
  <summary className="cursor-pointer"><span className={row.status==='sent'?'text-emerald-700':row.status==='failed'?'text-red-700':'text-slate-600'}>Telegram: {c[row.status]||c.unconfirmed}</span><span className="ml-3 text-xs underline">{c.journal}</span></summary>
  <div className="mt-3 space-y-2">
   <p className="text-xs text-slate-500">{row.historical?c.historic:c.hint}</p>
   {row.telegram_message_id&&<p>Bot #{row.bot_id} · Message #{row.telegram_message_id} · {date(row.sent_at)}</p>}
   {row.error_code&&<p className="text-red-700">{row.error_code}: {row.error_description}</p>}
   {detail?.attempts?.map(a=><div key={a.id} className="rounded border bg-white p-2"><div>{date(a.started_at)} · Bot #{a.bot_id} ({a.bot_key}) · {a.stage}</div><div>{c[a.status]||a.status}{a.telegram_message_id?` · Message #${a.telegram_message_id}`:''}</div>{a.error_code&&<div className="text-red-700">{a.error_code}: {a.error_description}</div>}</div>)}
   {detail&&!detail.attempts?.length&&<p>{c.empty}</p>}
   {error&&<p role="alert" className="text-red-700">{error}</p>}
   <button type="button" onClick={load} disabled={busy} className="rounded border bg-white px-3 py-1 disabled:opacity-50">{busy?'…':c.refresh}</button>
  </div>
 </details>;
}
