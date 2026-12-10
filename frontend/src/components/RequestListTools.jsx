import React,{useMemo,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {Search,X,Inbox,CheckCheck,Clock3} from 'lucide-react';

export function useRequestFilters(items){
 const [query,setQuery]=useState(''),[status,setStatus]=useState('all'),[delivery,setDelivery]=useState('all'),[sort,setSort]=useState('newest');
 const filtered=useMemo(()=>items.filter(r=>{
  const text=[r.id,r.service?.title,r.service_title,r.note,r.client?.name,r.provider?.name,r.client?.phone,r.provider?.phone].filter(Boolean).join(' ').toLocaleLowerCase();
  return text.includes(query.trim().toLocaleLowerCase())&&(status==='all'||(r.status||'new')===status)&&(delivery==='all'||(r.telegram_delivery?.status||'unconfirmed')===delivery);
 }).sort((a,b)=>(new Date(b.created_at)-new Date(a.created_at))*(sort==='oldest'?-1:1)),[items,query,status,delivery,sort]);
 const reset=()=>{setQuery('');setStatus('all');setDelivery('all');setSort('newest');};
 return {query,setQuery,status,setStatus,delivery,setDelivery,sort,setSort,filtered,reset,active:!!query||status!=='all'||delivery!=='all'||sort!=='newest'};
}
export default function RequestListTools({items,filters}){
 const {t}=useTranslation();const w=key=>t('supplier_workspace_ui.'+key);
 return <div className="sp-request-tools">
  <div className="sp-request-metrics">{[[Inbox,items.length,'requests_count'],[Clock3,items.filter(r=>(r.status||'new')==='new').length,'new_count'],[CheckCheck,items.filter(r=>r.telegram_delivery?.status==='sent').length,'delivery_count']].map(([Icon,value,key])=><div key={key}><Icon size={18}/><strong>{value}</strong><span>{w(key)}</span></div>)}</div>
  <div className="sp-filterbar"><label className="sp-search"><Search size={17}/><input aria-label={w('search')} placeholder={w('search')} value={filters.query} onChange={e=>filters.setQuery(e.target.value)}/></label>
   <select aria-label={w('all_status')} value={filters.status} onChange={e=>filters.setStatus(e.target.value)}><option value="all">{w('all_status')}</option>{[...new Set(items.map(r=>r.status||'new'))].map(s=><option key={s} value={s}>{t('status.'+s,{defaultValue:s})}</option>)}</select>
   <select aria-label={w('all_delivery')} value={filters.delivery} onChange={e=>filters.setDelivery(e.target.value)}><option value="all">{w('all_delivery')}</option>{['sent','failed','unconfirmed','pending','sending'].map(s=><option key={s} value={s}>{w(s)==='supplier_workspace_ui.'+s?t('common.loading'):w(s)}</option>)}</select>
   <select aria-label={w('newest')} value={filters.sort} onChange={e=>filters.setSort(e.target.value)}><option value="newest">{w('newest')}</option><option value="oldest">{w('oldest')}</option></select>
  </div><div className="sp-filter-meta"><span aria-live="polite">{t('supplier_workspace_ui.results',{count:filters.filtered.length,total:items.length})}</span>{filters.active&&<button type="button" onClick={filters.reset}><X size={14}/>{w('reset')}</button>}</div>
 </div>;
}
export function RequestEmpty({reset}){const {t}=useTranslation();return <div className="sp-empty"><Search size={26}/><h4>{t('supplier_workspace_ui.no_results')}</h4><p>{t('supplier_workspace_ui.no_results_hint')}</p><button type="button" onClick={reset}>{t('supplier_workspace_ui.reset')}</button></div>;}
