import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { flightsContent } from '../../../shared/flights';

export default function Flights() {
  const { i18n } = useTranslation();
  const copy = flightsContent((i18n.resolvedLanguage || 'ru').split('-')[0]);
  const frame = useRef(null);
  const observer = useRef(null);
  const [height, setHeight] = useState(720);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => () => observer.current?.disconnect(), []);

  function onLoad() {
    observer.current?.disconnect();
    const body = frame.current?.contentDocument?.body;
    if (!body) return;
    const resize = () => setHeight(Math.max(720, Math.ceil(body.getBoundingClientRect().height) + 32));
    observer.current = new ResizeObserver(resize);
    observer.current.observe(body);
    resize();
    setLoaded(true);
  }

  return (
    <section className="mx-auto max-w-7xl py-6">
      <h1 className="text-3xl font-bold text-slate-900">{copy.title}</h1>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">{copy.intro}</p>
      <div className="mt-6 overflow-hidden rounded-2xl bg-white p-3 sm:p-5">
        {!loaded && <p role="status" className="p-4 text-slate-500">{copy.loading}</p>}
        <iframe ref={frame} src="/flight-search.html" title={copy.title} onLoad={onLoad}
          style={{ width: '100%', height, border: 0, display: 'block' }} />
      </div>
    </section>
  );
}
