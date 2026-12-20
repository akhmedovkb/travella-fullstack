import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BellOff } from 'lucide-react';
import { apiGet, apiPost } from '../api';

export default function BookingTelegramWarning({ role, clientLink }) {
  const { t } = useTranslation();
  const label = key => t('booking_journal.' + key);
  const [state, setState] = useState(null);
  const [testInbox, setTestInbox] = useState();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [linkError, setLinkError] = useState(false);

  useEffect(() => {
    let active = true;
    setBusy(true);
    apiGet('/api/bookings/telegram/status', role, {cache:'no-store'})
      .then(data => { if (active) {
        setState(data?.state || 'unknown');
        setTestInbox(data?.testInbox);
      } })
      .catch(() => { if (active) setState('unknown'); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [role, attempt]);

  async function connect() {
    setLinkError(false);
    setBusy(true);
    try {
      const { payload } = await apiGet('/api/providers/telegram-link', 'provider', {cache:'no-store'});
      if (!payload) throw new Error();
      window.location.assign('https://t.me/travella_uz_bot?start=' + encodeURIComponent(payload));
    } catch { setLinkError(true); }
    finally { setBusy(false); }
  }

  async function toggle() {
    setLinkError(false);
    setBusy(true);
    try {
      const result = await apiPost('/api/bookings/telegram/test-inbox', { enabled: !testInbox }, 'provider');
      if (typeof result.enabled !== 'boolean') throw new Error();
      setTestInbox(result.enabled);
    } catch { setLinkError(true); }
    finally { setBusy(false); }
  }

  if (state === 'forwarded' || (state === 'linked' && typeof testInbox === 'boolean')) {
    const owner = state === 'linked';
    return (
      <aside data-booking-telegram={state} className="my-4 flex flex-wrap items-center gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-slate-900">
        <div className="min-w-[12rem] flex-1">
          <strong>{label(owner ? 'test_inbox' : 'test_delivery')}</strong>
          <p className="mt-1 text-slate-700">{label(owner ? 'test_hint' : 'forwarded_hint')}</p>
          {linkError && <p role="alert">{label('test_error')}</p>}
        </div>
        {owner && <button type="button" role="switch" aria-checked={testInbox} aria-label={label('test_inbox')}
          disabled={busy} onClick={toggle} className={`flex items-center gap-2 rounded-full px-4 py-2 font-semibold text-white disabled:opacity-60 ${testInbox ? 'bg-emerald-700' : 'bg-slate-600'}`}>
          {label(testInbox ? 'test_on' : 'test_off')}
        </button>}
      </aside>
    );
  }
  if (!state || state === 'linked') return null;
  const action = 'inline-flex items-center rounded-lg bg-sky-700 px-3 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-60';
  return (
    <aside role="status" data-booking-telegram={state} className="my-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
      <BellOff size={20} aria-hidden="true" />
      <div className="min-w-[12rem] flex-1">
        <strong>{label('connection_' + state)}</strong>
        {state !== 'unknown' && <p className="mt-1">{label('connection_hint')}</p>}
        {linkError && <p>{label('connection_error')}</p>}
      </div>
      {state !== 'unknown' && (role === 'provider'
        ? <button type="button" className={action} disabled={busy} onClick={connect}>{label('connect')}</button>
        : clientLink && <a href={clientLink} target="_blank" rel="noreferrer" className={action}>{label('connect')}</a>)}
      <button type="button" disabled={busy} className="rounded-lg px-3 py-2 font-semibold underline disabled:opacity-60"
        onClick={() => { setLinkError(false); setAttempt(n => n + 1); }}>{label('check')}</button>
    </aside>
  );
}
