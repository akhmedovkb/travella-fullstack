import React, { useState, useRef } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowDown, MapPin } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { authorTourText } from '../utils/authorTourText';
import { localizedTourSnapshot } from '../utils/authorTourContent';
import { apiPost } from '../api';
import { OfferPanel, Programme, useTourOffers, dateText } from '../components/TourCheckout';

export default function AuthorTourLanding() {
  const { serviceId } = useParams(),
    [params] = useSearchParams();
  const { i18n } = useTranslation(),
    tr = authorTourText(i18n.language);
  const offers = useTourOffers(serviceId, params.get('departure'));
  const { d, role } = offers,
    submitLock = useRef(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [order, setOrder] = useState(null);
  const submit = async ({ departure, tourInput }) => {
    if (submitLock.current) return;
    submitLock.current = true;
    setBusy(true);
    setError('');
    try {
      setOrder(
        await apiPost('/api/author-tour-sales/departures/' + departure.id + '/bookings', tourInput, role),
      );
    } catch (e) {
      setError(e.message);
      submitLock.current = false;
    } finally {
      setBusy(false);
    }
  };
  const preview = d?.mode === 'interest',
    uz = i18n.language.startsWith('uz');
  const trip = d && localizedTourSnapshot(d.snapshot, i18n.language);
  const pax = Math.max(1, Math.min(500, Number(params.get('guests')) || 1));
  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-6 text-slate-950">
      <Link
        to="/marketplace?category=author_tour"
        className="mb-5 inline-flex items-center gap-2 text-sm font-semibold"
      >
        <ArrowLeft size={16} />
        {tr('Авторские туры', 'Author tours')}
      </Link>
      {order ? (
        <section role="status" className="space-y-4 rounded-3xl bg-white p-8">
          <h1 className="text-3xl font-bold">{tr('Заявка отправлена', 'Request submitted')}</h1>
          <p>
            {order.snapshot.title} · {order.start_date || order.snapshot.start_date} ·{' '}
            {Number(order.total_uzs).toLocaleString()} UZS
          </p>
          <p>
            {tr('Места удерживаются до', 'Places held until')} {new Date(order.hold_until).toLocaleString()}
          </p>
          <Link
            className="inline-block rounded-xl bg-slate-950 px-5 py-3 font-bold text-white"
            to={
              (role === 'client' ? '/client/dashboard?tab=bookings' : '/dashboard/bookings?tab=outgoing') +
              '&booking=' +
              order.id
            }
          >
            {tr('Мои бронирования', 'My bookings')}
          </Link>
        </section>
      ) : (
        <>
          {trip && (
            <header className="relative isolate mb-7 flex min-h-[360px] items-end overflow-hidden rounded-3xl bg-slate-950 p-6 text-white md:min-h-[440px] md:p-10">
              {trip.images?.[0] && (
                <img
                  alt=""
                  src={trip.images[0]}
                  className="absolute inset-x-0 top-0 -z-20 aspect-[16/9] w-full object-cover md:h-full"
                />
              )}
              <div className="absolute inset-x-0 top-0 -z-10 aspect-[16/9] bg-gradient-to-t from-slate-950 via-transparent to-transparent md:h-full md:via-slate-950/45" />
              <div className="w-full">
                {trip.images?.[0] && <div className="aspect-[16/9] md:hidden" />}
                <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-orange-100">
                  <MapPin size={16} />
                  {trip.country} · {d.organizer}{' '}
                  {preview && (
                    <span className="rounded-xl bg-black/50 px-3 py-1">
                      {uz ? 'Oldindan ariza' : tr('Предварительный набор', 'Early enquiries')} ·{' '}
                      {d.pair_only
                        ? d.capacity / 2 + ' ' + (uz ? 'juftlik' : tr('пар', 'couples'))
                        : d.capacity}
                    </span>
                  )}
                </div>
                <h1 className="max-w-3xl text-2xl font-bold leading-tight md:text-5xl">{trip.title}</h1>
                <p className="my-4">
                  {dateText(d.start_date, i18n.language)} — {dateText(d.end_date, i18n.language)}
                </p>
                <button
                  onClick={() =>
                    document.getElementById('tour-order')?.scrollIntoView({ behavior: 'smooth' })
                  }
                  className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-4 py-3 text-sm font-bold md:text-base"
                >
                  {preview
                    ? uz
                      ? 'Bepul ariza'
                      : tr('Оставить заявку без оплаты', 'Enquire without payment')
                    : tr('Забронировать', 'Book now')}{' '}
                  <ArrowDown size={16} />
                </button>
              </div>
            </header>
          )}
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
            {trip && (
              <div className="min-w-0 space-y-6">
                {d.video_url?.includes('/tours/india-2027/') && (
                  <p className="text-sm text-slate-600">
                    {uz
                      ? 'Tasvirlar sun’iy intellekt yordamida yaratilgan'
                      : tr(
                          'Кадры и видео созданы с помощью ИИ для иллюстрации программы',
                          'AI illustrations of the planned experience',
                        )}
                  </p>
                )}
                {d.video_url &&
                  (/\.(mp4|webm)(\?|$)/i.test(d.video_url) ? (
                    <video
                      controls
                      playsInline
                      preload="metadata"
                      className="aspect-video w-full rounded-2xl bg-slate-950"
                      poster={trip.images?.[0]}
                      src={d.video_url}
                    />
                  ) : (
                    <a
                      className="inline-block rounded-xl bg-white p-4 font-semibold"
                      href={d.video_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      ▶ {tr('Смотреть видео тура', 'Watch tour video')}
                    </a>
                  ))}
                {trip.images?.length > 1 && (
                  <div className="flex snap-x gap-3 overflow-x-auto">
                    {trip.images.slice(1).map((src, i) => (
                      <a
                        key={i}
                        href={src}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0"
                        aria-label={tr('Открыть фото', 'View photo') + ' ' + (i + 2)}
                      >
                        <img
                          loading="lazy"
                          className="h-44 w-64 shrink-0 snap-start rounded-2xl object-cover"
                          alt=""
                          src={src}
                        />
                      </a>
                    ))}
                  </div>
                )}
                <Programme snapshot={d.snapshot} />
              </div>
            )}
            <aside className="scroll-mt-24 rounded-3xl border bg-white p-5 shadow-sm" id="tour-order">
              <OfferPanel offers={offers} busy={busy} onSubmit={submit} initialPax={pax} />
              {error && (
                <p role="alert" className="mt-2 text-red-700">
                  {error}
                </p>
              )}
            </aside>
          </div>
        </>
      )}
    </main>
  );
}
