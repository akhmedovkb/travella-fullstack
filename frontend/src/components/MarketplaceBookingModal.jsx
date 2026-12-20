import { bookingDates, bookingKind } from '../utils/marketplaceBookingDates.mjs';
import TravelerSelector from './TravelerSelector';
import { useEffect, useMemo, useState } from "react";
import { MarketplaceTourBooking } from "./TourCheckout";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

export default function MarketplaceBookingModal({ open, service, busy, onClose, onSubmit }) {
  const { t, i18n } = useTranslation();
  const today = new Date().toISOString().slice(0, 10);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [dateMode, setDateMode] = useState("single");
  const [adults, setAdults] = useState(1);
  const [children, setChildren] = useState(0);
  const [infants,setInfants]=useState(0);
  const [message, setMessage] = useState("");
  const kind = bookingKind(service?.category, service?.providerType);
  const isHotel = kind === "hotel";
  const isTransfer = kind === "transfer";
  const isMultiDay = isHotel || (!isTransfer && dateMode === "range");
  const dates = useMemo(() => bookingDates(start, end, isHotel, isMultiDay), [start, end, isHotel, isMultiDay]);
  const maxGuests = Number(service?.maxGuests || 0);
  const guestCount = Number(adults || 0) + Number(children || 0)+Number(infants||0);
  const unitPrice = Number(service?.price || 0);
  const billableDays = dates.length;
  const totalPrice = unitPrice > 0 ? unitPrice * (isHotel ? 1 : billableDays) : 0;
  const formatMoney = (value) => new Intl.NumberFormat(i18n.resolvedLanguage || i18n.language || "ru", { maximumFractionDigits: 2 }).format(Number(value) || 0);
  const valid = dates.length > 0 && Number(adults) > 0 && (!maxGuests || guestCount <= maxGuests);

  useEffect(() => {
    if (!open) return;
    setStart(service?.searchStart||"");
    setEnd(service?.searchEnd||"");
    setDateMode(service?.searchEnd&&service.searchEnd!==service.searchStart?"range":"single");
    setAdults(service?.searchTravelers?.adults||1);
    setChildren(service?.searchTravelers?.children||0);
    setInfants(service?.searchTravelers?.infants||0);
    setMessage("");
  }, [open, service?.serviceId]);

  if (!open) return null;
  if(service?.category==='author_tour' && service?.authorProjectId) return createPortal(
    <div className="fixed inset-0 z-[4100] flex items-center justify-center bg-slate-950/55 p-3" role="dialog" aria-modal="true" aria-label={service.title}>
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl bg-white p-5"><div className="flex items-start justify-between gap-3"><h2 className="text-xl font-bold">{service.title}</h2><button type="button" disabled={busy} onClick={onClose} aria-label={t('actions.close',{defaultValue:'Закрыть'})}>×</button></div>
      <MarketplaceTourBooking key={service.serviceId} service={service} busy={busy} onClose={onClose} onSubmit={onSubmit}/></div>
    </div>,document.body);

  const label = (key, fallback) => t(key, { defaultValue: fallback });

  return createPortal(
    <div className="fixed inset-0 z-[4100] flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={label("marketplace.booking.eyebrow", "Запрос на бронирование")}>
      <button className="absolute inset-0 cursor-default" aria-label={label("actions.close", "Закрыть")} onClick={() => !busy && onClose()} />
      <div className="relative max-h-[95dvh] w-full max-w-lg overflow-y-auto rounded-t-xl bg-white p-5 shadow-2xl sm:rounded-xl sm:p-6">
        <div className="pr-10">
          <div className="text-xs font-bold uppercase text-orange-600">{label("marketplace.booking.eyebrow", "Бронирование услуги")}</div>
          <h2 className="mt-1 text-xl font-black text-slate-950">{service?.title || label("actions.book", "Забронировать")}</h2>
          <p className="mt-1 text-sm text-slate-500">{label("public_resale.booking_hint", "Сначала поставщик подтвердит заявку. Статус и способы оплаты появятся в бронированиях.")}</p>
        </div>
        <button type="button" className="absolute right-4 top-4 h-9 w-9 rounded-lg border text-xl text-slate-500" onClick={onClose} disabled={busy} aria-label={label("actions.close", "Закрыть")}>×</button>

        {!isHotel && !isTransfer && <div className="mt-5 grid grid-cols-2 rounded-lg bg-slate-100 p-1" role="group" aria-label={label("marketplace.booking.date_mode", "Период услуги")}>
          <button type="button" onClick={() => { setDateMode("single"); setEnd(""); }} className={`rounded-md px-3 py-2 text-sm font-bold transition ${dateMode === "single" ? "bg-white text-slate-950 shadow-sm" : "text-slate-500"}`}>
            {label("marketplace.booking.one_day", "Один день")}
          </button>
          <button type="button" onClick={() => setDateMode("range")} className={`rounded-md px-3 py-2 text-sm font-bold transition ${dateMode === "range" ? "bg-white text-slate-950 shadow-sm" : "text-slate-500"}`}>
            {label("marketplace.booking.several_days", "Несколько дней")}
          </button>
        </div>}

        <div className={`${isHotel ? "mt-5" : "mt-4"} grid grid-cols-1 gap-4 ${isMultiDay ? "sm:grid-cols-2" : ""}`}>
          <label className="text-sm font-bold text-slate-700">
            {isTransfer ? label("marketplace.booking.transfer_date", "Дата трансфера") : isHotel ? label("marketplace.booking.check_in", "Заезд") : isMultiDay ? label("marketplace.booking.start_date", "Дата начала") : label("marketplace.booking.service_date", "Дата услуги")}
            <input type="date" min={today} value={start} onInput={e=>setStart(e.currentTarget.value)} onChange={(e) => setStart(e.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
          </label>
          {isMultiDay ? <label className="text-sm font-bold text-slate-700">
            {isHotel ? label("marketplace.booking.check_out", "Выезд") : label("marketplace.booking.end_date", "Дата окончания")}
            <input type="date" min={start || today} value={end} onInput={e=>setEnd(e.currentTarget.value)} onChange={(e) => setEnd(e.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
          </label> : null}
          <TravelerSelector inline disabled={busy} value={{adults:Number(adults),children:Number(children),infants:Number(infants)}} onChange={v=>{setAdults(v.adults);setChildren(v.children);setInfants(v.infants);}}/>
        </div>
        {isTransfer && maxGuests > 0 && guestCount <= maxGuests && (
          <p className="mt-1 text-xs text-slate-500">{t('marketplace_travelers.max', {count: maxGuests})}</p>
        )}
        {maxGuests > 0 && guestCount > maxGuests && <p className="mt-2 text-sm font-semibold text-red-600">
          {t('marketplace_travelers.max',{count:maxGuests})}
        </p>}
        {dates.length > 0 && <div className="mt-4 flex items-end justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
          <div>
            <div className="text-xs font-bold uppercase text-slate-500">{isTransfer ? label("marketplace.booking.rides", "Поездок") : isHotel ? label("marketplace.booking.nights", "Ночей") : label("marketplace.booking.days", "Дней")}</div>
            <div className="mt-0.5 text-lg font-black text-slate-950">{billableDays}</div>
          </div>
          {totalPrice > 0 && <div className="text-right">
            <div className="text-xs font-bold text-slate-500">{isHotel || isTransfer ? label("marketplace.booking.total_price", "Итоговая цена") : `${formatMoney(unitPrice)} ${service?.currency || "UZS"} × ${billableDays}`}</div>
            <div className="mt-0.5 text-lg font-black text-slate-950">{formatMoney(totalPrice)} {service?.currency || "UZS"}</div>
          </div>}
        </div>}
        <label className="mt-4 block text-sm font-bold text-slate-700">
          {label("marketplace.booking.comment", "Комментарий поставщику")}
          <textarea rows={isTransfer ? 2 : 3} value={message} onChange={(e) => setMessage(e.target.value)} className="mt-1.5 w-full resize-none rounded-lg border border-slate-300 px-3 py-2.5" placeholder={label("marketplace.booking.comment_placeholder", "Время, маршрут или особые пожелания")} />
        </label>

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className="rounded-lg border px-4 py-2.5 font-bold text-slate-700" onClick={onClose} disabled={busy}>{label("actions.cancel", "Отмена")}</button>
          <button type="button" className="min-h-11 rounded-lg bg-[#ff5722] px-5 py-2.5 font-bold text-[#21140e] hover:bg-[#ffad7a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#863218] disabled:opacity-50" disabled={!valid || busy} onClick={() => onSubmit({ dates, start, end: isMultiDay ? end : null, adults: Number(adults), children: Number(children), infants:Number(infants), message: message.trim(), isHotel, isTransfer })}>
            {busy ? label("common.sending", "Отправка...") : label("marketplace.booking.send", "Отправить заявку")}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
