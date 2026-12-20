import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { apiGet, apiPost } from '../api';
import { CheckCircle2, Plane, MapPin } from 'lucide-react';

const root = '/api/author-tour-sales';
const field = 'mt-1 w-full rounded-xl border border-slate-300 bg-white p-3 text-base font-normal';
function useCopy() {
  const { i18n } = useTranslation(),
    code = i18n.language.slice(0, 2);
  return (ru, en, uz) => (code === 'uz' ? uz : code === 'en' ? en : ru);
}
const active = (x) => ['new', 'contacted'].includes(x.status);
export function InterestReceipt({ record }) {
  const t = useCopy();
  if (!record) return null;
  const { status, bot_username, bot_id, message_id, updated_at, error_code, error } = record;
  const sent = status === 'sent';
  const pending = status === 'pending' || status === 'sending';
  const label = sent
    ? t('Отправку подтвердил Telegram', 'Confirmed by Telegram', 'Telegram tasdiqladi')
    : pending
      ? t('Отправляем в Telegram…', 'Sending to Telegram…', 'Telegram orqali yuborilmoqda…')
      : status === 'unconfirmed'
        ? t('Telegram не подтвердил отправку', 'Telegram did not confirm delivery', 'Telegram tasdiqlamadi')
        : t('В Telegram не отправлено', 'Not sent to Telegram', 'Telegram orqali yuborilmadi');
  const reason =
    {
      notifications_disabled: t(
        'Уведомления выключены',
        'Notifications disabled',
        'Bildirishnomalar o‘chirilgan',
      ),
      inactive: t('Заявка уже обработана или отозвана', 'Enquiry no longer new', 'Ariza faol emas'),
      no_linked_bot: t('Подключите бота в профиле', 'Connect a bot in your profile', 'Profilga botni ulang'),
    }[error_code] ||
    error ||
    error_code;
  return (
    <p
      className={
        'my-1 break-words text-xs ' +
        (sent ? 'text-emerald-800' : pending ? 'text-slate-600' : 'text-amber-900')
      }
    >
      {[
        label,
        bot_username ? '@' + bot_username : bot_id && 'Bot ' + bot_id,
        sent && 'ID ' + message_id,
        !sent && reason,
        updated_at && new Date(updated_at).toLocaleString(),
      ]
        .filter(Boolean)
        .join(' · ')}
    </p>
  );
}

