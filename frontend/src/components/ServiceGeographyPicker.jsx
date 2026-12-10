import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiGet } from '../api';
import {cityIdentity} from '../utils/supplierExperience';

export default function ServiceGeographyPicker({ value, onChange }) {
  const { t,i18n }=useTranslation();
  const [countries,setCountries]=useState([]),[country,setCountry]=useState(''),[query,setQuery]=useState(''),[options,setOptions]=useState([]),[loading,setLoading]=useState(false),[error,setError]=useState(false);
  const [countryError,setCountryError]=useState(false),[retry,setRetry]=useState(0);
  const language=i18n.language.slice(0,2);
  const names=useMemo(()=>new Intl.DisplayNames([language==='uz'?'uz':language==='ru'?'ru':'en'],{type:'region'}),[language]);
  useEffect(()=>{let alive=true;setCountryError(false);apiGet('/api/geo/service-countries').then(rows=>{if(alive&&Array.isArray(rows))setCountries(rows);}).catch(()=>{if(alive)setCountryError(true);});return()=>{alive=false;};},[retry]);
  useEffect(()=>{
    let alive=true;const controller=new AbortController();
    setLoading(true);setOptions([]);setError(false);
    const timer=setTimeout(async()=>{try{
      const params=new URLSearchParams({country,q:query,lang:language});
      let rows=await apiGet('/api/geo/service-cities?'+params,false,{signal:controller.signal});
      if(query.trim().length>=2&&import.meta.env.VITE_GEONAMES_USERNAME){
        try {const params=new URLSearchParams({q:query,featureClass:'P',maxRows:'15',lang:'en',username:import.meta.env.VITE_GEONAMES_USERNAME,...(country?{country}:{})});const response=await fetch('https://secure.geonames.org/searchJSON?'+params,{signal:controller.signal});const data=await response.json();rows=[...rows,...(data.geonames||[]).map(row=>({value:row.name,label:row.name,country_code:row.countryCode}))];}catch{/* Local multilingual results remain available. */}
      }
      const selected=new Set(value.map(row=>cityIdentity(row.value)));
      const unique=new Map();for(const row of rows){const key=cityIdentity(row.value)+'|'+row.country_code;if(!selected.has(cityIdentity(row.value))&&!unique.has(key))unique.set(key,row);}
      if(alive)setOptions([...unique.values()]);
    }catch{if(alive)setError(true);}finally{if(alive)setLoading(false);}},300);
    return()=>{alive=false;clearTimeout(timer);controller.abort();};
  },[country,query,language,value,retry]);
  const add=row=>{if(!value.some(item=>cityIdentity(item.value)===cityIdentity(row.value)))onChange([...value,{value:row.value,label:row.value}]);setQuery('');};
  return <div className="se-geography"><div className="se-wizard-fields"><label>{t('supplier_ux.country')}<select value={country} onChange={event=>setCountry(event.target.value)}><option value="">{t('supplier_ux.all_countries')}</option>{countries.map(code=>({code,label:names.of(code)||code})).sort((a,b)=>a.label.localeCompare(b.label)).map(row=><option key={row.code} value={row.code}>{row.label}</option>)}</select></label><label>{t('supplier_ux.city')}<input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder={t('supplier_ux.city_search')}/></label></div>
    <div className="se-location-tags" aria-label={t('service_profile_gate.fields.location')}>{value.map(row=><span key={row.value}>{row.label}<button type="button" onClick={()=>onChange(value.filter(item=>item.value!==row.value))} aria-label={`${t('supplier_ux.remove')} ${row.label}`}>×</button></span>)}</div>
    <div aria-live="polite" className="se-help">{loading?t('loading'):error?t('supplier_ux.geo_error'):options.length?t('supplier_ux.choose_city'):t('supplier_ux.no_cities')}</div>
    {(countryError||error)&&<button type="button" className="mb-3 rounded-lg border px-3 py-2 text-sm font-bold" onClick={()=>setRetry(value=>value+1)}>{t("service_profile_gate.retry")}</button>}
    <ul className="se-city-options">{options.map(row=><li key={row.value+'|'+row.country_code}><button type="button" onClick={()=>add(row)}><span>{row.label}</span><small>{row.value} · {names.of(row.country_code)||row.country_code}</small><b>+</b></button></li>)}</ul>
    {!loading&&query.trim().length>=2&&!options.length&&<button type="button" onClick={()=>add({value:query.trim()})}>{t('supplier_ux.add_city',{city:query.trim()})}</button>}
  </div>;
}
