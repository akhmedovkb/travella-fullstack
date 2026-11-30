import {useEffect,useState} from 'react';
export default function usePublicOffers(providerId=null){
 const [items,setItems]=useState(()=>{try{const initial=JSON.parse(document.getElementById('travella-seo-data')?.textContent||'{}');return providerId?(initial.provider?.id===providerId?initial.provider.services||[]:[]):initial.offers||[];}catch{return [];}});
 useEffect(()=>{const controller=new AbortController();if(providerId)setItems([]);
 const url=providerId?'/api/seo/providers/'+providerId:'/api/seo/services?limit=500';
 fetch(url,{signal:controller.signal}).then(r=>r.ok?r.json():null).then(data=>{if(!controller.signal.aborted)setItems(providerId?data?.item?.services||[]:data?.items||[]);}).catch(()=>{});
 return()=>controller.abort();},[providerId]);return items;
}