export function BuyerEnquiries({ role, incoming = false }) {
  const t = useCopy(),
    [rows, setRows] = useState([]);
  useEffect(() => {
    let live = true,
      timer,
      attempts = 0;
    const refresh = () =>
      apiGet(root + (incoming ? '/interest/incoming' : '/interest'), role)
        .then((xs) => {
          if (!live) return;
          setRows(xs.filter(active));
          if (
            incoming &&
            attempts++ < 8 &&
            xs.some((x) => ['pending', 'sending'].includes(x.telegram?.status))
          )
            timer = setTimeout(refresh, 2500);
        })
        .catch(() => {});
    refresh();
    return () => {
      clearTimeout(timer);
      live = false;
    };
  }, [role, incoming]);
  if (!rows.length) return null;
  return (
    <section className="mb-4 space-y-2 rounded-xl border bg-orange-50 p-4">
      <h2 className="font-bold">
        {t('Предварительные заявки · без оплаты', 'Enquiries · no payment', 'Dastlabki arizalar · to‘lovsiz')}
      </h2>
      {rows.map((x) => (
        <div key={x.id} className="rounded-lg bg-white p-3 break-words">
          {incoming && (
            <b>
              № {x.id.slice(0, 8)} · {x.buyer_kind === 'client' ? 'B2C' : 'B2B'} · {x.contact} ·{' '}
            </b>
          )}
          <Link
            className="underline"
            to={'/author-tours/' + x.service_id + '?departure=' + x.departure_id + '#tour-order'}
          >
            {x.title}
          </Link>{' '}
          · {x.start_date} · {x.pax} {t('чел.', 'people', 'kishi')} ·{' '}
          {x.status === 'new'
            ? incoming
              ? t('Новая', 'New', 'Yangi')
              : t('Отправлена', 'Sent', 'Yuborildi')
            : t('Связались', 'Contacted', 'Bog‘lanildi')}
          {' · '}
          {x.flight
            ? t('С перелётом', 'With flights', 'Aviachipta bilan')
            : t('Без перелёта', 'Land only', 'Aviachiptasiz')}
          {incoming && (
            <>
              <p>{x.note}</p>
              <InterestReceipt record={x.telegram} />
              <Link
                className="text-orange-700 underline"
                to={'/dashboard/services/marketplace?service=' + x.service_id}
              >
                {t('Управлять заявками тура', 'Manage tour enquiries', 'Tur arizalarini boshqarish')}
              </Link>
            </>
          )}
        </div>
      ))}
    </section>
  );
}
export function FlightChoice({ d, flight, onChange }) {
  const t = useCopy();
  if (!d.air_extra) return null;
  return (
    <fieldset className="grid grid-cols-2 gap-2">
      <legend className="mb-2 font-semibold">{t('Вариант поездки', 'Travel option', 'Sayohat turi')}</legend>
      {[false, true].map((f, i) => {
        const Icon = f ? Plane : MapPin;
        return (
          <label
            key={i}
            className={
              'cursor-pointer rounded-xl border p-3 ' +
              (f === flight ? 'border-orange-500 bg-orange-50' : 'bg-white')
            }
          >
            <input
              className="mr-2 accent-orange-600"
              type="radio"
              name="air"
              checked={f === flight}
              onChange={() => onChange(f)}
            />
            <Icon size={16} className="inline" />
            <span className="mt-2 block">
              {f
                ? t('С перелётом', 'Flights included', 'Aviachipta bilan')
                : t('Без перелёта', 'Land only', 'Aviachiptasiz')}
            </span>
            <b>
              {Number(d.unit_price) + (f ? d.air_extra : 0)} {d.currency}
            </b>
          </label>
        );
      })}
    </fieldset>
  );
}
export function TourInterest({ d, role, initialPax }) {
  const t = useCopy(),
    loc = useLocation(),
    step = d.pair_only ? 2 : 1;
  const [qty, setQty] = useState(Math.min(Math.floor(d.capacity / step), Math.ceil(initialPax / step)));
  const [flight, setFlight] = useState(false),
    [sent, setSent] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const price = Number(d.unit_price) + (flight ? d.air_extra : 0);
  const back = encodeURIComponent(
    loc.pathname +
      '?departure=' +
      d.id +
      '&guests=' +
      qty * step +
      '&air=' +
      (flight ? 1 : 0) +
      '#tour-order',
  );
  useEffect(() => {
    let ok = true;
    if (role)
      apiGet(root + '/interest', role)
        .then((xs) => {
          if (ok) setSent(xs.find((x) => x.departure_id === d.id && active(x)));
        })
        .catch((e) => {
          if (ok) setError(e.message);
        });
    return () => {
      ok = false;
    };
  }, [role, d.id]);
  useEffect(() => {
    if (d.air_extra && new URLSearchParams(loc.search).get('air') === '1') setFlight(true);
  }, [d.id]);
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      setSent(
        await apiPost(
          root + '/departures/' + d.id + '/interest',
          {
            contact: form.get('contact'),
            note: form.get('note'),
            pax: qty * step,
            flight,
            consent: form.has('consent'),
          },
          role,
        ),
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  if (sent)
    return (
      <div role="status" className="space-y-3 text-slate-800">
        <CheckCircle2 className="text-emerald-700" size={32} />
        <h2 className="text-2xl font-bold">
          {t('Заявка у организатора', 'Enquiry received', 'Ariza qabul qilindi')}
        </h2>
        <p>
          № {sent.id.slice(0, 8)} · {sent.pax} {t('чел.', 'travelers', 'kishi')} ·{' '}
          {sent.flight
            ? t('с перелётом', 'with flights', 'aviachipta bilan')
            : t('без перелёта', 'land only', 'aviachiptasiz')}
        </p>
        <p>
          {t(
            'Организатор свяжется с вами для уточнения цены и наличия. Места не забронированы. Оплата не требуется.',
            'The organizer will follow up on availability and price. No seats are held and no payment is due.',
            'Tashkilotchi narx va joylarni aniqlashtiradi. Joy band qilinmagan. To‘lov talab etilmaydi.',
          )}
        </p>
        <button
          className="underline"
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await apiPost(root + '/interest/' + sent.id + '/status', { status: 'withdrawn' }, role);
              setSent(null);
              setError('');
            } catch (e) {
              setError(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {t('Отозвать заявку', 'Withdraw enquiry', 'Arizani qaytarib olish')}
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
    );
  return (
    <form className="space-y-4 text-sm text-slate-800" onSubmit={submit}>
      <h2 className="text-xl font-black">
        {t('Предварительная заявка', 'Register interest', 'Dastlabki ariza')}
      </h2>
      <p>
        {t(
          'Цена за человека ориентировочная. Программа и рейсы уточняются. Заявка не резервирует места и не требует оплаты.',
          'Indicative price per person. Itinerary and flights are subject to confirmation. No reservation or payment.',
          'Bir kishiga taxminiy narx. Dastur va reyslar aniqlashtiriladi. Ariza joyni band qilmaydi, to‘lov talab etilmaydi.',
        )}
      </p>
      {d.sales_until && (
        <p className="text-sm font-semibold">
          {t('Принимаем заявки по', 'Enquiries through', 'Arizalar muddati')}{' '}
          {new Date(d.sales_until.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB')}
        </p>
      )}
      <FlightChoice {...{ flight, d }} onChange={setFlight} />
      <label className="block font-semibold">
        {d.pair_only
          ? t('Количество пар', 'Couples', 'Juftliklar soni')
          : t('Туристы', 'Travelers', 'Sayyohlar')}
        <select className={field} value={qty} onChange={(e) => setQty(Number(e.target.value))}>
          {Array.from({ length: Math.floor(d.capacity / step) }, (_, i) => (
            <option value={i + 1} key={i}>
              {i + 1}
            </option>
          ))}
        </select>
      </label>
      <div className="rounded-xl bg-slate-950 p-4 text-white">
        <span>
          {t('Ориентир на', 'Estimate for', 'Taxminan')} {qty * step} {t('чел.', 'people', 'kishi')}
        </span>
        <div className="text-2xl font-bold">
          ≈ {(qty * step * price).toLocaleString()} {d.currency}
        </div>
      </div>
      {role ? (
        <>
          <label className="block font-semibold">
            {t('Телефон или email', 'Phone or email', 'Telefon yoki email')}
            <input
              name="contact"
              className={field}
              autoComplete="email"
              required
              maxLength="220"
              minLength="5"
            />
          </label>
          <label className="block">
            {t('Пожелания', 'Preferences', 'Istaklar')}
            <textarea className={field} rows="2" name="note" maxLength="600" />
          </label>
          <label className="flex gap-2">
            <input type="checkbox" required name="consent" />
            {t(
              'Разрешаю передать мой контакт организатору для связи по туру.',
              'Share my contact with the organizer about this trip.',
              'Tur haqida bog‘lanish uchun kontaktimni tashkilotchiga yuborishga roziman.',
            )}
          </label>
          <button
            type="submit"
            className="w-full rounded-xl bg-orange-600 p-3 text-base font-bold text-white disabled:opacity-50"
            disabled={busy}
          >
            {busy ? '…' : t('Отправить заявку без оплаты', 'Send free enquiry', 'Bepul ariza yuborish')}
          </button>
        </>
      ) : (
        <div className="grid gap-2 text-center font-semibold">
          <Link className="rounded-xl bg-orange-600 p-3 text-white" to={'/client/login?redirect=' + back}>
            {t('Войти и оставить заявку', 'Sign in to enquire', 'Kirish va ariza yuborish')}
          </Link>
          <Link className="rounded-xl border p-3" to={'/login?redirect=' + back}>
            {t('Войти как турагент', 'Agent sign-in', 'Turagent sifatida kirish')}
          </Link>
        </div>
      )}
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </form>
  );
}
