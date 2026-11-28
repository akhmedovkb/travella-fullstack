import {useEffect} from 'react';
import {useLocation} from 'react-router-dom';

export const DONAS_ADMIN_BASE='/admin/donas-dosas';
export const TIKKA_BUSINESS_BASE='/tikka/manage/business';
export const isTikkaBusinessPath=path=>path===TIKKA_BUSINESS_BASE||path.startsWith(TIKKA_BUSINESS_BASE+'/');
export function useDonasBase(){return isTikkaBusinessPath(useLocation().pathname)?TIKKA_BUSINESS_BASE:DONAS_ADMIN_BASE;}

// These editors already guard their own links. Guard the new app shell links too.
export function useDonasShellLeaveGuard(dirty){
  const base=useDonasBase();
  useEffect(()=>{
    if(!dirty||base!==TIKKA_BUSINESS_BASE)return;
    const guard=event=>{
      const link=event.target.closest?.('.tikka-app a[href]');
      if(!link||link.closest('.dk')||link.hasAttribute('download'))return;
      const next=new URL(link.href,window.location.href);
      if(next.pathname===window.location.pathname&&next.search===window.location.search)return;
      if(!window.confirm('Есть несохранённые изменения. Продолжить без сохранения?')){event.preventDefault();event.stopPropagation();}
    };
    document.addEventListener('click',guard,true);
    return()=>document.removeEventListener('click',guard,true);
  },[dirty,base]);
}

export function canAccessTikkaStaffPath(role,path){
  const normalized=path.replace(/\/+$/,'');
  if(role==='owner')return true;
  if(role==='manager')return ['/tikka/manage','/tikka/manage/menu'].includes(normalized);
  return role==='kitchen'&&normalized==='/tikka/manage';
}
