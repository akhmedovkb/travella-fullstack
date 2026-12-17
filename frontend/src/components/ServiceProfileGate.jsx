import React, { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { apiGet } from '../api';

export default function ServiceProfileGate({ children }) {
  const { t } = useTranslation();
  const location = useLocation();
  const [result, setResult] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setResult(null); setError(false);
    apiGet('/api/providers/service-profile-readiness', 'provider')
      .then(value => { if (alive) setResult(value); })
      .catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, [location.pathname, attempt]);
  if (/\/(dashboard|provider)\/hotels(?:\/|$)/.test(location.pathname) && result && !result.canManageAccommodation) {
    return <Navigate replace to="/dashboard/services/tourbuilder?view=catalog" />;
  }
  if (result?.ready) return children;
  return <main className="mx-auto max-w-3xl px-4 py-10">
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <h1 className="text-2xl font-black text-slate-950">{t(error ? 'service_profile_gate.error' : result ? 'service_profile_gate.title' : 'loading')}</h1>
      {error ? <button type="button" className="mt-4 rounded-lg bg-slate-950 px-4 py-3 font-bold text-white" onClick={() => setAttempt(value => value + 1)}>{t('service_profile_gate.retry')}</button> : result && <>
        <p className="mt-3 text-slate-600">{t('service_profile_gate.hint')}</p>
        <ul className="mt-5 space-y-2">{result.missing.map(key => <li key={key} className="rounded-lg bg-amber-50 px-4 py-3 font-semibold text-amber-950">{t(`service_profile_gate.fields.${key}`)}</li>)}</ul>
        <Link to="/dashboard/profile" state={{ completeServiceProfile: true, returnTo: location.pathname + location.search }} className="mt-6 inline-flex rounded-lg bg-orange-600 px-5 py-3 font-bold text-white">{t('service_profile_gate.complete')}</Link>
        <p className="mt-3 text-sm text-slate-500">{t('service_profile_gate.preserved')}</p>
      </>}
    </section>
  </main>;
}
