import React, { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { apiGet } from '../api';
import { authorTourText } from '../utils/authorTourText';
import { localizedTourSnapshot } from '../utils/authorTourContent';
import { CalendarDays, CheckCircle2, Users } from 'lucide-react';

const field = 'mt-1 block w-full rounded-xl border border-slate-300 bg-white p-3 text-base font-normal';
const price = (n) => Number(n).toLocaleString('ru-RU') + ' UZS';
export const buyerRole = () =>
  localStorage.getItem('clientToken')
    ? 'client'
    : localStorage.getItem('providerToken') || localStorage.getItem('token')
      ? 'provider'
      : null;
export const dateText = (iso, lang) =>
  new Date(iso.slice(0, 10) + 'T12:00:00Z').toLocaleDateString(lang, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

export function useTourOffers(serviceId, preferred) {
  const [state, setState] = useState({ loading: true });
  const [selected, choose] = useState('');
  const role = buyerRole();
  useEffect(() => {
    let active = true;
    setState({ loading: true });
    const url =
      '/api/author-tour-sales/' +
      (role ? '' : 'public/') +
      'departures?service_id=' +
      encodeURIComponent(serviceId);
    apiGet(url, role || false)
      .then((data) => {
        if (!active) return;
        const rows = data.filter(
          (d) => String(d.service_id) === String(serviceId) && d.remaining >= (d.pair_only ? 2 : 1),
        );
        choose(preferred ? rows.find((d) => d.id === preferred)?.id || '' : rows[0]?.id || '');
        setState({ rows });
      })
      .catch((error) => active && setState({ error: error.message }));
    return () => {
      active = false;
    };
  }, [serviceId, role, preferred]);
  return { ...state, role, choose, d: state.rows?.find((x) => x.id === selected) };
}

export function Programme({ snapshot }) {
  const { i18n } = useTranslation(),
    tr = authorTourText(i18n.language);
  const tour = localizedTourSnapshot(snapshot, i18n.language);
  return (
    <section className="space-y-4">
      <h2 className="text-2xl font-bold">{tr('Программа по дням', 'Daily itinerary')}</h2>
      {tour.days.map((day, i) => (
        <article key={i} className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="mb-2 flex items-center gap-3">
            <span className="rounded-full bg-orange-50 px-3 py-1 text-sm font-bold text-orange-800">
              {tr('День', 'Day')} {i + 1}
            </span>
            <strong>{day.city}</strong>
          </div>
          <p className="whitespace-pre-line leading-7 text-slate-700">
            {[day.morning, day.daytime, day.evening].filter(Boolean).join('\n')}
          </p>
        </article>
      ))}
      {[
        [tour.included, tr('Включено', 'Included')],
        [tour.excluded, tr('Не включено', 'Excluded')],
      ].map(([text, label]) =>
        text ? (
          <div key={label} className="whitespace-pre-line rounded-xl bg-slate-50 p-4">
            <strong className="mb-2 block">{label}</strong>
            {text}
          </div>
        ) : null,
      )}
    </section>
  );
}

import {FlightChoice,TourInterest} from './TourInterest';
export function OfferPanel({ offers, busy, onSubmit, onClose, initialPax = 1 }) {
  const { i18n } = useTranslation(),
    tr = authorTourText(i18n.language);
  const { d, role, rows, choose, loading, error } = offers;
  const loc = useLocation();
  if (loading) return <p role="status">{tr('Загрузка заездов…', 'Loading departures…')}</p>;
  if (error) return <p role="alert">{error}</p>;
  if (!rows.length) return <p role="status">{tr('Открытых заездов пока нет', 'No departures available')}</p>;
  const redirect = encodeURIComponent(loc.pathname + '?departure=' + d?.id + '&guests=' + initialPax);
  return (
    <div className="space-y-4 text-sm text-slate-800">
      <label className="block font-semibold">
        <CalendarDays size={17} className="mr-2 inline" />
        {tr('Выберите заезд', 'Choose departure')}
        <select
          className={field}
          value={d?.id || ''}
          disabled={busy}
          onChange={(e) => choose(e.target.value)}
        >
          {!d && (
            <option value="" disabled>
              {tr('Этот заезд недоступен. Выберите другой', 'Unavailable. Choose another date')}
            </option>
          )}
          {rows.map((x) => (
            <option key={x.id} value={x.id}>
              {dateText(x.start_date, i18n.language)} — {dateText(x.end_date, i18n.language)}
            </option>
          ))}
        </select>
      </label>
      {d?.mode==='interest'? <TourInterest key={d.id} {...{d,role,initialPax}}/>:d && (
        <>
          <div className="rounded-2xl bg-slate-950 p-5 text-white">
            <p className="flex items-center gap-2 text-sm">
              <Users size={16} />
              {d.pair_only
                ? tr('Свободных пар', 'Couples available')
                : tr('Свободных мест', 'Places available')}{' '}
              · {d.remaining / (d.pair_only ? 2 : 1)} / {d.capacity / (d.pair_only ? 2 : 1)}
            </p>
            <p className="mt-4 text-2xl font-bold">{price(d.unit_uzs * (d.pair_only ? 2 : 1))}</p>
            <p className="text-slate-300">
              {d.retail_uzs ? 'NET · ' : ''}
              {d.pair_only ? tr('за пару', 'per couple') : tr('за человека', 'per person')}
            </p>
            {!role && d.deposit_pct < 100 && (
              <p className="mt-2">
                {tr('Предоплата', 'Deposit')} {d.deposit_pct}% · {tr('Остаток до', 'Balance due by')}{' '}
                {dateText(d.balance_due, i18n.language)}
              </p>
            )}
            {d.retail_uzs && (
              <div className="mt-3 border-t border-slate-700 pt-3">
                {tr('Розница за человека', 'Retail per person')} · {price(d.retail_uzs)}
                <br />
                {tr('Комиссия за человека', 'Commission per person')} · {price(d.commission_uzs)}
              </div>
            )}
            {d.guaranteed_at ? (
              <p className="mt-3 text-emerald-300">
                <CheckCircle2 className="mr-1 inline" size={16} />
                {tr('Выезд гарантирован', 'Guaranteed departure')}
              </p>
            ) : d.minimum_pax > 0 ? (
              <p className="mt-3">
                {d.pair_only
                  ? tr('Минимум оплативших пар для гарантии выезда', 'Paid couples needed for guarantee')
                  : tr('Для гарантии нужно оплаченных мест', 'Paid places needed for guarantee')}{' '}
                · {d.minimum_pax / (d.pair_only ? 2 : 1)}
              </p>
            ) : null}
          </div>
          <details className="rounded-xl border p-3" open>
            <summary className="cursor-pointer font-bold">
              {tr('Условия заезда и отмены', 'Departure and cancellation terms')}
            </summary>
            <p className="mt-2 whitespace-pre-line">{d.terms}</p>
          </details>
          {role ? (
            <BookingForm
              key={d.id}
              d={d}
              busy={busy}
              initialPax={initialPax}
              onSubmit={onSubmit}
              onClose={onClose}
              tr={tr}
            />
          ) : (
            <div className="grid gap-2 text-center font-semibold">
              <Link
                className="rounded-xl bg-orange-600 p-3 text-white"
                to={'/client/login?redirect=' + redirect}
              >
                {tr('Войти и забронировать', 'Sign in to book')}
              </Link>
              <Link className="rounded-xl border p-3" to={'/login?redirect=' + redirect}>
                {tr('Войти как турагент', 'Sign in as an agent')}
              </Link>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function BookingForm({ d, busy, initialPax, onSubmit, onClose, tr }) {
  const step = d.pair_only ? 2 : 1;
  const [qty, setQty] = useState(Math.max(1, Math.ceil(Number(initialPax || step) / step)));
  const [names, setNames] = useState([]);
  const [key] = useState(() => crypto.randomUUID());
  const pax = qty * step;
  const [flight,setFlight]=useState(false);
  const unit=Math.round((Number(d.unit_uzs)+(flight?Number(d.air_uzs):0))*100)/100;
  const total = Math.round(pax * unit * 100) / 100;
  const first = Math.min(total, Math.max(0.01, Math.round(total * d.deposit_pct) / 100));
  const valid = Number.isInteger(pax) && pax >= step && pax <= d.remaining;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid || busy) return;
        const data = new FormData(e.currentTarget);
        onSubmit({
          departure: d,
          tourInput: {
            request_key: key,
            expected_unit_uzs: unit, flight,
            pax,
            travelers: names.slice(0, pax).map((v) => v.trim()),
            contact: data.get('contact'),
            note: data.get('note'),
            accept_terms: data.has('terms'),
          },
        });
      }}
    >
      <FlightChoice d={d} flight={flight} onChange={setFlight}/>
      <label className="block font-semibold">
        {d.pair_only
          ? tr('Количество пар', 'Number of couples')
          : tr('Количество туристов', 'Number of travelers')}
        <input
          className={field}
          value={qty}
          type="number"
          min={1}
          max={d.remaining / step}
          required
          onChange={(e) => setQty(e.target.value)}
        />
      </label>
      {!valid ? (
        <p role="alert">{tr('Проверьте количество мест', 'Check availability')}</p>
      ) : (
        Array.from({ length: pax }, (_, i) => (
          <label className="block" key={i}>
            {d.pair_only ? tr('Пара', 'Couple') + ' ' + (1 + Math.floor(i / 2)) + ' · ' : ''}
            {tr('ФИО туриста', 'Full name')} {i + 1}
            <input
              required
              minLength={3}
              maxLength={160}
              className={field}
              value={names[i] || ''}
              onChange={(e) => {
                const next = names.slice();
                next[i] = e.target.value;
                setNames(next);
              }}
            />
          </label>
        ))
      )}
      <label className="block">
        {tr('Телефон / email', 'Phone / email')}
        <input className={field} required name="contact" minLength={5} maxLength={300} />
      </label>
      <label className="block">
        {tr('Пожелания по размещению и питанию', 'Room and dietary requests')}
        <textarea className={field} name="note" maxLength={3000} rows={2} />
      </label>
      {valid && (
        <div aria-live="polite" className="space-y-1 rounded-xl bg-slate-100 p-4">
          <strong className="block text-lg">
            {d.commission_uzs>0?tr('Организатору', 'Due to organizer'):tr('Итого', 'Total')} · {price(total)}
          </strong>
          {d.commission_uzs > 0 && (
            <p>
              {tr('Цена для туристов','Retail total')} · {price(d.retail_uzs * pax)}<br/>
              {tr('Комиссия агента', 'Agent commission')} · {price(d.commission_uzs * pax)}
            </p>
          )}
          {d.deposit_pct < 100 && (
            <>
              <p>
                {tr('Предоплата', 'Deposit')} {d.deposit_pct}% · {price(first)}
              </p>
              <p>
                {tr('Остаток до', 'Balance due by')} {d.balance_due} · {price(total - first)}
              </p>
            </>
          )}
        </div>
      )}
      <p className="text-slate-600">
        {d.rehearsal ? tr('Тест без оплаты. Удержание до подтверждения — 24 часа, после подтверждения — 30 минут.',
          'Payment disabled. Test holds last 24 hours before confirmation and 30 minutes afterwards.') : tr(
          'Места удерживаются 24 часа. После подтверждения организатором у вас 30 минут на первый платёж.',
          'Places are held for 24 hours. Once confirmed you have 30 minutes for the first payment.',
        )}
      </p>
      <label className="flex items-start gap-2">
        <input type="checkbox" required name="terms" className="mt-1" />
        {tr(
          'Принимаю условия заезда и отмены, имею согласие гостей на передачу данных для бронирования.',
          'I accept the departure and cancellation terms and have traveler consent to share booking data.',
        )}
      </label>
      <button
        type="submit"
        className="w-full rounded-xl bg-orange-600 p-3 font-bold text-white disabled:opacity-50"
        disabled={busy || !valid}
      >
        {tr('Отправить заявку', 'Submit request')}
      </button>
      {onClose && (
        <button type="button" className="w-full p-2" disabled={busy} onClick={onClose}>
          {tr('Закрыть', 'Close')}
        </button>
      )}
    </form>
  );
}

export function MarketplaceTourBooking({ service, busy, onClose, onSubmit }) {
  const offers = useTourOffers(service.serviceId, service.departureId);
  const pax = Object.values(service.searchTravelers || {}).reduce((a, b) => a + Number(b), 0) || 1;
  return <OfferPanel {...{ offers, busy, onClose, onSubmit }} initialPax={pax} />;
}
