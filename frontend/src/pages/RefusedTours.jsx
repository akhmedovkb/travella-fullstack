import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import PublicOfferLinks from '../components/PublicOfferLinks';
import {REFUSED_TOURS_PATH, refusedToursContent, loadRefusedTours, selectRefusedTours} from '../../../shared/refusedTours';

export default function RefusedTours() {
  const {i18n} = useTranslation();
  const lang = (i18n.resolvedLanguage || 'ru').split('-')[0];
  const c = refusedToursContent(lang);
  const [state, setState] = useState(() => {
    try {
      const initial = JSON.parse(document.getElementById('travella-seo-data')?.textContent || '{}');
      if (initial.path === REFUSED_TOURS_PATH) return {items: initial.offers || [], loading: false};
    } catch { /* Load the public catalogue below. */ }
    return {items: [], loading: true};
  });
  useEffect(() => {
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const items = await loadRefusedTours(async after => {
          const response = await fetch('/api/seo/services?limit=500&after=' + after, {signal: controller.signal});
          if (!response.ok) throw new Error('OFFERS_UNAVAILABLE');
          return response.json();
        });
        if (!controller.signal.aborted) setState({items, loading: false});
      } catch {
        if (!controller.signal.aborted) setState(previous => ({...previous, loading: false, error: true}));
      }
    };
    refresh();
    const timer = setInterval(refresh, 60000);
    return () => {controller.abort(); clearInterval(timer);};
  }, []);
  const items = selectRefusedTours(state.items);
  return <main className="max-w-6xl mx-auto p-4 sm:p-8">
    <Link to="/" className="text-slate-700 underline">← {c.back}</Link>
    <header className="mt-6 rounded-2xl bg-[#FFEAD2] p-6 sm:p-8">
      <p className="text-sm font-bold">Travella Marketplace</p>
      <h1 className="mt-2 text-3xl font-bold sm:text-4xl">{c.title}</h1>
      <p className="mt-4 max-w-3xl leading-7">{c.intro}</p>
    </header>
    {state.error && <p role="status" className="my-6 text-slate-600">{c.error}</p>}
    {items.length ? <PublicOfferLinks items={items} title={c.offers} lang={lang} detailed />
      : <p role="status" className="my-8">{state.loading ? c.loading : state.error ? '' : c.empty}</p>}
    <section className="mt-10 mb-8"><h2 className="text-2xl font-bold">{c.faqTitle}</h2>
      <dl className="mt-5 space-y-6">{c.faq.map(([question, answer]) => <div key={question}>
        <dt className="font-bold">{question}</dt><dd className="mt-2 text-slate-600 leading-7">{answer}</dd>
      </div>)}</dl>
    </section>
  </main>;
}
