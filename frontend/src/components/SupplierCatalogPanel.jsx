import React, { useMemo, useState } from 'react';
import {useTranslation} from 'react-i18next';
import {tariffStatus} from '../utils/supplierExperience';
import { ArrowRight, Building2, Bus, Camera, Check, ChevronRight, Compass, Layers3, MapPin, Plus, RefreshCw, Search, ShieldCheck, Sparkles, Ticket, Users, Utensils, X } from 'lucide-react';

const icons = {catalog_hotels:Building2, catalog_transport:Bus, catalog_guides:Users, catalog_meals:Utensils, catalog_tickets:Ticket, catalog_excursions:Compass, catalog_media:Camera, catalog_activities:Sparkles, author_values_6:Layers3, author_values_7:Users, author_values_8:ShieldCheck};
const words = language => (ru,en,uz) => language.startsWith('ru') ? ru : language.startsWith('uz') ? uz : en;

export function SupplierWorkspaceHeader({language,profile,rows,cities,view,onView,onRefresh,loading}) {
  const t=words(language),active=rows.filter(row=>['active','on_request'].includes(tariffStatus(row))).length;
  const tabs=[['catalog',t('Каталог услуг','Service catalogue','Xizmatlar katalogi'),null],['rates',t('Мои тарифы','My rates','Mening tariflarim'),rows.length],['create',t('Новый тариф','New rate','Yangi tarif'),null]];
  return <>
    <header className="sw-hero">
      <div className="sw-hero-copy">
        <span className="sw-eyebrow"><span/>TRAVELLA / {t('КАБИНЕТ ПОСТАВЩИКА','SUPPLIER WORKSPACE','YETKAZIB BERUVCHI KABINETI')}</span>
        <h2>{t('Услуги и тарифы','Services and rates','Xizmatlar va tariflar')}</h2>
        <p>{t('Ваши услуги — в маршрутах и авторских турах. Управляйте географией, ценами и доступностью.','Your services in itineraries and curated tours. Manage locations, prices and availability.','Xizmatlaringiz yo‘nalishlar va mualliflik turlarida. Hududlar, narxlar va mavjudlikni boshqaring.')}</p>
        <div className="sw-hero-actions"><button type="button" className="sw-primary" onClick={()=>onView('create')}><Plus size={17}/>{t('Добавить тариф','Add a rate','Tarif qo‘shish')}<ArrowRight size={16}/></button><button type="button" className="sw-refresh" onClick={onRefresh} disabled={loading} aria-label={t('Обновить каталог и тарифы','Refresh catalogue and rates','Katalog va tariflarni yangilash')}><RefreshCw size={17} className={loading?'animate-spin':''}/></button>{profile?.name&&<span className="sw-partner">{profile.name}</span>}</div>
      </div>
      <div className="sw-metrics" aria-label={t('Сводка услуг','Service summary','Xizmatlar xulosasi')}>
        {[[Layers3,rows.length,t('Всего тарифов','Total rates','Jami tariflar')],[ShieldCheck,active,t('Активны','Active','Faol')],[MapPin,cities.length,t('Городов в профиле','Profile cities','Profildagi shaharlar')]].map(([Icon,value,label])=><div key={label} className="sw-metric"><Icon size={18}/><strong>{value}</strong><span>{label}</span></div>)}
      </div>
    </header>
    <nav id="supplier-workspace-nav" className="sw-tabs" aria-label={t('Разделы услуг поставщика','Supplier service sections','Yetkazib beruvchi xizmatlari bo‘limlari')}>{tabs.map(([key,label,count])=><button key={key} type="button" aria-pressed={view===key} onClick={()=>onView(key)}>{key==='create'?<Plus size={16}/>:key==='catalog'?<Layers3 size={16}/>:<ShieldCheck size={16}/>}<span>{label}</span>{count!==null&&<b>{count}</b>}</button>)}</nav>
  </>;
}

