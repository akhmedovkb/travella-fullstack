import ServiceOptions,{optionParams,optionsFromParams} from '../components/ServiceOptions';
import {hasVehicleOptions} from '../config/providerServiceCatalog';
import {marketplaceOptionScope} from '../utils/marketplaceOptionScope.mjs';
import TravelerSelector,{travelerSummary} from '../components/TravelerSelector';
import {Link,useLocation,useSearchParams} from 'react-router-dom';
import {Search,SlidersHorizontal,RotateCcw,ArrowLeft,ArrowRight} from 'lucide-react';
import {tr} from '../components/TripTools';
import '../styles/marketplaceProduct.css';
//frontend/src/pages/Marketplace.jsx

import { useEffect, useMemo, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import OfferWishes from "../components/OfferWishes";
import { apiGet, apiPost } from "../api";
import {trackActivity} from '../utils/activityTracker';
import QuickRequestModal from "../components/QuickRequestModal";
import MarketplaceBookingModal from "../components/MarketplaceBookingModal";
import ServiceCard from "../components/ServiceCard";
import { apiProviderFavorites, apiToggleProviderFavorite } from "../api/providerFavorites";
import { tSuccess, tInfo, tError } from "../shared/toast";

function filterServiceOptions(options, scope) {
  return {
    ...(scope.transport ? { vehicle: options.vehicle, duration: options.duration, extras: options.extras } : {}),
    traits: Object.fromEntries(scope.traits.filter(key => Object.hasOwn(options.traits || {}, key))
      .map(key => [key, options.traits[key]])),
  };
}

function categorySearchFilters(filters) {
  const scope = marketplaceOptionScope(filters.category, hasVehicleOptions);
  const options = optionsFromParams(new URLSearchParams(filters));
  return {
    ...filters,
    ...optionParams(filterServiceOptions(options, scope)),
    companion_only: scope.companion && filters.companion_only ? true : undefined,
  };
}

// актуальная роль из localStorage
function getRole() {
  const hasClient = !!localStorage.getItem("clientToken");
  const hasProvider = !!localStorage.getItem("token") || !!localStorage.getItem("providerToken");
  return hasClient ? "client" : (hasProvider ? "provider" : null);
}

/* ===================== sections (Top/New/Upcoming) ===================== */
const SECTIONS = [
  { key: "top",      labelKey: "marketplace.sections.top",       fallback: "Top" },
  { key: "new",      labelKey: "marketplace.sections.new",       fallback: "Новые" },
  { key: "upcoming", labelKey: "marketplace.sections.upcoming",  fallback: "Ближайшие" },
];
const SECTION_LIMIT = 12;


/* ===================== utils ===================== */

// универсальный нормализатор ответа (ищет массив в любой обёртке)
function normalizeList(res) {
  if (!res) return [];
  if (Array.isArray(res)) return res;

  const queue = [];
  const seen = new Set();
  const push = (node) => {
    if (!node || typeof node !== "object") return;
    if (seen.has(node)) return;
    seen.add(node);
    queue.push(node);
  };

  push(res);

  const preferred = [
    "items",
    "data",
    "list",
    "rows",
    "results",
    "result",
    "services",
    "docs",
    "records",
    "hits",
    "content",
    "payload",
  ];

  while (queue.length) {
    const node = queue.shift();

    if (Array.isArray(node)) {
      if (node.some((v) => v && typeof v === "object")) return node;
      continue;
    }
    for (const k of preferred) if (k in node) push(node[k]);
    for (const k of Object.keys(node)) if (!preferred.includes(k)) push(node[k]);
  }
  return [];
}

function pick(obj, keys) {
  if (!obj) return null;
  for (const k of keys) {
    const v = obj[k];
    if (v === 0 || (v !== undefined && v !== null && String(v).trim() !== "")) return v;
  }
  return null;
}

/* ---------- срок действия / обратный счёт ---------- */

function resolveExpireAt(service) {
  const s = service || {};
  const d = s.details || {};
  const cand = [
    s.expires_at, s.expire_at, s.expireAt,
    d.expires_at, d.expire_at, d.expiresAt,
    d.expiration, d.expiration_at, d.expirationAt,
    d.expiration_ts, d.expirationTs,
  ].find((v) => v !== undefined && v !== null && String(v).trim?.() !== "");
  let ts = null;
  if (cand !== undefined && cand !== null) {
    if (typeof cand === "number") ts = cand > 1e12 ? cand : cand * 1000;
    else {
      const parsed = Date.parse(String(cand));
      if (!Number.isNaN(parsed)) ts = parsed;
    }
  }
  if (!ts) {
    const ttl = d.ttl_hours ?? d.ttlHours ?? s.ttl_hours ?? null;
    if (ttl && Number(ttl) > 0 && s.created_at) {
      const created = Date.parse(s.created_at);
      if (!Number.isNaN(created)) ts = created + Number(ttl) * 3600 * 1000;
    }
  }
  return ts;
}
function formatLeft(ms) {
  if (ms <= 0) return "00:00:00";
  const total = Math.floor(ms / 1000);
  const dd = Math.floor(total / 86400);
  const hh = Math.floor((total % 86400) / 3600);
  const mm = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  const pad = (n) => String(n).padStart(2, "0");
  if (dd > 0) return `${dd}д ${pad(hh)}:${pad(mm)}`;
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}

// --- Видимость карточки только для Marketplace (учитываем "Актуально" и таймер)
function parseDetails(svc) {
  const d = svc?.details;
  if (!d) return {};
  if (typeof d === "string") {
    try { return JSON.parse(d); } catch { return {}; }
  }
  return d || {};
}

function parseDateFlexible(val) {
  if (!val) return null;

  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val;
  }

  const s = String(val).trim();
  if (!s) return null;

  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    let [, y, a, b] = m;
    let mm = Number(a);
    let dd = Number(b);

    if (mm > 12 && dd >= 1 && dd <= 12) {
      [mm, dd] = [dd, mm];
    }

    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      const d = new Date(`${y}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}T00:00:00`);
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }

  m = s.match(/^(\d{4})\.(\d{2})\.(\d{2})$/);
  if (m) {
    const [, y, mm, dd] = m;
    const d = new Date(`${y}-${mm}-${dd}T00:00:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (m) {
    const [, dd, mm, y] = m;
    const d = new Date(`${y}-${mm}-${dd}T00:00:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  if (/^\d{10,13}$/.test(s)) {
    const num = Number(s);
    const d = new Date(s.length === 13 ? num : num * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function hasTimePart(val) {
  if (!val) return false;
  return /[T ]\d{2}:\d{2}/.test(String(val).trim());
}

function formatYmdInTashkent(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tashkent",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const map = {};
  for (const p of parts) map[p.type] = p.value;

  if (!map.year || !map.month || !map.day) return null;
  return `${map.year}-${map.month}-${map.day}`;
}

function todayYmdInTashkent() {
  return formatYmdInTashkent(new Date());
}

function dateOnlyIsPast(raw) {
  const parsed = parseDateFlexible(raw);
  if (!parsed) return false;

  const candidateYmd =
    typeof raw === "string" && /^\d{4}[-.]\d{2}[-.]\d{2}$/.test(raw.trim())
      ? raw.trim().replace(/\./g, "-")
      : formatYmdInTashkent(parsed);

  const todayYmd = todayYmdInTashkent();
  if (!candidateYmd || !todayYmd) return false;

  return candidateYmd < todayYmd;
}

function dateTimeIsPast(raw) {
  const parsed = parseDateFlexible(raw);
  if (!parsed) return false;
  return parsed.getTime() < Date.now();
}

function isMomentPassed(raw) {
  if (!raw) return false;
  return hasTimePart(raw) ? dateTimeIsPast(raw) : dateOnlyIsPast(raw);
}

function pickPrimaryServiceDate(svc, d) {
  const category = String(svc?.category || d?.category || "").toLowerCase();

  if (category === "refused_tour") {
    return (
      d?.endDate ||
      d?.end_date ||
      d?.returnFlightDate ||
      d?.returnDate ||
      d?.startDate ||
      d?.start_date
    );
  }

  if (category === "refused_hotel") {
    return (
      d?.checkOut ||
      d?.check_out ||
      d?.hotel_check_out ||
      d?.endDate ||
      d?.end_date ||
      d?.checkIn ||
      d?.check_in ||
      d?.hotel_check_in
    );
  }

  if (category === "refused_flight") {
    return (
      d?.returnFlightDate ||
      d?.return_flight_date ||
      d?.endFlightDate ||
      d?.end_flight_date ||
      d?.departureFlightDate ||
      d?.departure_date ||
      d?.startDate
    );
  }

  if (category === "refused_ticket" || category === "refused_event_ticket") {
    return (
      d?.eventDate ||
      d?.event_date ||
      d?.startDate ||
      d?.start_date ||
      d?.date
    );
  }

  return (
    d?.endDate ||
    d?.end_date ||
    d?.checkOut ||
    d?.check_out ||
    d?.hotel_check_out ||
    d?.returnFlightDate ||
    d?.eventDate ||
    d?.startDate ||
    d?.date
  );
}

function isMarketplaceVisible(it, nowTs = Date.now()) {
  const svc = it?.service || it || {};
  const d = parseDetails(svc);

  if (d.isActive === false) return false;
  if (d.matchedDeparture) return true;

  const primaryDate = pickPrimaryServiceDate(svc, d);
  if (primaryDate && isMomentPassed(primaryDate)) return false;

  const exp = resolveExpireAt(svc);
  if (exp && nowTs > exp) return false;

  return true;
}

/* ---------- маленький компонент звёзд ---------- */
function Stars({ value = 0, size = 14 }) {
  const full = Math.round(Number(value) * 2) / 2;
  return (
    <div className="flex items-center gap-0.5">
      {Array.from({ length: 5 }).map((_, i) => {
        const filled = i + 1 <= full;
        return (
          <svg
            key={i}
            width={size}
            height={size}
            viewBox="0 0 24 24"
            className={filled ? "text-amber-400" : "text-gray-400"}
            fill={filled ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path d="M12 .587l3.668 7.431L24 9.748l-6 5.847L19.335 24 12 20.202 4.665 24 6 15.595 0 9.748l8.332-1.73z" />
          </svg>
        );
      })}
    </div>
  );
}

/* ---------- тултип через портал (над карточкой) ---------- */
function TooltipPortal({ visible, x, y, children }) {
  if (!visible) return null;
  return createPortal(
    <div className="fixed z-[3000] pointer-events-none" style={{ top: y, left: x }}>
      {children}
    </div>,
    document.body
  );
}

/* --- форматирование Telegram --- */
function renderTelegram(value) {
  if (!value) return null;
  const s = String(value).trim();
  let href = null;
  let label = s;
  if (/^https?:\/\//i.test(s)) href = s;
  else if (s.startsWith("@")) { href = `https://t.me/${s.slice(1)}`; label = s; }
  else if (/^[A-Za-z0-9_]+$/.test(s)) { href = `https://t.me/${s}`; label = `@${s}`; }
  return { href, label };
}

/* ======== provider fetch (cache + fallbacks) ======== */

const providerCache = new Map();
async function fetchProviderProfile(providerId) {
  if (!providerId) return null;
  if (providerCache.has(providerId)) return providerCache.get(providerId);

  const endpoints = [
    `/api/providers/${providerId}`,
    `/api/provider/${providerId}`,
    `/api/suppliers/${providerId}`,
    `/api/supplier/${providerId}`,
    `/api/agencies/${providerId}`,
    `/api/agency/${providerId}`,
    `/api/companies/${providerId}`,
    `/api/company/${providerId}`,
    `/api/users/${providerId}`,
    `/api/user/${providerId}`,
  ];

  let profile = null;
  for (const url of endpoints) {
    try {
      const res = await apiGet(url);
      const obj = (res && (res.data || res.item || res.profile || res.provider || res.company)) || res;
      if (obj && (obj.id || obj.name || obj.title)) { profile = obj; break; }
    } catch {}
  }
  providerCache.set(providerId, profile || null);
  return profile;
}

/* ===== Универсальный парсер полей услуги ===== */
function _firstNonEmpty(...args) {
  for (const v of args) if (v === 0 || (v !== undefined && v !== null && String(v).trim() !== "")) return v;
  return null;
}
function _maybeParse(obj) {
  if (!obj) return null;
  if (typeof obj === "string") { try { return JSON.parse(obj); } catch { return null; } }
  return typeof obj === "object" ? obj : null;
}
function _mergeDetails(svc, it) {
  const cands = [
    svc?.details, it?.details, svc?.detail, it?.detail,
    svc?.meta, svc?.params, svc?.payload, svc?.extra, svc?.data, svc?.info,
  ].map(_maybeParse).filter(Boolean);
  return Object.assign({}, ...cands);
}
function extractServiceFields(item, viewerRole = getRole()) {
  const svc = item?.service || item || {};
  const details = _mergeDetails(svc, item);
  const bag = { ...details, ...svc, ...item };

  const title = _firstNonEmpty(
    svc.title, svc.name, details?.title, details?.name, details?.eventName, item?.title, item?.name
  );

  const rawPrice = (viewerRole === "client")
    ? _firstNonEmpty(
        details?.grossPrice, details?.priceGross, details?.totalPrice, svc.grossPrice, svc.price_gross
      )
    : _firstNonEmpty(
        details?.netPrice, details?.price, details?.totalPrice, details?.priceNet,
        svc.netPrice, svc.price, item?.price, details?.grossPrice // last fallback
      );
  const prettyPrice = rawPrice == null ? null : new Intl.NumberFormat().format(Number(rawPrice));

  const hotel = _firstNonEmpty(
    details?.hotel, details?.hotelName, details?.hotel?.name, details?.refused_hotel_name,
    svc.hotel, svc.hotel_name, svc.refused_hotel_name
  );
  const accommodation = _firstNonEmpty(
    details?.accommodation, details?.accommodationCategory, details?.room, details?.roomType, details?.room_category,
    svc.accommodation, svc.room, svc.room_type
  );

  const left = _firstNonEmpty(
    bag.hotel_check_in, bag.checkIn, bag.startDate, bag.start_flight_date, bag.startFlightDate, bag.departureFlightDate
  );
  const right = _firstNonEmpty(
    bag.hotel_check_out, bag.checkOut, bag.returnDate, bag.end_flight_date, bag.endFlightDate, bag.returnFlightDate
  );
  const dates = left && right ? `${left} → ${right}` : left || right || null;

  // inline объект, если есть
  const inlineProvider = _firstNonEmpty(
    svc.provider, svc.provider_profile, svc.supplier, svc.vendor, svc.agency, svc.owner,
    item.provider, item.provider_profile, item.supplier, item.vendor, item.agency, item.owner,
    details?.provider
  ) || {};

  // id провайдера (включая id из inline-объекта)
  const providerId = _firstNonEmpty(
    svc.provider_id, svc.providerId, item.provider_id, item.providerId, details?.provider_id,
    svc.owner_id, svc.agency_id, inlineProvider?.id, inlineProvider?._id
  );

  // плоские поля — как запасной вариант
  const flatName = _firstNonEmpty(
    pick(bag, ["provider_name","supplier_name","vendor_name","agency_name","company_name","providerTitle","display_name"])
  );
  const flatPhone = _firstNonEmpty(
    pick(bag, ["provider_phone","supplier_phone","vendor_phone","agency_phone","company_phone","contact_phone","phone","whatsapp","whats_app"])
  );
  const flatTg = _firstNonEmpty(
  pick(bag, [
    "provider_telegram","supplier_telegram","vendor_telegram","agency_telegram","company_telegram",
    "telegram","tg","telegram_username","telegram_link",
    // + варианты с social
    "provider_social","supplier_social","vendor_social","agency_social","company_social",
    "social","social_link"
  ])
);


  const status = _firstNonEmpty(svc.status, item.status, details?.status);

  return {
    svc, details, title, hotel, accommodation, dates, rawPrice, prettyPrice,
    inlineProvider, providerId, flatName, flatPhone, flatTg, status
  };
}

/* ---------- резолвер картинки (с санитизацией) ---------- */
function firstImageFrom(val) {
  // строка
  if (typeof val === "string") {
    let s = val.trim();
    if (!s) return null;

    // data:image/... — чистим пробелы/переносы и добавляем запятую после ;base64 при необходимости
    if (/^data:image\//i.test(s)) {
      s = s.replace(/\s+/g, "");
      if (/;base64(?!,)/i.test(s)) s = s.replace(/;base64/i, ";base64,");
      return s;
    }

    // «голая» base64 (включая строки с пробелами/переносами)
    if (/^[A-Za-z0-9+/=\s]+$/.test(s) && s.replace(/\s+/g, "").length > 100) {
      return `data:image/jpeg;base64,${s.replace(/\s+/g, "")}`;
    }

    // полноценный src (URL, blob, file, абсолютный /)
    if (/^(https?:|blob:|file:|\/)/i.test(s)) return s;

    // относительный путь без начального / — тащим к корню сайта
    // (чтобы не получилось /marketplace/uploads/..., если приложение на роуте)
    return `${window.location.origin}/${s.replace(/^\.?\//, "")}`;
  }

  // массив
  if (Array.isArray(val)) {
    for (const v of val) {
      const hit = firstImageFrom(v);
      if (hit) return hit;
    }
    return null;
  }

  // объект {url|src|href|link|path|data|base64}
  if (val && typeof val === "object") {
    return firstImageFrom(
      val.url ?? val.src ?? val.href ?? val.link ?? val.path ?? val.data ?? val.base64
    );
  }

  return null;
}


/* ===================== страница ===================== */

import TourTestMode from "../components/TourTestMode";

export default function Marketplace() {
  return <TourTestMode market><LiveMarketplace /></TourTestMode>;
}

function LiveMarketplace() {
  
  const { t, i18n } = useTranslation();
  
    // авторизация: считаем залогиненным, если есть любой из токенов
  const [isLoggedIn, setIsLoggedIn] = useState(
    !!(localStorage.getItem("token") || localStorage.getItem("clientToken"))
  );
  useEffect(() => {
    const onStorage = () =>
      setIsLoggedIn(!!(localStorage.getItem("token") || localStorage.getItem("clientToken")));
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  
    const [role, setRole] = useState(getRole());
  // обновляем роль при изменении localStorage (логин/логаут в этом/другом табе)
  useEffect(() => {
    const onAuthChanged = () => setRole(getRole());
    window.addEventListener("storage", onAuthChanged);
    window.addEventListener("auth:changed", onAuthChanged); // см. ниже про ClientLogin
    return () => {
      window.removeEventListener("storage", onAuthChanged);
      window.removeEventListener("auth:changed", onAuthChanged);
    };
  }, []);

  // модалка быстрого запроса
  const [qrOpen, setQrOpen] = useState(false);
  const [qrServiceId, setQrServiceId] = useState(null);
  const [qrProviderId, setQrProviderId] = useState(null);
  const [qrServiceTitle, setQrServiceTitle] = useState("");
  const [bookingService, setBookingService] = useState(null);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingReceipt, setBookingReceipt] = useState(null);
  const bookingSubmitting=useRef(false);

  const openQuickRequest = (serviceId, providerId, serviceTitle) => {
    setQrServiceId(serviceId);
    setQrProviderId(providerId || null);
    setQrServiceTitle(serviceTitle || "");
    setQrOpen(true);
  };

  const openBooking = (serviceId, providerId, serviceTitle, meta = {}) => {
    if (role !== "client" && role !== "provider") {
      tInfo(t("auth.login_required", { defaultValue: "Войдите, чтобы забронировать услугу" }));
      return;
    }
    setBookingReceipt(null);
    setBookingService({ serviceId, providerId, title: serviceTitle, ...meta,searchStart:appliedFilters?.stay_from||appliedFilters?.service_from||appliedFilters?.visit_from||appliedFilters?.period_from||appliedFilters?.start_date||startDate,searchEnd:appliedFilters?.stay_to||appliedFilters?.service_to||appliedFilters?.visit_to||appliedFilters?.period_to||appliedFilters?.return_to||returnTo,searchTravelers:{adults:Number(appliedFilters?.adults??travelers.adults),children:Number(appliedFilters?.children??travelers.children),infants:Number(appliedFilters?.infants??travelers.infants)} });
  };

  const submitBooking = async ({ dates, start, end, adults, children, infants=0, message, isHotel, isTransfer, departure, tourInput }) => {
    if (!bookingService?.serviceId || !bookingService?.providerId || bookingSubmitting.current) return;
    bookingSubmitting.current=true;
    setBookingBusy(true);
    try {
      const type = isTransfer ? "transport" : isHotel ? "hotel" : String(bookingService.providerType || bookingService.category || "service");
      if (departure) {
        await apiPost(`/api/author-tour-sales/departures/${departure.id}/bookings`,tourInput,role);
      } else await apiPost("/api/bookings", {
        service_id: Number(bookingService.serviceId),
        provider_id: Number(bookingService.providerId),
        dates,
        currency: bookingService.currency || "UZS",
        message: message || undefined,
        source: "marketplace",
        type,
        details: {
          fixed_marketplace_rate: true,
          pax_adult: adults,
          pax_child: children,
          pax_infant: infants,
          type,
          ...(isHotel?{check_in:start,check_out:end}:{service_start:start,service_end:end||start}),
        },
      }, role);
      trackActivity('seo_booking_submit',{serviceId:bookingService.serviceId,providerId:bookingService.providerId});
      setBookingReceipt({ title: bookingService.title, path: role === "client" ? "/client/dashboard?tab=bookings" : "/dashboard/bookings" });
      setBookingService(null);
      if(departure&&appliedFilters)search({overrides:appliedFilters});
    } catch (error) {
      tError(error?.response?.data?.message || error?.data?.message || error?.message || t("marketplace.booking.error", { defaultValue: "Не удалось создать бронирование" }));
    } finally {
      bookingSubmitting.current=false;setBookingBusy(false);
    }
  };

  function getMyProviderId() {
  // 1) сначала пробуем JSON-записи
  for (const key of ["user", "profile", "me", "auth"]) {
    const raw = localStorage.getItem(key);
    if (!raw) continue;
    try {
      const o = JSON.parse(raw);
      const cand =
        o?.provider_id ?? o?.providerId ?? o?.provider?.id ??
        o?.company?.id ?? o?.id;
      if (cand != null) return Number(cand);
    } catch {}
  }
  // 2) затем — плоские ключи
  for (const key of ["provider_id", "providerId", "owner_id", "id"]) {
    const v = localStorage.getItem(key);
    if (v != null) return Number(v);
  }
  return null;
}

  const submitQuickRequest = async (note) => {
    const currentRole=getRole();
    if(!['client','provider'].includes(currentRole)){return {error:t('auth.login_required',{defaultValue:'Войдите, чтобы отправить запрос'})};}
    try {
      await apiPost('/api/requests',{service_id:qrServiceId,note:note||undefined,source:'marketplace'},currentRole);
      trackActivity('seo_lead_submit',{serviceId:qrServiceId,providerId:qrProviderId});
      tSuccess(t('messages.request_sent',{defaultValue:'Запрос отправлен'}));
      window.dispatchEvent(new CustomEvent('request:created',{detail:{service_id:qrServiceId,title:qrServiceTitle}}));
      setQrOpen(false);setQrServiceId(null);setQrProviderId(null);setQrServiceTitle('');
    }catch(error){
      const code=error?.data?.error||error?.code;
      if(code==='request_already_sent'){return {error:t('errors.request_already_sent',{defaultValue:'Запрос по этому предложению уже отправлен'})};}
      if(code==='self_request_forbidden'){return {error:t('errors.self_request_forbidden',{defaultValue:'Нельзя отправить запрос самому себе'})};}
      if(error?.status===401||error?.status===403){tInfo(t('auth.login_required',{defaultValue:'Войдите, чтобы отправить запрос'}));return;}
      return {error:t('errors.request_send',{defaultValue:'Не удалось отправить запрос. Попробуйте ещё раз'})};
    }
  };

  const [nowMin, setNowMin] = useState(() => Math.floor(Date.now() / 60000));
  useEffect(() => {
    const id = setInterval(() => setNowMin(Math.floor(Date.now() / 60000)), 60000);
    return () => clearInterval(id);
  }, []);
  const now = nowMin * 60000;

  const [urlParams,setUrlParams]=useSearchParams();
  const initialSearch=useRef(new URLSearchParams(window.location.search));
  const [q,setQ]=useState(()=>initialSearch.current.get('q')||'');
  const [sort,setSort]=useState(()=>initialSearch.current.get('sort')||'newest');
  const searchVersion=useRef(0),suggestVersion=useRef(0);
  const [hasMore,setHasMore]=useState(false),[nextOffset,setNextOffset]=useState(0);
  const [appliedFilters,setAppliedFilters]=useState(null),[validation,setValidation]=useState('');
  const [activeSuggestion,setActiveSuggestion]=useState(-1);
  const [category, setCategory] = useState(() => new URLSearchParams(window.location.search).get("category") || "");
  const dateModeFor=cat=>['refused_tour','refused_flight','author_tour'].includes(cat)?'travel':cat==='refused_hotel'?'hotel':cat==='refused_event_ticket'?'event':cat?'service':'all';
  const dateMode=dateModeFor(category);
  const [startDate, setStartDate] = useState(()=>initialSearch.current.get('start_date')||initialSearch.current.get('stay_from')||initialSearch.current.get('service_from')||initialSearch.current.get('visit_from')||initialSearch.current.get('period_from')||'');
  const [endDate, setEndDate] = useState(()=>initialSearch.current.get('end_date')||initialSearch.current.get('stay_to')||initialSearch.current.get('service_to')||initialSearch.current.get('visit_to')||initialSearch.current.get('period_to')||'');
  const [returnFrom,setReturnFrom]=useState(()=>initialSearch.current.get('return_from')||'');
  const [returnTo,setReturnTo]=useState(()=>initialSearch.current.get('return_to')||'');
  const [travelers,setTravelers]=useState(()=>({adults:Math.min(100,Math.max(1,Number(initialSearch.current.get('adults')||initialSearch.current.get('guests'))||(category==='author_tour'?2:1))),children:Math.max(0,Number(initialSearch.current.get('children'))||0),infants:Math.max(0,Number(initialSearch.current.get('infants'))||0)}));
  const guests=travelers.adults+travelers.children+travelers.infants;
  const optionScope = marketplaceOptionScope(category, hasVehicleOptions);
  const [options,setOptions]=useState(()=>filterServiceOptions(optionsFromParams(initialSearch.current), optionScope));
  const [companionOnly, setCompanionOnly] = useState(()=>optionScope.companion && initialSearch.current.get('companion_only')==='true');
    // подсказки поиска
  const [suggestions, setSuggestions] = useState([]);
  const [showSuggest, setShowSuggest] = useState(false);
  const suggestTimer = useRef(null);

      // ===== Режимы и состояние лент секций (Top/New/Upcoming) =====
  const [searchMode, setSearchMode] = useState(()=>['q','category','start_date','end_date','return_from','return_to','stay_from','stay_to','service_from','service_to','visit_from','visit_to','period_from','period_to','guests','adults','children','infants','traits','vehicle','duration','extras','companion_only'].some(k=>initialSearch.current.has(k)));
  const [sec, setSec] = useState({
    top:      { items: [], loading: false, error: null, page: 1, total: 0 },
    new:      { items: [], loading: false, error: null, page: 1, total: 0 },
    upcoming: { items: [], loading: false, error: null, page: 1, total: 0 },
  });
  const setSecPart = (key, patch) =>
    setSec((s) => ({ ...s, [key]: { ...s[key], ...patch } }));

  const filters = useMemo(
    () => ({
      q: q?.trim() || undefined,
      sort,
      category: category || undefined,
      ...(dateMode==='travel'?{start_date:startDate||undefined,end_date:endDate||undefined,return_from:returnFrom||undefined,return_to:returnTo||undefined}:dateMode==='hotel'?{stay_from:startDate||undefined,stay_to:endDate||undefined}:{[dateMode==='event'?'visit_from':dateMode==='all'?'period_from':'service_from']:startDate||undefined,[dateMode==='event'?'visit_to':dateMode==='all'?'period_to':'service_to']:endDate||undefined}),
      guests: Number(guests) > 0 ? Number(guests) : undefined,
      adults:travelers.adults,children:travelers.children,infants:travelers.infants,
      ...optionParams(options),
      companion_only: companionOnly || undefined,
    }),
    [q, category,dateMode,startDate, endDate, returnFrom,returnTo,guests, travelers, companionOnly,sort,options]
  );

  const openedParams = urlParams;
  const openedServiceId = openedParams.get("opened");
  const openedUnlockSuccess = openedParams.get("unlock") === "success";
  const contactView = Boolean(openedServiceId) && openedParams.get("view") === "contacts";
  const contactReturn = useLocation().state?.returnTo;
  const contactReturnIsTour = contactReturn?.startsWith('/services/');
  const contactCopy = tr(i18n.language.slice(0,2));
  useEffect(() => { if (contactView) window.scrollTo(0, 0); }, [contactView, openedServiceId]);
  const [openedService, setOpenedService] = useState(null);
  useEffect(()=>{
    if(openedService?.id)trackActivity('seo_service_view',{serviceId:openedService.id,providerId:openedService.provider_id||openedService.providerId});
  },[openedService?.id]);
  const [openedServiceLoading, setOpenedServiceLoading] = useState(false);
  const [openedServiceError, setOpenedServiceError] = useState(null);

// --- normalize & transliterate helpers ---
const norm = (s) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[ё]/g, "е")
    .replace(/[`ʼʻ’']/g, "'") // единый апостроф
    .replace(/\s+/g, " ")   // схлопываем
    .trim();

const cyr2lat = (s) =>
  norm(s)
    .replace(/shch/g, "shch") // защита от повторной замены
    .replace(/щ/g, "shch")
    .replace(/ш/g, "sh")
    .replace(/ч/g, "ch")
    .replace(/ж/g, "zh")
    .replace(/ю/g, "yu")
    .replace(/я/g, "ya")
    .replace(/й/g, "y")
    .replace(/ё/g, "e")
    .replace(/ъ|’|ʻ|`/g, "")
    .replace(/ь/g, "")
        // RU
    .replace(/х/g, "kh")
    .replace(/ц/g, "ts")
    // UZ cyr → lat
    .replace(/қ/g, "q")
    .replace(/ғ/g, "g'")
    .replace(/ў/g, "o'")
    .replace(/ҳ/g, "h")
    .replace(/а/g, "a").replace(/б/g, "b").replace(/в/g, "v").replace(/г/g, "g")
    .replace(/д/g, "d").replace(/е/g, "e").replace(/з/g, "z").replace(/и/g, "i")
    .replace(/к/g, "k").replace(/л/g, "l").replace(/м/g, "m").replace(/н/g, "n")
    .replace(/о/g, "o").replace(/п/g, "p").replace(/р/g, "r").replace(/с/g, "s")
    .replace(/т/g, "t").replace(/у/g, "u").replace(/ф/g, "f").replace(/ы/g, "y");

const lat2cyr = (s) => {
  let x = norm(s)
    .replace(/shch/g, "щ").replace(/sch/g, "щ")   // RU
    .replace(/sh/g, "ш").replace(/ch/g, "ч").replace(/zh/g, "ж")
    .replace(/ya/g, "я").replace(/yu/g, "ю").replace(/yo/g, "ё")
    .replace(/kh/g, "х").replace(/ts/g, "ц");
  // UZ lat → cyr (апострофы унифицированы выше)
  x = x
    .replace(/g'|gʼ|g‘/g, "ғ")
    .replace(/o'|oʼ|o‘/g, "ў")
    .replace(/q/g, "қ")
    .replace(/x/g, "х")   // в узбекском x ~ «х»
    .replace(/h/g, "ҳ");  // обычный h → «ҳ»
  // Остальные латинские буквы (общая кириллизация)
  x = x
    .replace(/a/g, "а").replace(/b/g, "б").replace(/v/g, "в").replace(/g/g, "г")
    .replace(/d/g, "д").replace(/e/g, "е").replace(/z/g, "з").replace(/i/g, "и")
    .replace(/j/g, "й").replace(/k/g, "к").replace(/l/g, "л").replace(/m/g, "м")
    .replace(/n/g, "н").replace(/o/g, "о").replace(/p/g, "п").replace(/r/g, "р")
    .replace(/s/g, "с").replace(/t/g, "т").replace(/u/g, "у").replace(/f/g, "ф")
    .replace(/y/g, "ы").replace(/c/g, "к").replace(/w/g, "в");
  return x;
};

// обёртка над buildHaystack для нормализованных вариантов
const buildSearchIndex = (it, role = getRole()) => {
  const raw = buildHaystack(it, role);
  const n   = norm(raw);
  return { n, n_lat: cyr2lat(n), n_cyr: lat2cyr(n) };
};

// токенизированный матчинг с RU⇄EN
const matchQuery = (query, it) => {
  const idx = buildSearchIndex(it);
  const tokens = norm(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  return tokens.every((tok) => {
    const t1 = tok;
    const t2 = cyr2lat(tok);
    const t3 = lat2cyr(tok);
    return (
      idx.n.includes(t1)     || idx.n.includes(t2)     || idx.n.includes(t3) ||
      idx.n_lat.includes(t1) || idx.n_lat.includes(t2) || idx.n_lat.includes(t3) ||
      idx.n_cyr.includes(t1) || idx.n_cyr.includes(t2) || idx.n_cyr.includes(t3)
    );
  });
};

  
  function buildHaystack(it, role = getRole()) {
    const s = it?.service || it || {};
    const d =
      (typeof s.details === "string"
        ? (() => {
            try {
              return JSON.parse(s.details);
            } catch {
              return {};
            }
          })()
        : s.details) || {};

    const p =
      s.provider || s.provider_profile || it.provider || it.provider_profile || d.provider || {};

    const flatNames = [
      it.provider_name,
      it.supplier_name,
      it.vendor_name,
      it.agency_name,
      it.company_name,
      s.provider_name,
      s.supplier_name,
      d.provider_name,
      d.supplier_name,
    ];

    const canExposeProviderIdentity = ["admin", "provider"].includes(String(role || "").toLowerCase());

    return [
      s.title,
      s.name,
      s.city,
      s.country,
      s.location,
      s.direction,
      s.direction_to,
      s.directionTo,
      d.direction,
      d.directionCountry,
      d.direction_from,
      d.directionFrom,
      d.direction_to,
      d.directionTo,
      d.location,
      d.eventName,
      d.hotel,
      d.hotel_name,
      d.airline,
      ...(canExposeProviderIdentity
        ? [
            p.name,
            p.title,
            p.display_name,
            p.company_name,
            p.brand,
            ...flatNames,
            p.telegram,
            p.tg,
            p.telegram_username,
            p.telegram_link,
          ]
        : []),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
  }

  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState([]);
  const [error, setError] = useState(null);
  const [favIds, setFavIds] = useState(new Set());
  const inputRef = useRef(null);
  // единый helper для id услуги
  const getServiceId = (it) => {
    const svc = it?.service || it || {};
    return svc.id ?? it?.id ?? svc._id ?? it?._id ?? null;
  };

  useEffect(() => {
    const sid = Number(openedServiceId);

    if (!sid || !Number.isFinite(sid)) {
      setOpenedService(null);
      setOpenedServiceError(null);
      return;
    }

    let cancelled = false;

    async function loadOpenedService() {
      setOpenedServiceLoading(true);
      setOpenedServiceError(null);

      try {
        const res = await apiGet(`/api/marketplace/services/${sid}`, true);
        const item = res?.item || res?.service || res?.data || res;

        if (!cancelled) {
          setOpenedService(item || null);
        }
      } catch (e) {
        console.error("[Marketplace] opened service load error:", e);

        if (!cancelled) {
          setOpenedService(null);
          setOpenedServiceError(
            t("marketplace.opened_service_not_found", {
              defaultValue: "Открытая услуга не найдена или уже неактуальна",
            })
          );
        }
      } finally {
        if (!cancelled) {
          setOpenedServiceLoading(false);
        }
      }
    }

    loadOpenedService();

    return () => {
      cancelled = true;
    };
  }, [openedServiceId, t]);

  /* ---------- авто-категория из текста запроса ---------- */
const CATEGORY_KEYWORDS = {
  guide: [
    "гид","гид анг","гид английский","экскурсия","экскурсовод",
    "guide","gid","tour guide"
  ],
  transport: [
    "транспорт","трансфер","машина","водитель","авто","микроавтобус","такси",
    "transport","transfer","driver","car","minivan","bus"
  ],
  refused_tour: ["отказной тур","пакет","package","package tour","refused tour"],
  author_tour: ["авторский тур","авторский","программа","маршрут","custom tour","author tour","private tour"],
  refused_hotel: ["отказной отель","отель","hotel","room","номер"],
  refused_flight: ["авиабилет","билет на самолёт","flight","ticket","refused flight"],
  visa_support: ["виза","визовая","visa","visa support"]
};
function detectCategoryFromQuery(q) {
  const nq = norm(q);
  if (!nq) return null;
  for (const [cat, words] of Object.entries(CATEGORY_KEYWORDS)) {
    if (words.some(w => nq.includes(norm(w)) || norm(cyr2lat(w)).includes(nq))) {
      return cat;
    }
  }
  return null;
}

/* ---------- скоринг результата ---------- */
function scoreItem(query, it) {
  const role = getRole();
  const { title, hotel, inlineProvider, flatName, details, svc } = extractServiceFields(it, role);
  // Публичный marketplace не должен находить услуги по названию поставщика:
  // иначе клиент ищет поставщика напрямую и обходит оплату открытия контактов.
  const canSearchProviderIdentity = ["admin", "provider"].includes(String(role || "").toLowerCase());
  const providerName = canSearchProviderIdentity
    ? (flatName ||
        inlineProvider?.display_name ||
        inlineProvider?.company_name ||
        inlineProvider?.brand ||
        inlineProvider?.name ||
        "")
    : "";
  const city =
    norm(
      _firstNonEmpty(
        details?.city, svc?.city, details?.location, svc?.location,
        details?.direction, details?.direction_to, details?.directionFrom
      ) || ""
    );

  const idx = buildSearchIndex(it, role); // { n, n_lat, n_cyr }
  const tokens = norm(query).split(/\s+/).filter(Boolean);
  let score = 0;

  const adds = (str, tok, inc = 6, start = 14) => {
    if (!str) return 0;
    const s = norm(str);
    if (s.startsWith(tok)) return start;
    return s.includes(tok) ? inc : 0;
  };

  tokens.forEach((tokRaw) => {
   const vars = [tokRaw, cyr2lat(tokRaw), lat2cyr(tokRaw)].map(norm);
    for (const tok of vars) {
      score += adds(title || "", tok, 12, 25);
      score += adds(providerName, tok, 9, 18);
      score += adds(hotel || "", tok, 7, 14);
      score += adds(city, tok, 8, 14);
      // общий хейстек
      if (idx.n.includes(tok) || idx.n_lat.includes(tok) || idx.n_cyr.includes(tok)) score += 6;
    }
  });

  const detected = detectCategoryFromQuery(query);
  const cat = svc?.category || details?.category || details?.type || "";
  if (detected && String(cat).toLowerCase().includes(detected)) score += 30;

  // лёгкий бонус свежим «upcoming» (если есть дата истечения в будущем)
  const exp = resolveExpireAt(it?.service || it || {});
  if (exp && exp > Date.now()) {
    const hoursLeft = Math.max(0, (exp - Date.now()) / 3600000);
    score += Math.min(12, 12 - Math.min(12, Math.floor(hoursLeft / 24))); // чем ближе дедлайн — тем выше
  }

  return score;
}

  /* ===================== search ===================== */
const search = async (opts = {}) => {
 const chosen=categorySearchFilters(opts.more ? appliedFilters : {...filters,...opts.overrides});
 if((chosen.stay_from&&chosen.stay_to&&chosen.stay_to<=chosen.stay_from)||(chosen.service_from&&chosen.service_to&&chosen.service_to<chosen.service_from)||(chosen.visit_from&&chosen.visit_to&&chosen.visit_to<chosen.visit_from)||(chosen.period_from&&chosen.period_to&&chosen.period_to<chosen.period_from)||(chosen.start_date&&chosen.end_date&&chosen.end_date<chosen.start_date)||(chosen.return_from&&chosen.return_to&&chosen.return_to<chosen.return_from)){setValidation(t('marketplace_product.invalid_dates'));return;}
 suggestVersion.current++;clearTimeout(suggestTimer.current);setValidation('');setSearchMode(true);setLoading(true);setError(null);setShowSuggest(false);
 const version=++searchVersion.current;
 const payload=Object.fromEntries(Object.entries({...chosen,limit:24,offset:opts.more?nextOffset:0}).filter(([,v])=>v!==undefined&&v!==null&&v!==''));
 if(!opts.more){setAppliedFilters(chosen);const params=new URLSearchParams(urlParams);['q','category','start_date','end_date','return_from','return_to','stay_from','stay_to','service_from','service_to','visit_from','visit_to','period_from','period_to','guests','adults','children','infants','traits','vehicle','duration','extras','companion_only','sort'].forEach(k=>{params.delete(k);if(payload[k]!==undefined)params.set(k,String(payload[k]));});setUrlParams(params,{replace:true});}
 try{
  const res=await apiPost('/api/marketplace/search',payload,role||false);
  if(version!==searchVersion.current)return;
  let list=normalizeList(res).filter(it=>isMarketplaceVisible(it,now));
  setItems(previous=>opts.more?[...new Map([...previous,...list].map(it=>[getServiceId(it),it])).values()]:list);
  setHasMore(Boolean(res.has_more));setNextOffset(Number(res.next_offset)||0);
 }catch{if(version===searchVersion.current){if(!opts.more)setItems([]);setError(t('marketplace_product.load_error'));}}
 finally{if(version===searchVersion.current)setLoading(false);}
};
const resetSearch=()=>{searchVersion.current++;suggestVersion.current++;setQ('');setCategory('');setStartDate('');setEndDate('');setReturnFrom('');setReturnTo('');setTravelers({adults:1,children:0,infants:0});setOptions({});setCompanionOnly(false);setSort('newest');setItems([]);setError(null);setValidation('');setShowSuggest(false);setSuggestions([]);setAppliedFilters(null);setHasMore(false);setLoading(false);setSearchMode(false);const params=new URLSearchParams(urlParams);['q','category','start_date','end_date','return_from','return_to','stay_from','stay_to','service_from','service_to','visit_from','visit_to','period_from','period_to','guests','adults','children','infants','traits','vehicle','duration','extras','companion_only','sort'].forEach(k=>params.delete(k));setUrlParams(params,{replace:true});};
useEffect(()=>{if(['q','category','start_date','end_date','return_from','return_to','stay_from','stay_to','service_from','service_to','visit_from','visit_to','period_from','period_to','guests','adults','children','infants','traits','vehicle','duration','extras','companion_only'].some(k=>initialSearch.current.has(k)))search();return()=>{searchVersion.current++;suggestVersion.current++;clearTimeout(suggestTimer.current);};},[]);

      // универсальная загрузка секции
  const loadSection = async (key, nextPage = 1) => {
    setSecPart(key, { loading: true, error: null });
    try {
      const qs = new URLSearchParams({
        page: String(nextPage),
        limit: String(SECTION_LIMIT),
        ...(category ? { category } : {}),
      }).toString();
      const res = await apiGet(`/api/marketplace/sections/${key}?${qs}`);
      const list = normalizeList(res).filter((it) => isMarketplaceVisible(it, now));
      const total = (res?.total ?? res?.data?.total ?? res?.count ?? res?.total_count ?? 0) | 0;
      const page  = (res?.page ?? res?.data?.page ?? nextPage) | 0;
      setSecPart(key, { items: list, total, page });
        } catch (e) {
      console.error(`loadSection ${key} error:`, e);
      setSecPart(key, { items: [], total: 0, error: t("common.loading_error") || "Не удалось загрузить данные" });
    } finally {
      setSecPart(key, { loading: false });
    }
  };

  // При смене категории перегружаем ленты, если не в режиме поиска
  useEffect(() => {
    if (!searchMode) ["top","new","upcoming"].forEach((k) => loadSection(k, 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category,searchMode]);
 

  useEffect(() => {
      (async () => {
        try {
          if (role === "client") {
            // клиентское избранное (как было)
            const ids = await apiGet("/api/wishlist/ids", "client");
            const arr = Array.isArray(ids) ? ids : [];
            setFavIds(new Set(arr.map(x => String(x))));
          } else if (role === "provider") {
            // провайдерское избранное
            const list = await apiProviderFavorites();
            const ids =
              (Array.isArray(list) ? list : [])
                .map(x => x.service_id ?? x.service?.id ?? x.id) // берём id услуги
                .filter(Boolean)
            .map(x => String(x));
            setFavIds(new Set(ids));
          } else {
            // гость — пусто
            setFavIds(new Set());
          }
        } catch {
          setFavIds(new Set());
        }
      })();
    }, [role]);

  // тут тоггл сердечка из маркетплэйс *
  
  const toggleFavorite = async (id) => {
  const key = String(id);

  // ----- КЛИЕНТ -----
  if (role === "client") {
    try {
      const res = await apiPost("/api/wishlist/toggle", { serviceId: id }, "client");
      const added = !!res?.added;
      setFavIds((prev) => {
        const next = new Set(prev);
        if (added) next.add(key); else next.delete(key);
        return next;
      });
      tSuccess(
        added
          ? t("favorites.added_toast") || "Добавлено в избранное"
          : t("favorites.removed_toast") || "Удалено из избранного"
      );
    } catch (e) {
      const msg = (e && (e.status || e.code || e.message)) || "";
      const needLogin = String(msg).includes("401") || String(msg).includes("403");
      tError(
        needLogin
          ? (t("auth.login_required") || "Войдите как клиент")
          : (t("toast.favoriteError") || "Не удалось изменить избранное")
      );
    }
    return;
  }

  // ----- ПРОВАЙДЕР -----
  if (role === "provider") {
    // оптимистично переворачиваем локальное состояние
    const flipTo = !favIds.has(key);
    setFavIds((prev) => {
      const next = new Set(prev);
      if (flipTo) next.add(key); else next.delete(key);
      return next;
    });

    try {
      const res = await apiToggleProviderFavorite(id);

      // если сервер явно прислал added — синхронизируемся
      if (typeof res?.added === "boolean" && res.added !== flipTo) {
        setFavIds((prev) => {
          const next = new Set(prev);
          if (res.added) next.add(key); else next.delete(key);
          return next;
        });
      }

      // обновим бейдж в шапке
      window.dispatchEvent(new Event("provider:favorites:changed"));

      (flipTo ? tSuccess : tInfo)(
        flipTo
          ? t("favorites.added_toast") || "Добавлено в избранное"
          : t("favorites.removed_toast") || "Удалено из избранного",
        { autoClose: 1800, toastId: `fav-${id}-${flipTo ? "add" : "rem"}` }
      );
    } catch (e) {
      // откат при ошибке
      setFavIds((prev) => {
        const next = new Set(prev);
        if (flipTo) next.delete(key); else next.add(key);
        return next;
      });

      const msg = (e && (e.status || e.code || e.message)) || "";
      const needLogin = String(msg).includes("401") || String(msg).includes("403");
      tError(
        needLogin
          ? (t("auth.provider_login_required") || "Войдите как поставщик")
          : (t("toast.favoriteError") || "Не удалось изменить избранное"),
        { autoClose: 1800, toastId: `fav-${id}-${flipTo ? "add" : "rem"}` }
      );
    }
    return;
  }

  // ----- ГОСТЬ -----
  tInfo(t("auth.login_required") || "Войдите как клиент/поставщик", { autoClose: 1800 });
};


  const quickCategories = [
    { value: "", label: t("marketplace.category_all", { defaultValue: "Все" }) },
    { value: "refused_tour", label: t("marketplace.category_tours", { defaultValue: "Отказные туры" }) },
    { value: "refused_hotel", label: t("marketplace.category_hotels", { defaultValue: "Отказные отели" }) },
    { value: "refused_flight", label: t("marketplace.category_flights", { defaultValue: "Отказные авиабилеты" }) },
    { value: "refused_ticket", label:t('category.refused_ticket') },
    ...['hotel','restaurant','media','activity'].map(value=>({value,label:t('service_options.'+value)})),
    { value: "refused_event_ticket", label: t("marketplace.category_events", { defaultValue: "Отказные билеты" }) },
    { value: "guide", label: t("marketplace.category_guides", { defaultValue: "Гиды" }) },
    { value: "transport", label: t("marketplace.category_transport", { defaultValue: "Транспорт" }) },
    { value: "author_tour", label: t("marketplace.category_author_tours", { defaultValue: "Авторские туры" }) },
    { value: "visa_support", label: t("marketplace.category_visa", { defaultValue: "Визовая поддержка" }) },
  ];

  const runSearch = () => {
    search();
  };

  function selectCategory(nextCategory) {
    if (nextCategory === category) return;
    const pair = nextCategory === 'author_tour' && guests === 1;
    if (pair) setTravelers({...travelers, adults: 2});
    setCategory(nextCategory);
    setStartDate('');
    setEndDate('');
    setReturnFrom('');
    setReturnTo('');
    setOptions({});
    setCompanionOnly(false);
    search({overrides: {
      ...(pair ? {guests: 2, adults: 2} : {}),
      category: nextCategory || undefined,
      start_date: undefined, end_date: undefined, return_from: undefined, return_to: undefined,
      stay_from: undefined, stay_to: undefined, service_from: undefined, service_to: undefined,
      visit_from: undefined, visit_to: undefined, period_from: undefined, period_to: undefined,
      ...optionParams({}), companion_only: undefined,
    }});
  }

        // ====== Рендер открытой после оплаты услуги ======
  const renderOpenedServiceBlock = () => {
    if (!openedServiceId) return null;

    const sid = getServiceId(openedService);

    return (
      <section className={contactView ? "mp-tour-contacts" : "mb-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm"}>
        {contactView ? (
          <header className="mp-tour-contacts-heading">
            <Link to={contactReturn || '/otkaznye-tury-iz-tashkenta'}><ArrowLeft size={17} aria-hidden="true"/>{contactReturnIsTour ? contactCopy('Назад к туру','Turga qaytish','Back to the tour') : contactCopy('К списку туров','Turlar ro‘yxati','All tours')}</Link>
            <h1>{contactCopy('Наличие и контакты','Mavjudlik va kontaktlar','Availability and contacts')}</h1>
          </header>
        ) : (
        <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-emerald-900">
              {openedUnlockSuccess
                ? t("marketplace.opened_contacts_title", {
                    defaultValue: "Контакты открыты по этой услуге",
                  })
                : t("marketplace.opened_service_title", {
                    defaultValue: "Открытая услуга",
                  })}
            </h2>
            <p className="text-sm text-emerald-800">
              {t("marketplace.opened_contacts_hint", {
                defaultValue:
                  "Карточка загружена отдельно, чтобы пользователь сразу видел результат после оплаты.",
              })}
            </p>
          </div>

          <a
            href={`/marketplace?opened=${encodeURIComponent(openedServiceId)}&unlock=success`}
            className="text-sm font-semibold text-emerald-900 underline underline-offset-4"
          >
            #{openedServiceId}
          </a>
        </div>
        )}

        {openedServiceLoading && (
          <div className="rounded-xl border border-emerald-100 bg-white px-4 py-3 text-sm text-emerald-800">
            {t("common.loading", { defaultValue: "Загрузка…" })}
          </div>
        )}

        {!openedServiceLoading && openedServiceError && (
          <div className="rounded-xl border border-red-200 bg-white px-4 py-3 text-sm text-red-600">
            {openedServiceError}
          </div>
        )}

        {!openedServiceLoading && !openedServiceError && openedService && (
          <div className={contactView ? 'mp-tour-contacts-card' : 'mp-offer-list'}>
            <ServiceCard
              key={sid || openedServiceId}
              item={openedService}
              contactOnly={contactView}
              horizontal={!contactView}
              now={now}
              viewerRole={role}
              isFav={sid ? favIds.has(String(sid)) : false}
              onToggleFavorite={() => sid && toggleFavorite(sid)}
              onQuickRequest={(serviceId, providerId, title) =>
                openQuickRequest(serviceId ?? sid, providerId, title)
              }
              onBook={openBooking}
            />
          </div>
        )}
      </section>
    );
  };

        // ====== Рендер блока секции (как отдельная карточка) ======
  const renderSectionBlock = (key) => {
    const meta = SECTIONS.find((s) => s.key === key) || { labelKey: key, fallback: key };
    const data = sec[key];
    const title = t(meta.labelKey) || meta.fallback;

    return (
      <section key={key} className="mb-8">
        <div className="rounded-xl border bg-white shadow-sm">
          {/* Хедер секции */}
          <div className="flex items-center justify-between px-4 py-3 border-b bg-gray-50 rounded-t-xl">
            <h2 className="text-base font-semibold text-gray-800">{title}</h2>

            {data.total > SECTION_LIMIT && (
              <div className="flex items-center gap-2">
                <button
                  className="px-3 py-1.5 border rounded bg-white hover:bg-gray-50 disabled:opacity-50"
                  onClick={() => loadSection(key, data.page - 1)}
                  disabled={data.page <= 1 || data.loading}
                  aria-label={t("pagination.prev") || "Предыдущая"}
                >
                  «
                </button>
                <span className="text-sm text-gray-600">
                  {data.page} / {Math.max(1, Math.ceil(data.total / SECTION_LIMIT))}
                </span>
                <button
                  className="px-3 py-1.5 border rounded bg-white hover:bg-gray-50 disabled:opacity-50"
                  onClick={() => loadSection(key, data.page + 1)}
                  disabled={data.page >= Math.ceil(data.total / SECTION_LIMIT) || data.loading}
                  aria-label={t("pagination.next") || "Следующая"}
                >
                  »
                </button>
              </div>
            )}
          </div>

          {/* Контент секции */}
          <div className="p-4">
            {data.loading && (
              <div className="text-gray-500">{t("common.loading") || "Загрузка…"}.</div>
            )}
            {!data.loading && data.error && <div className="text-red-600">{data.error}</div>}
            {!data.loading && !data.error && data.items.length === 0 && (
              <div className="mp-empty"><Search size={30}/><h3>{t('marketplace.no_results')}</h3><p>{t('marketplace_travelers.empty_hint')}</p><button type="button" onClick={resetSearch}>{t('marketplace_product.reset')}</button></div>
            )}
            {!data.loading && !data.error && !!data.items.length && (
              <div className="mp-offer-list">
                {data.items.map((it) => {
                  const sid = getServiceId(it);
                  return (
                    <ServiceCard
                      horizontal
                      key={sid || JSON.stringify(it)}
                      item={it}
                      now={now}
                      viewerRole={role}
                      isFav={sid ? favIds.has(String(sid)) : false}
                      onToggleFavorite={() => sid && toggleFavorite(sid)}
                      onQuickRequest={(serviceId, providerId, title) =>
                        openQuickRequest(serviceId ?? sid, providerId, title)
                      }
                      onBook={openBooking}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>
    );
  };
 
  return (
    <div className="mp-product mx-auto max-w-7xl px-4 py-5 md:px-6 md:py-8">
      {contactView ? renderOpenedServiceBlock() : <>
      {!isLoggedIn && (
          <div className="mb-5 flex items-center justify-end gap-3">
            <a
              href={`/client/login?redirect=${encodeURIComponent(location.pathname + location.search)}`}
              className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-bold text-slate-800 transition hover:border-slate-400 hover:bg-slate-50"
            >
              {t("marketplace.sign_in", { defaultValue: "Войти" })}
            </a>
            <a
              href={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`}
              className="text-sm font-bold text-slate-700 underline decoration-slate-300 underline-offset-4 transition hover:text-orange-600"
            >
              {t("marketplace.become_provider", { defaultValue: "Стать поставщиком" })}
            </a>
          </div>
        )}

      <section className="mp-hero">
        <p className="mb-2 text-xs font-black uppercase text-orange-600">
          {t("marketplace.hero_eyebrow", { defaultValue: "Travella Marketplace" })}
        </p>
        <h1 className="max-w-4xl text-2xl font-black text-slate-950 md:text-4xl">
          {t("marketplace.hero_title", { defaultValue: "Найдите и забронируйте туристические услуги" })}
        </h1>
        <p className="mt-2 max-w-3xl text-sm font-medium leading-6 text-slate-600 md:text-base">
          {t("marketplace.hero_subtitle", { defaultValue: "Гиды, транспорт, отели и туры от проверенных поставщиков в одном месте." })}
        </p>

        <div className="mp-categories" role="group" aria-label={t("marketplace.categories", { defaultValue: "Категории услуг" })}>
          {quickCategories.map((option) => (
            <button
              key={option.value || "all"}
              type="button"
              aria-pressed={category === option.value}
              onClick={() => selectCategory(option.value)}
              className={`min-h-10 shrink-0 rounded-lg border px-4 text-sm font-bold transition ${category === option.value ? "border-slate-950 bg-slate-950 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-slate-400"}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </section>

      <section className="mp-search-panel" aria-labelledby="marketplace-search-heading">
        <h2 id="marketplace-search-heading" className="mp-search-heading">{t("marketplace_product.search_title")}</h2>
        <div className={`mp-search-grid${dateMode === "travel" ? " mp-search-grid-travel" : ""}`}>
          <div className="mp-destination">
          <label htmlFor="marketplace-destination" className="mp-field-label">{t("marketplace_product.destination")}</label>
          <div className="mp-destination-input">
          <Search size={18} aria-hidden="true"/>
          <input id="marketplace-destination"
            role="combobox" aria-autocomplete="list" aria-expanded={showSuggest&&suggestions.length>0} aria-controls="marketplace-suggestions" aria-activedescendant={showSuggest&&activeSuggestion>=0?'mp-suggestion-'+activeSuggestion:undefined} aria-label={t('marketplace.search_placeholder')}
            ref={inputRef}
            value={q}
            onKeyDown={(e) => {
              if(e.key==='Escape'){setShowSuggest(false);return;}
              if(e.key==='ArrowDown'){e.preventDefault();setActiveSuggestion(i=>Math.min(i+1,suggestions.length-1));return;}
              if(e.key==='ArrowUp'){e.preventDefault();setActiveSuggestion(i=>Math.max(0,i-1));return;}
              if(e.key==='Enter'){e.preventDefault();if(showSuggest&&activeSuggestion>=0&&suggestions[activeSuggestion]){const value=suggestions[activeSuggestion];setQ(value);search({overrides:{q:value}});}else runSearch();}
            }}
            onChange={(e) => {
              const val = e.target.value;const suggestionId=++suggestVersion.current;setActiveSuggestion(-1);
              setQ(val);
              // debounce подсказок
              clearTimeout(suggestTimer.current);
              if (!val.trim()) {
                setSuggestions([]);
                setShowSuggest(false);
                return;
              }
              suggestTimer.current = setTimeout(async () => {
                try {
                  // 1) бек-энд подсказки
                  const resp = await apiGet(
                    `/api/marketplace/suggest?q=${encodeURIComponent(val)}&limit=8`
                  );
                  let list = normalizeList(resp)
                    .map((x) => String(x.title || x.name || x).trim())
                    .filter(Boolean);
                  // 2) fallback: берём секции и строим подсказки локально
                  if (!list.length) {
                    const pool = []
                      .concat(sec.top.items, sec.new.items, sec.upcoming.items)
                      .slice(0, 60);
                    const seen = new Set();
                    list = pool
                      .map((it) => {
                       const { title, inlineProvider } = extractServiceFields(it, role);
                        const prov =
                          inlineProvider?.display_name ||
                          inlineProvider?.company_name ||
                          inlineProvider?.name ||
                          "";
                        return [title, prov];
                      })
                      .flat()
                      .filter(Boolean)
                      .filter((s) => matchQuery(val, { service: { title: s } }))
                      .filter((s) => (seen.has(s) ? false : (seen.add(s), true)))
                      .slice(0, 8);
                  }
                  if(suggestionId!==suggestVersion.current)return;
                  setSuggestions(list);
                  setShowSuggest(true);
                } catch {
                  if(suggestionId!==suggestVersion.current)return;setSuggestions([]);
                  setShowSuggest(false);
                }
              }, 250);
            }}
          placeholder={t("marketplace.search_placeholder") || "Поиск по услугам, странам, городам…"}
                    onFocus={() => suggestions.length && setShowSuggest(true)}
            onBlur={() => setTimeout(() => setShowSuggest(false), 120)}
          />
          </div>
          {/* выпадающий список подсказок */}
          {showSuggest && suggestions.length > 0 && (
            <ul id="marketplace-suggestions" role="listbox" className="mp-suggestions">
              {suggestions.map((sug, i) => (
                <li
                  id={`mp-suggestion-${i}`} role="option" aria-selected={activeSuggestion===i}
                  key={`${sug}-${i}`}
                  className="px-3 py-2 text-sm hover:bg-gray-50 cursor-pointer"
                  onMouseDown={() => {
                    setQ(sug);
                    setShowSuggest(false);
                    search({overrides:{q:sug}});
                  }}
                >
                  {sug}
                </li>
              ))}
            </ul>
          )}
          </div>

          <div className={'mp-date-ranges '+(dateMode!=='travel'?'mp-date-ranges-simple':'')}>{dateMode==='travel'?[
            ['departure',startDate,setStartDate,endDate,setEndDate],['return',returnFrom,setReturnFrom,returnTo,setReturnTo]
          ].map(([kind,from,setFrom,to,setTo])=><fieldset className="mp-date-range" key={kind}>
            <legend>{t('marketplace_ranges.'+kind)}</legend>
            <div>{[['from',from,setFrom],['to',to,setTo]].map(([bound,value,setValue])=><label key={bound}>
              <span className="mp-field-label">{t('marketplace_ranges.'+bound)}</span>
              <input type="date" value={value} onInput={e=>setValue(e.currentTarget.value)} onChange={e=>setValue(e.target.value)} aria-label={t('marketplace_ranges.'+kind)+' — '+t('marketplace_ranges.'+bound)} className="mp-date-input"/>
            </label>)}</div>
          </fieldset>):<fieldset className="mp-date-range"><legend>{t('marketplace_ranges.'+(dateMode==='hotel'?'stay':dateMode==='event'?'visit':dateMode==='all'?'period':'service'))}</legend><div>{[
            [dateMode==='hotel'?'checkin':'from',startDate,setStartDate],[dateMode==='hotel'?'checkout':'to',endDate,setEndDate]
          ].map(([bound,value,setValue])=><label key={bound}><span className="mp-field-label">{t('marketplace_ranges.'+bound)}</span><input type="date" value={value} onInput={e=>setValue(e.currentTarget.value)} onChange={e=>setValue(e.target.value)} aria-label={t('marketplace_ranges.'+(dateMode==='hotel'?'stay':dateMode==='event'?'visit':dateMode==='all'?'period':'service'))+' — '+t('marketplace_ranges.'+bound)} className="mp-date-input"/></label>)}</div></fieldset>}</div>
          <TravelerSelector value={travelers} onChange={setTravelers}/>

        <button
          type="button"
          onClick={runSearch}
          className="mp-find"
          disabled={loading}
        >
          {t("common.find") || "Найти"}
          <ArrowRight size={17} aria-hidden="true"/>
        </button>
        </div>
        <div className="mp-search-controls">
          {(optionScope.transport || optionScope.traits.length > 0) && (
            <ServiceOptions key={category} filter transport={optionScope.transport} visibleTraits={optionScope.traits}
              filterLabel={optionScope.transport ? 'transport_filters' : 'service_filters'}
              value={options} onChange={v=>{setOptions(v);search({overrides:optionParams(v)});}}/>
          )}
          {optionScope.companion && <label className="mp-companion"><input type="checkbox" checked={companionOnly} onChange={event => {setCompanionOnly(event.target.checked);search({overrides:{companion_only:event.target.checked}});}} />{t("marketplace.companion_only", { defaultValue: "Ищут попутчика" })}</label>}
          <button type="button" onClick={resetSearch} className="mp-reset"><RotateCcw size={15} aria-hidden="true"/>{t('marketplace_product.reset')}</button>
        </div>
        {dateMode==='service'&&<p className="mt-3 text-xs text-slate-500">{t('marketplace_ranges.service_hint')}</p>}
      </section>

      {searchMode&&appliedFilters&&<div className="mp-applied" aria-label={t('marketplace_product.applied')}><SlidersHorizontal size={16}/>{[appliedFilters.q,quickCategories.find(c=>c.value===appliedFilters.category)?.label,(appliedFilters.stay_from||appliedFilters.stay_to)&&t('marketplace_ranges.stay')+': '+(appliedFilters.stay_from||'…')+' — '+(appliedFilters.stay_to||'…'),(appliedFilters.service_from||appliedFilters.service_to||appliedFilters.visit_from||appliedFilters.visit_to||appliedFilters.period_from||appliedFilters.period_to)&&t('marketplace_ranges.'+(appliedFilters.visit_from||appliedFilters.visit_to?'visit':appliedFilters.period_from||appliedFilters.period_to?'period':'service'))+': '+(appliedFilters.service_from||appliedFilters.visit_from||appliedFilters.period_from||'…')+' — '+(appliedFilters.service_to||appliedFilters.visit_to||appliedFilters.period_to||'…'),(appliedFilters.start_date||appliedFilters.end_date)&&t('marketplace_ranges.departure')+': '+(appliedFilters.start_date||'…')+' — '+(appliedFilters.end_date||'…'),(appliedFilters.return_from||appliedFilters.return_to)&&t('marketplace_ranges.return')+': '+(appliedFilters.return_from||'…')+' — '+(appliedFilters.return_to||'…'),travelerSummary(t,{adults:appliedFilters.adults||1,children:appliedFilters.children||0,infants:appliedFilters.infants||0})].filter(Boolean).map((value,index)=><span key={index}>{value}</span>)}<p>{t('marketplace_product.availability')}</p></div>}
      {searchMode&&appliedFilters&&Object.keys(filters).some(key=>String(filters[key]||'')!==String(appliedFilters[key]||''))&&<p className="mb-4 rounded-lg border border-orange-100 bg-orange-50 px-4 py-3 text-sm text-orange-800" role="status">{t('marketplace_product.filters_changed')}</p>}
      {validation&&<p className="mp-validation" role="alert">{validation}</p>}
      {role&&<OfferWishes key={role} role={role} lang={i18n.language.slice(0,2)}/>}
      {renderOpenedServiceBlock()}

            {/* Список / секции */}
      {searchMode ? (
        <div className="mp-results" aria-busy={loading}><div className="mp-results-heading"><div><h2>{t('marketplace_product.results')}</h2><p aria-live="polite">{loading?t('common.loading'):t('marketplace_product.loaded',{count:items.length})}</p></div><label><span className="mp-field-label">{t('marketplace_product.sort')}</span><select value={sort} onChange={e=>{setSort(e.target.value);search({overrides:{sort:e.target.value}});}}>{['newest','oldest'].map(key=><option key={key} value={key}>{t('marketplace_product.'+key)}</option>)}</select></label></div>
          {loading && <div className="text-gray-500">{t("common.loading") || "Загрузка…"}.</div>}
          {!loading && error && <div className="mp-error" role="alert">{error}<button type="button" onClick={()=>search()}>{t('marketplace_product.retry')}</button></div>}
          {!loading && !error && !items.length && (
            <div className="mp-empty"><Search size={30}/><h3>{t('marketplace.no_results')}</h3><p>{t('marketplace_product.empty_hint')}</p><button type="button" onClick={resetSearch}>{t('marketplace_product.reset')}</button></div>
          )}
          {!loading && !error && !!items.length && (
            <div className="mp-offer-list">
              {items.map((it) => {
                const sid = getServiceId(it);
                return (
                  <ServiceCard
                    horizontal
                    key={sid || JSON.stringify(it)}
                    item={it}
                    now={now}
                    viewerRole={role}
                    highlightQuery={appliedFilters?.q||""}             // 🔍 подсветка
                    isFav={sid ? favIds.has(String(sid)) : false}
                    onToggleFavorite={() => sid && toggleFavorite(sid)}
                    onQuickRequest={(serviceId, providerId, title) =>
                      openQuickRequest(serviceId ?? sid, providerId, title)
                    }
                    onBook={openBooking}
                  />
                );
              })}
            </div>
          )}
          {!loading&&!error&&hasMore&&<button className="mp-more" type="button" onClick={()=>search({more:true})}>{t('marketplace_product.more')}<ArrowRight size={16}/></button>}
       </div>
      ) : (
        <>
          {renderSectionBlock("top")}
          {renderSectionBlock("new")}
          {renderSectionBlock("upcoming")}
        </>
      )}
      </>}
     {/* Модалка быстрого запроса */}
      {bookingReceipt && <aside className="fixed inset-x-3 bottom-3 z-[4000] mx-auto max-w-lg rounded-2xl border border-[#ffad7a] bg-white p-4 shadow-lg" aria-label={t('public_resale.booking_sent')}>
        <button type="button" onClick={() => setBookingReceipt(null)} aria-label={t('actions.close')} className="absolute right-2 top-2 h-11 w-11 rounded-lg text-xl focus-visible:outline">×</button>
        <div role="status" className="pr-10">
          <strong>{t('public_resale.booking_sent')}</strong>
          <p className="mt-1 break-words text-sm">{bookingReceipt.title}</p>
          <p className="mt-1 text-sm text-slate-700">{t('public_resale.booking_wait')}</p>
        </div>
        <Link to={bookingReceipt.path} className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#ffead2] px-3 text-sm font-bold text-[#21140e] focus-visible:outline">
          {t('public_resale.view_bookings')} <ArrowRight size={16} aria-hidden="true"/>
        </Link>
      </aside>}
      <QuickRequestModal serviceTitle={qrServiceTitle} open={qrOpen} onClose={() => setQrOpen(false)} onSubmit={submitQuickRequest} />
      <MarketplaceBookingModal
        open={Boolean(bookingService)}
        service={bookingService}
        busy={bookingBusy}
        onClose={() => !bookingBusy && setBookingService(null)}
        onSubmit={submitBooking}
      />
    </div>
  );
}
