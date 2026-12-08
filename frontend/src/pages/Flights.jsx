import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { flightsContent } from '../../../shared/flights';

export default function Flights() {
  const { i18n } = useTranslation();
  const copy = flightsContent((i18n.resolvedLanguage || 'ru').split('-')[0]);
  const [loaded, setLoaded] = useState(false);

  return (
    <section className="mx-auto max-w-7xl py-6">
      <h1 className="text-3xl font-bold text-slate-900">{copy.title}</h1>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">{copy.intro}</p>
      <div className="-mx-4 mt-6 overflow-hidden bg-white sm:mx-0 sm:rounded-2xl sm:p-5">
        {!loaded && <p role="status" className="p-4 text-slate-500">{copy.loading}</p>}
        {/* Vendor dialogs use the frame viewport on desktop as well as mobile. */}
        <iframe src="/flight-search.html" title={copy.title} onLoad={() => setLoaded(true)}
          style={{ width: '100%', height: 'calc(100dvh - 80px)', border: 0, display: 'block' }} />
      </div>
    </section>
  );
}
