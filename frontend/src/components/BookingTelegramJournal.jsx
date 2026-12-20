import { useTranslation } from 'react-i18next';
import { CheckCheck, ChevronDown, CircleAlert, Send } from 'lucide-react';

export default function BookingTelegramJournal({ entries }) {
  const { t, i18n } = useTranslation();
  const label = key => t('booking_journal.' + key);
  const latest = entries?.[0];
  const status = latest?.status || (entries === null ? 'unavailable' : 'empty');
  const ok = status === 'accepted';
  const warning = ['failed', 'unconfirmed', 'unavailable'].includes(status);
  const Icon = ok ? CheckCheck : warning ? CircleAlert : Send;
  const format = latest && new Intl.DateTimeFormat(i18n.resolvedLanguage || 'ru', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
    timeZoneName: 'short',
  });
  return (
    <details className="group my-3 min-w-0 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-700" data-booking-journal={status}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl px-3 py-2.5 focus-visible:outline-orange-500">
        <span className="inline-flex items-center gap-2 font-semibold">
          <Send size={15} aria-hidden="true" className="text-sky-600" />{label('title')}
        </span>
        <span className={`inline-flex items-center gap-1 text-xs font-semibold ${ok ? 'text-emerald-700' : warning ? 'text-amber-800' : 'text-slate-500'}`}>
          {Icon !== Send && <Icon size={16} aria-hidden="true" />}{label(status)}
        </span>
        <ChevronDown aria-hidden="true" size={16} className="ml-auto group-open:rotate-180" />
      </summary>
      <div className="border-t border-slate-200 px-3 py-2 text-xs leading-5">
        <p className="text-slate-500">{label('hint')}</p>
        {entries?.map((entry, index) => (
          <div key={index} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-200 py-2 last:border-0">
            <time dateTime={entry.created_at}>{format.format(new Date(entry.created_at))}</time>
            <span className="font-semibold">{entry.bot_username ? '@' + entry.bot_username : entry.bot ? label(entry.bot) : 'Telegram'}</span>
            {entry.resend && <span>{label('resend')}</span>}
            {entries.length > 1 && <span>{label(entry.status)}</span>}
            {entry.message_id && <span className="font-semibold">{label('message')} <bdi>{entry.message_id}</bdi></span>}
            {entry.reason && <span className="text-amber-800">{label(entry.reason)}</span>}
          </div>
        ))}
      </div>
    </details>
  );
}
