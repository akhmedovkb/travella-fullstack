import { useEffect, useRef, useState } from 'react';
import { apiPost } from '../api';
import { useTranslation } from 'react-i18next';
import { CheckCheck, ChevronDown, CircleAlert, Send } from 'lucide-react';

function history(entries, tour) {
  if (!tour || !entries) return entries;
  return entries.filter(e => ['telegram_claimed', 'telegram_retry'].includes(e.event))
    .reverse().map(({ id, created_at, event, details: d }) => ({
      id, created_at, resend: event === 'telegram_retry',
      bot: d?.bot_key || 'main', bot_username: d?.bot_username,
      status: d?.status === 'sent' ? (d.message_id ? 'accepted' : 'unconfirmed') : d?.status || 'pending',
      message_id: d?.status === 'sent' ? d.message_id : null,
      reason: d?.error_code === 'disabled' ? 'disabled' : d?.status === 'skipped' ? 'not_linked' : d?.status === 'failed' ? 'unavailable' : null,
    }));
}

export default function BookingTelegramJournal({ entries: source, booking, role, tour = false }) {
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const lock = useRef(false);
  const original = history(source, tour);
  const entries = result && result.previous === original?.[0]?.id ? result.entries : original;
  const expiry = !tour && booking.test_expiry_retry && booking.status === 'cancelled_unpaid';
  const attempts = expiry ? entries?.filter(e => e.action === 'expired' && e.target === 'requester') : entries;
  const head = attempts?.[0];
  const active = tour ? booking.status === 'requested' && Date.parse(booking.hold_until) > Date.now() : booking.status === 'pending';
  const retryable = (active || expiry) && role && head?.id && attempts.every(e => ['failed', 'skipped'].includes(e.status));
  const expires = retryable && head.resend ? Date.parse(head.created_at) + 60000 : 0;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!expires || expires <= Date.now()) {
      setNow(Date.now());
      return;
    }
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= expires) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [expires]);
  const wait = Math.max(0, Math.ceil((expires - now) / 1000));

  async function retry() {
    if (lock.current || !retryable || wait) return;
    lock.current = true;
    setBusy(true);
    setProblem('');
    try {
      const base = tour ? '/api/author-tour-sales/bookings' : '/api/bookings';
      const data = await apiPost(`${base}/${booking.id}/telegram/${expiry ? 'retry-expiry' : 'retry'}`, {attempt_id: head.id}, role);
      const next = history(data.entries, tour);
      if (!next?.length || next[0].id === head.id) throw new Error('Missing retry result');
      setResult({previous: original[0].id, entries: next});
      setNow(Date.now());
    } catch (err) {
      setProblem(err.status === 429 ? 'slow_down' : 'refresh');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const { t, i18n } = useTranslation();
  const label = key => t('booking_journal.' + key);
  const event = !tour && ({
    awaiting_payment: 'confirmed', confirmed: 'confirmed', accepted: 'confirmed',
    rejected: 'rejected', cancelled: 'cancelled', cancelled_unpaid: 'expired', expired: 'expired', paid: 'paid',
  })[booking.status];
  const current = event ? entries?.filter(e => e.action === event ||
    (event === 'confirmed' && ['accepted_offer','paid'].includes(e.action)) ||
    (event === 'cancelled' && ['cancelled_provider','cancelled_requester','expired'].includes(e.action))) : entries;
  // A receipt for a new request does not prove that the buyer was notified afterwards.
  const missing = event && Array.isArray(entries) && !current.length;
  const latest = current?.find(e => e.action === current[0].action && e.target === 'requester') || current?.[0];
  const describe = e => label('action_' + (e.action || 'request')) + ' · ' + label('target_' + (e.target || 'provider'));
  const status = latest?.status || (entries === null ? 'unavailable' : 'empty');
  const ok = status === 'accepted';
  const warning = ['failed', 'skipped', 'unconfirmed', 'unavailable'].includes(status);
  const Icon = ok ? CheckCheck : warning ? CircleAlert : Send;
  const format = entries?.length && new Intl.DateTimeFormat(i18n.resolvedLanguage || 'ru', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
    timeZoneName: 'short',
  });
  return (
    <details className="group my-3 min-w-0 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-700" data-booking-journal={status}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl px-3 py-2.5 focus-visible:outline-orange-500">
        <span className="inline-flex items-center gap-2 font-semibold">
          <Send size={15} aria-hidden="true" className="text-sky-600" />{label('title')}
        </span>
        <span aria-live="polite" className={`inline-flex items-center gap-1 text-xs font-semibold ${ok ? 'text-emerald-700' : warning ? 'text-amber-800' : 'text-slate-500'}`}>
          {Icon !== Send && <Icon size={16} aria-hidden="true" />}{missing ? label('action_' + event) + ' · ' : latest ? describe(latest) + ' · ' : ''}{label(status)}
        </span>
        <ChevronDown aria-hidden="true" size={16} className="ml-auto group-open:rotate-180" />
      </summary>
      <div className="border-t border-slate-200 px-3 py-2 text-xs leading-5">
        <p className="text-slate-500">{label('log_hint')}</p>
        {missing && <p className="mt-2 rounded-lg bg-white p-2 font-semibold">{label('action_' + event)} · {label('empty')}</p>}
        {entries?.map((entry, index) => (
          <div key={index} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-200 py-2 last:border-0">
            <strong className="w-full text-slate-900">{describe(entry)}</strong>
            <time dateTime={entry.created_at}>{format.format(new Date(entry.created_at))}</time>
            <span className="font-semibold">{entry.bot_username ? '@' + entry.bot_username : entry.bot ? label(entry.bot) : 'Telegram'}</span>
            {entry.via_test && <span className="font-semibold text-sky-800">{label('test_delivery')}</span>}
            {entry.resend && <span>{label('resend')}</span>}
            <span className={entry.status === 'accepted' ? 'text-emerald-700' : 'text-amber-800'}>{label(entry.status)}</span>
            {entry.message_id && <span className="font-semibold">{label('message')} <bdi>{entry.message_id}</bdi></span>}
            {entry.reason && <span className="text-amber-800">{label(entry.reason)}</span>}
          </div>
        ))}
        {retryable && !problem && (
          <div className="flex flex-wrap items-center gap-3 py-2">
            <button type="button" disabled={busy || wait > 0} onClick={retry}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:cursor-wait disabled:opacity-60">
              <Send size={15} aria-hidden="true" />
              {label(busy ? 'sending' : 'retry')}{wait > 0 ? ' (' + wait + ')' : ''}
            </button>
            <span className="text-slate-600">{label(expiry ? 'expiry_hint' : 'retry_hint')}</span>
          </div>
        )}
        {problem && <p role="alert" className="py-2 font-medium text-amber-800">{label(problem)}</p>}
      </div>
    </details>
  );
}
