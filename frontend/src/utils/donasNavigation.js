import {useEffect} from 'react';
import {useLocation,useNavigate} from 'react-router-dom';

export const DONAS_ADMIN_BASE='/admin/donas-dosas';
export const TIKKA_BUSINESS_BASE='/tikka/manage/business';
export const isTikkaBusinessPath=path=>path===TIKKA_BUSINESS_BASE||path.startsWith(TIKKA_BUSINESS_BASE+'/');
export function useDonasBase(){return isTikkaBusinessPath(useLocation().pathname)?TIKKA_BUSINESS_BASE:DONAS_ADMIN_BASE;}

// Keep legacy links embedded in business content inside the installed app scope.
export function useTikkaBusinessNavigation(){
  const navigate=useNavigate();
  useEffect(()=>{
    const follow=event=>{
      if(event.defaultPrevented||event.button!==0)return;
      const link=event.target.closest?.('.tikka-app a[href]');
      if(!link||link.hasAttribute('download'))return;
      const url=new URL(link.href,window.location.href);
      if(url.origin!==window.location.origin)return;
      const path=url.pathname.replace(/^\/(?:ru|uz|en)(?=\/)/,'');
      if(path!==DONAS_ADMIN_BASE&&!path.startsWith(DONAS_ADMIN_BASE+'/'))return;
      event.preventDefault();
      navigate(TIKKA_BUSINESS_BASE+path.slice(DONAS_ADMIN_BASE.length)+url.search+url.hash);
    };
    // Bubble after the editors' capture handlers so unsaved-change guards still apply.
    document.addEventListener('click',follow);
    return()=>document.removeEventListener('click',follow);
  },[navigate]);
}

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
