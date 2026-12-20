import React, {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import ResaleCatalogue from '../components/ResaleCatalogue';
import {REFUSED_TOURS_PATH, loadRefusedTours, selectRefusedTours} from '../../../shared/refusedTours';

import {resaleSchema} from '../../../shared/seo';
export default function RefusedTours() {
  const {i18n} = useTranslation();
  const lang = (i18n.resolvedLanguage || 'ru').split('-')[0];
  const [state, setState] = useState(() => {
    try {
      const initial = JSON.parse(document.getElementById('travella-seo-data')?.textContent || '{}');
      if (initial.path === REFUSED_TOURS_PATH) return {items: initial.offers || [], loading: false};
    } catch { /* Load the public catalogue below. */ }
    return {items: [], loading: true};
  });
  const [clock,setClock]=useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    let busy=false;
    const refresh = async () => {
      if(busy)return;
      busy=true;
      try {
        const items = await loadRefusedTours(async after => {
          const response = await fetch('/api/seo/services?limit=500&after=' + after, {signal: controller.signal});
          if (!response.ok) throw new Error('OFFERS_UNAVAILABLE');
          return response.json();
        });
        if (!controller.signal.aborted) setState({items, loading: false, refreshedAt:Date.now()});
      } catch {
        if (!controller.signal.aborted) setState(previous => ({...previous, loading: false, error: true}));
      } finally {busy=false;}
    };
    refresh();
    const timer = setInterval(refresh, 60000);
    return () => {controller.abort(); clearInterval(timer);};
  }, []);
  const items = selectRefusedTours(state.items,clock);
  useEffect(()=>{
    const el=document.createElement('script');
    el.type='application/ld+json';el.dataset.resale='true';
    el.textContent=JSON.stringify(resaleSchema(selectRefusedTours(state.items,clock),lang));
    document.head.appendChild(el);
    return ()=>el.remove();
  },[state.items,clock,lang]);
  return <ResaleCatalogue items={items} state={state} clock={clock} lang={lang}/>;
}