export default function SupplierCatalogPanel({language,groups,rows,canonical,label,onCreate,onRates,accommodation}) {
  const {t:translate}=useTranslation();
  const t=words(language),[selected,setSelected]=useState(groups[0]?.id||''),[query,setQuery]=useState('');
  const existing=useMemo(()=>{const map=new Map();for(const row of rows){const id=canonical(row.category,row);const entries=map.get(id)||[];entries.push(row);map.set(id,entries);}return map;},[rows,canonical]);
  const group=groups.find(item=>item.id===selected)||groups[0];
  const matches=useMemo(()=>{const text=query.trim().toLocaleLowerCase();return (text?groups:[group]).filter(Boolean).flatMap(g=>g.services.filter(service=>!text||`${label(service.id)} ${g.labels?.[language.slice(0,2)]||g.label}`.toLocaleLowerCase().includes(text)).map(service=>({...service,group:g})));},[query,groups,group,label,language]);
  const groupName=g=>g.labels?.[language.slice(0,2)]||g.label;
  return <section className="sw-catalog" aria-label={t('Общий каталог услуг','Unified service catalogue','Umumiy xizmatlar katalogi')}>
    <div className="sw-catalog-intro"><div><span className="sw-kicker">{t('ЕДИНЫЙ КАТАЛОГ','UNIFIED CATALOGUE','YAGONA KATALOG')}</span><h3>{t('Что вы предоставляете?','What do you provide?','Qanday xizmatlar taqdim etasiz?')}</h3><p>{t('Выберите услугу и настройте тариф. Сохранённые предложения появятся здесь со статусом.','Choose a service and set up a rate. Saved offers appear here with their status.','Xizmatni tanlang va tarifni sozlang. Saqlangan takliflar holati bilan shu yerda ko‘rinadi.')}</p></div><label className="sw-search"><Search size={18}/><input type="search" value={query} onChange={event=>setQuery(event.target.value)} aria-label={t('Поиск по каталогу услуг','Search the service catalogue','Xizmatlar katalogidan qidirish')} placeholder={t('Найти услугу…','Find a service…','Xizmatni topish…')}/>{query&&<button type="button" onClick={()=>setQuery('')} aria-label={t('Очистить поиск','Clear search','Qidiruvni tozalash')}><X size={16}/></button>}</label></div>
    <div className="sw-catalog-layout">
      <nav className="sw-categories" aria-label={t('Категории услуг','Service categories','Xizmat toifalari')}>
        <div className="sw-category-caption">{t('КАТЕГОРИИ','CATEGORIES','TOIFALAR')}<span>{groups.length}</span></div>
        {groups.map((g,index)=>{const Icon=icons[g.id]||Layers3,active=g.services.filter(s=>existing.get(s.id)?.some(row=>row.is_active)).length;return <button key={g.id} type="button" aria-pressed={!query&&group?.id===g.id} onClick={()=>{setSelected(g.id);setQuery('');}}><span className="sw-category-number">{String(index+1).padStart(2,'0')}</span><Icon size={17}/><span className="sw-category-label">{groupName(g)}</span><span className="sw-category-count" title={t('Активных типов / всего типов','Active types / total types','Faol turlar / jami turlar')}>{g.id==='catalog_hotels'?t('Объекты','Properties','Obyektlar'):<>{active}<small>/{g.services.length}</small></>}</span></button>;})}
        <p className="sw-category-help"><span className="sw-status-dot"/>{t('Счётчик: активные типы услуг / все типы','Count: active service types / all types','Hisob: faol xizmat turlari / barcha turlar')}</p>
      </nav>
      <div className="sw-services">{!query&&group?.id==='catalog_hotels'?accommodation:<><div className="sw-services-heading"><div><span className="sw-kicker">{query?t('ПОИСК ПО ВСЕМ КАТЕГОРИЯМ','SEARCH ALL CATEGORIES','BARCHA TOIFALARDAN QIDIRISH'):t('ВЫБЕРИТЕ УСЛУГУ','SELECT A SERVICE','XIZMATNI TANLANG')}</span><h4>{query?t('Результаты поиска','Search results','Qidiruv natijalari'):group&&groupName(group)}</h4></div><span className="sw-result-count">{matches.length}</span></div>
        {query&&matches.some(s=>s.group.id==='catalog_hotels')&&accommodation}
        {matches.filter(s=>s.group.id!=='catalog_hotels').length?<div className="sw-service-grid">{matches.filter(s=>s.group.id!=='catalog_hotels').map(service=>{const saved=existing.get(service.id)||[],active=saved.filter(row=>['active','on_request'].includes(tariffStatus(row))).length,status=saved.length?tariffStatus(saved.find(row=>['active','on_request'].includes(tariffStatus(row)))||saved[0]):null,Icon=icons[service.group.id]||Layers3;return <article className={`sw-service-card ${active?'is-active':''}`} key={service.id}><div className="sw-service-top"><span className="sw-service-icon"><Icon size={20}/></span><span className={`sw-service-status ${active?'is-active':saved.length?'is-paused':''}`}>{status?translate('supplier_ux.status.'+status):t('Нет тарифа','No rate','Tarif yo‘q')}</span></div><h5>{label(service.id)}</h5><p>{query?groupName(service.group):t('Тарифы по городам, датам и условиям','Rates by city, dates and terms','Shahar, sana va shartlar bo‘yicha tariflar')}</p><div className="sw-service-footer">{saved.length?<button type="button" className="sw-existing-rate" onClick={()=>onRates(service,service.group)}>{t('Тарифов','Rates','Tariflar')}: <b>{saved.length}</b><ChevronRight size={15}/></button>:<span className="sw-no-rate">{t('Настройте первый тариф','Set up your first rate','Birinchi tarifni sozlang')}</span>}<button type="button" className="sw-add-service" onClick={()=>onCreate(service,service.group)} aria-label={`${t('Добавить тариф','Add a rate','Tarif qo‘shish')} · ${label(service.id)}`}><Plus size={15}/>{t('Добавить','Add','Qo‘shish')}</button></div></article>;})}</div>:matches.some(s=>s.group.id==='catalog_hotels')?null:<div className="sw-catalog-empty"><Search size={30}/><h4>{t('Услуги не найдены','No services found','Xizmatlar topilmadi')}</h4><p>{t('Попробуйте другое название или выберите категорию слева.','Try another name or choose a category.','Boshqa nomni sinab ko‘ring yoki toifani tanlang.')}</p><button type="button" onClick={()=>setQuery('')}>{t('Сбросить поиск','Clear search','Qidiruvni tozalash')}</button></div>}
      </>}
      </div>
    </div>
  </section>;
}
