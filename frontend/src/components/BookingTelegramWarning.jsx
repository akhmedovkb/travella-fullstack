import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BellOff } from 'lucide-react';
import { apiGet } from '../api';

export default function BookingTelegramWarning({ role, clientLink }) {
  const { t } = useTranslation();
  const label = key => t('booking_journal.' + key);
  const [state, setState] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [linkError, setLinkError] = useState(false);

  useEffect(() => {
    let active = true;
    setBusy(true);
    apiGet('/api/bookings/telegram/status', role, {cache:'no-store'})
      .then(data => { if (active) setState(data?.state || 'unknown'); })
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
