import React,{useState} from 'react';
import {Bell,ChartNoAxesCombined,MapPin,Search} from 'lucide-react';

export default function SeoInsights({data,lang}){
 const [engine,select]=useState('google'),[days,period]=useState(7),[filter,search]=useState(''),[locale,language]=useState('ru');
 const t=(ru,uz,en)=>({ru,uz,en}[lang]||ru);
 if(!data?.insights)return null;
 const {daily,catalogue,alerts,issues}=data.insights;
 const history=daily.filter(r=>r.engine===engine);
 const now=history[0],previous=now&&history.find(r=>r.day===new Date(Date.parse(now.day)-days*86400000).toISOString().slice(0,10));
 const current=now?.metrics||{},prior=previous?.metrics||{};
 const fmt=n=>n==null?'—':n.toLocaleString(lang,{maximumFractionDigits:2});
 const delta=(n,p,invert=false)=>{
  if(n==null||p==null)return <small className="text-slate-500">—</small>;
  const d=+(n-p).toFixed(2);
  return <small className={d===0?'text-slate-500':(invert?d<0:d>0)?'text-emerald-700':'text-rose-700'}>{d>0?'+':''}{fmt(d)}</small>
 };
 const group=data.queue.filter(x=>x.engine===engine);
 const pages=group.filter(x=>new URL(x.url).pathname.startsWith('/'+locale)&&!x.url.includes('/services/'));
 const button='rounded-lg px-3 py-2 text-sm font-semibold aria-pressed:bg-slate-950 aria-pressed:text-white';
 const fields={clicks:t('Клики','Kliklar','Clicks'),impressions:t('Показы','Ko‘rsatishlar','Impressions'),position:t('Средняя позиция','O‘rtacha o‘rin','Avg. position'),indexed:engine==='google'?t('В индексе из очереди','Navbatdan indeksda','Indexed in queue'):t('В поиске по сайту','Qidiruvda','In search, sitewide')};
 const keywords=current.queries?.filter(x=>x.term.toLowerCase().includes(filter.trim().toLowerCase()));
 const states={indexed:t('В поиске','Qidiruvda','Indexed'),blocked:t('Заблокирован','Bloklangan','Blocked'),not_indexed:t('Вне индекса','Indeksda yo‘q','Not indexed'),unknown:t('Нет подтверждения','Tasdiqlanmagan','Unconfirmed')};
 return <section className="min-w-0 rounded-2xl border bg-white p-4 md:p-6 space-y-4">
 <div className="flex flex-wrap justify-between gap-3 items-center">
 <h2 className="flex gap-2 items-center font-bold text-lg"><ChartNoAxesCombined size={21} color="#ed571a"/>{t('Динамика поиска','Qidiruv dinamikasi','Search trends')}</h2>
 <div className="flex flex-wrap gap-2">{['google','yandex'].map((key,i)=><button className={button} key={key} aria-pressed={engine===key} onClick={()=>{select(key);search('')}}>{i?t('Яндекс','Yandex','Yandex'):'Google'}</button>)}
 <select aria-label={t('Сравнение','Taqqoslash','Compare')} className="border rounded-lg text-sm p-2" value={days} onChange={e=>period(+e.target.value)}>{[1,7,30].map((d,i)=><option value={d} key={d}>{[t('За день','1 kun','1 day'),t('За неделю','7 kun','7 days'),t('За 30 дней','30 kun','30 days')][i]}</option>)}</select></div></div>
 <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Object.entries(fields).map(([k,name])=><div key={k} className="bg-slate-50 rounded-xl p-3"><p className="text-sm text-slate-600">{name}</p><div className="flex flex-wrap items-baseline gap-2"><strong className="text-2xl">{fmt(current[k])}</strong>{delta(current[k],prior[k],k==='position')}</div></div>)}</div>
 <p className="text-xs text-slate-600">{t('Сравниваем снимки отчёта за 28 дней. Для позиции меньше — лучше.','28 kunlik hisobotlar solishtiriladi. Kichikroq o‘rin yaxshiroq.','Comparing rolling 28-day reports. Lower position is better.')} {now?.day} {previous?' ↔ '+previous.day:t('История сравнения ещё собирается.','Tarix yig‘ilmoqda.','Building comparison history.')}</p>
 <details className="border-t pt-3"><summary className="cursor-pointer font-semibold"><Search className="inline mr-2" size={17}/>{t('Поисковые запросы · 7 дней','So‘rovlar · 7 kun','Search terms · 7 days')} · {fmt(current.queries?.length)}</summary>
 {current.queries?.length>0?<><input type="search" className="border p-2 w-full rounded-lg my-3" placeholder={t('Найти запрос','So‘rov qidirish','Find a query')} value={filter} onChange={e=>search(e.target.value)}/>
 <div className="overflow-auto max-h-80"><table className="w-full text-left text-sm"><thead className="sticky top-0 bg-slate-50"><tr>{[t('Запрос','So‘rov','Query'),fields.clicks,fields.impressions,fields.position].map(v=><th className="p-2" key={v}>{v}</th>)}</tr></thead>
 <tbody>{keywords.map(x=><tr className="border-t" key={x.term}><td className="p-2">{x.term}</td>{['clicks','impressions','position'].map(k=><td key={k} className="p-2">{fmt(x[k])} {delta(x[k],prior.queries?.find(y=>y.term===x.term)?.[k],k==='position')}</td>)}</tr>)}</tbody></table></div></>:<p className="my-3 text-sm">{current.queries===null?t('Ошибка получения запросов','So‘rovlarni olishda xato','Query API failed'):t('Запросов пока нет','Hozircha so‘rov yo‘q','No queries yet')}</p>}</details>
 <details className="border-t pt-3"><summary className="cursor-pointer font-semibold"><MapPin className="inline mr-2" size={17}/>{t('Основные страницы и направления','Asosiy sahifalar va yo‘nalishlar','Landing pages and destinations')}</summary>
 <div className="my-2">{['ru','uz','en'].map(k=><button className={button} key={k} aria-pressed={locale===k} onClick={()=>language(k)}>{k.toUpperCase()}</button>)}</div>
 {pages.map(x=><div key={x.url} className="flex flex-wrap justify-between gap-2 border-t py-2 text-sm"><a className="underline break-all" href={x.url} target="_blank" rel="noreferrer">{new URL(x.url).pathname}</a><span title={x.api_reason} className={x.api_status==='indexed'?'text-emerald-700':'text-slate-600'}>{states[x.api_status]||t('В очереди','Navbatda','Queued')}</span></div>)}</details>
 <div className="rounded-xl bg-slate-950 text-white text-sm flex justify-between flex-wrap gap-3 p-4">
 <span>{t('Автоочередь','Avtomatik navbat','Auto queue')} · {catalogue?catalogue.active+' URL · '+new Date(catalogue.at).toLocaleString(lang,{timeZone:'Asia/Tashkent'}):t('Первая сверка ожидается','Tekshiruv kutilmoqda','Awaiting first sync')}</span>
 <span><Bell className="inline mr-1" size={16}/>Telegram · {alerts?t('Настроен','Sozlangan','Configured'):t('Не настроен','Sozlanmagan','Not configured')}</span></div>
 {issues.map(x=><p className="rounded-lg p-2 bg-orange-50 text-orange-900 text-sm" key={x.kind}>{x.kind} · {x.sent_at?t('Уведомление отправлено','Xabar yuborildi','Alert sent'):t('Нет подтверждения отправки','Xabar tasdiqlanmagan','Alert unconfirmed')}</p>)}
 </section>
}