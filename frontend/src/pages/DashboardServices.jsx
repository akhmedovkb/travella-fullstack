import { ProviderServiceRevision } from "../components/ServiceRevisionPanels";
import {canonicalServiceCategory, GUIDE_CATEGORY_IDS, TRANSPORT_CATEGORY_IDS, hasVehicleOptions} from '../config/providerServiceCatalog';
import ServiceOptions from '../components/ServiceOptions';
import {editorText,fillEditorText} from "../utils/refusalEditorCopy";
import LinkedDatesNotice from "../components/LinkedDatesNotice";
import {BuyerCount} from '../components/WishTools';
import RefusalPricingEditor, {pricingErrors} from "../components/RefusalPricingEditor";
import useEditorRecovery from "../components/useEditorRecovery";
import EditorRecoveryNotice from "../components/EditorRecoveryNotice";
import {updateLinkedDates,validateModerationEditor,editorRecoveryKey} from "../utils/moderationEditor";
import AuthorDayServices from '../components/AuthorDayServices';
import PreliminaryTourPrice from '../components/PreliminaryTourPrice';
import AuthorTourTranslationEditor from '../components/AuthorTourTranslationEditor';
import useAuthorTourTranslations from '../components/useAuthorTourTranslations';
import {tourTextFields,translatedTourText,localizedTourDetails} from '../utils/authorTourContent';
import {authorTourLabel} from '../utils/authorTourLabel';
import useAuthorDraftAutosave,{clearAuthorDraft} from '../components/useAuthorDraftAutosave';
import '../styles/authorTourWorkspace.css';
import AUTHOR_TOUR_INCLUDED_GROUPS from '../../../backend/config/authorTourInclusions.json';
import AuthorTourInlineWorkflow from '../components/AuthorTourInlineWorkflow';
import { CompanionEditor, CompanionSummary, companionError } from "../components/Companion";
import { GalaDinnerEditor, GalaDinnerSummary, galaDinnerError } from "../components/GalaDinner";
// frontend/src/pages/DashboardServices.jsx
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import axios from "axios";
import ISO6391 from "iso-639-1";
import Select from "react-select";
import AsyncCreatableSelect from "react-select/async-creatable";
import { useTranslation } from "react-i18next";
import {CorrectionTimeline} from "../components/CorrectionTracking";
import { ProviderCorrectionContext, ProviderCorrectionNote, ProviderCorrectionPanel, useProviderCorrections } from "../components/ProviderServiceCorrections";
import ConfirmModal from "../components/ConfirmModal";
import { tSuccess, tError, tWarn } from "../shared/toast";
import { redirectToPaymeGuide } from "../utils/paymeGuide";
import { SERVICE_FIELD_OPTIONS } from "../constants/serviceFieldOptions";
import { getServiceUrgency } from "../utils/serviceUrgency";
import { PROVIDER_SERVICE_LABELS } from "../config/providerServiceCatalog";
import { marketplaceGroups } from "../config/marketplaceProducts";
import {
  BadgeDollarSign,
  CalendarDays,
  CheckCircle2,
  Clock3,
  ImageIcon,
  Languages,
  Layers3,
  MapPin,
  Plus,
  Search,
  ShieldCheck,
  Users,
} from "lucide-react";

const DEFAULT_DETAILS = {
  directionCountry: "",
  directionFrom: "",
  directionTo: "",
  startDate: "",
  endDate: "",
  hotel: "",
  accommodationCategory: "",
  accommodation: "",
  adt: "",
  chd: "",
  inf: "",
  food: "",
  halal: false,
  transfer: "",
  changeable: false,
  visaIncluded: false,
  insuranceIncluded: false,
  earlyCheckIn: false,
  arrivalFastTrack: false,
  netPrice: "",
  grossPrice: "",
  expiration: "",
  isActive: true,
  flightType: "one_way",
  airline: "",
  returnDate: "",
  startFlightDate: "",
  endFlightDate: "",
  flightDetails: "",
  eventName: "",
  eventCategory: "",
  location: "",
  ticketDetails: "",
  description: "",
  visaCountry: "",
  proofImages: [],
  flexibleDates: false,
  duration: "",
  tourFormat: "group",
  program: "",
  programDays: [],
  programDaysText: "",
  included: [],
  includedText: "",
  notIncluded: [],
  notIncludedText: "",
  minPax: "",
  maxPax: "",
  guideLanguages: [],
  guideLanguage: "",
  meetingPoint: "",
  cancellationPolicy: "",
};

const EXTENDED_AGENT_CATEGORIES = [
  "refused_tour",
  "author_tour",
  "refused_hotel",
  "refused_flight",
  "refused_ticket",
  "refused_event_ticket",
  "visa_support",
];

const CATEGORY_META = {
  refused_tour: { label: "Отказной тур", hint: "Готовый турпакет с ограниченным сроком продажи" },
  refused_hotel: { label: "Отказной отель", hint: "Подтверждённое размещение по специальной цене" },
  refused_flight: { label: "Отказной авиабилет", hint: "Авиабилет, который нужно быстро перепродать" },
  refused_ticket: { label: "Отказной билет на поезд или автобус", hint: "Билет на поезд или автобус" },
  refused_event_ticket: { label: "Билет на мероприятие", hint: "Концерт, выставка, матч или другое событие" },
  visa_support: { label: "Визовая поддержка", hint: "Помощь с документами и оформлением визы" },
  author_tour: { label: "Авторский тур", hint: "Собственная программа тура с расписанием" },
  city_tour_guide: { label: "Городская экскурсия", hint: "Экскурсия с гидом по городу" },
  mountain_tour_guide: { label: "Экскурсия в горы", hint: "Маршрут с гидом за пределами города" },
  desert_tour_guide: { label: "Тур в пустыню", hint: "Экскурсионная программа в пустыне" },
  safari_tour_guide: { label: "Сафари-тур", hint: "Приключенческая программа с гидом" },
  city_tour_transport: { label: "Транспорт для тура по городу", hint: "Автомобиль с водителем для городской программы" },
  mountain_tour_transport: { label: "Транспорт для тура в горы", hint: "Подходящий транспорт для загородного маршрута" },
  desert_tour_transport: { label: "Транспорт для тура в пустыню", hint: "Транспорт для маршрута по пустыне" },
  safari_tour_transport: { label: "Транспорт для сафари", hint: "Автомобиль для сафари-программы" },
  one_way_transfer: { label: "Трансфер в одну сторону", hint: "Поездка между двумя точками" },
  dinner_transfer: { label: "Трансфер на ужин", hint: "Подача автомобиля к ресторану и обратно" },
  border_transfer: { label: "Трансфер до границы", hint: "Поездка к пограничному пункту" },
  hotel_room: { label: "Номер в отеле", hint: "Размещение в выбранной категории номера" },
  hotel_transfer: { label: "Трансфер отеля", hint: "Встреча или проводы гостей отеля" },
  hall_rent: { label: "Аренда зала", hint: "Конференц-зал или площадка для мероприятия" },
};

function getCategoryMeta(category, t) {
  const meta = CATEGORY_META[category] || { label: PROVIDER_SERVICE_LABELS[category] || category, hint: "Услуга для клиентов Marketplace" };
  return { ...meta, label: t(`category.${category}`, { defaultValue: meta.label }) };
}

const HISTORICAL_REFUSED_CATEGORIES = [
  "refused_tour",
  "author_tour",
  "refused_hotel",
  "refused_flight",
  "refused_ticket",
  "refused_event_ticket",
];

const foodOptions = SERVICE_FIELD_OPTIONS.meal.map((x) => [x.code, `${x.code} — ${x.label}`]);
const transferOptions = SERVICE_FIELD_OPTIONS.hotelTransfer;

function optionValue(option) {
  return typeof option === "string" ? option : option?.code || "";
}

function optionText(option) {
  if (typeof option === "string") return option;
  return option?.label ? `${option.code} — ${option.label}` : option?.code || "";
}

function isEventTicketCategory(category) {
  return ["refused_ticket", "refused_event_ticket"].includes(String(category || "").toLowerCase());
}

const FLIGHT_DETAILS_EXAMPLE =
  "15MAY HH-9911 TASDXB 18:00 21:00\n22MAY HH-9912 DXBTAS 22:00 05:00\n\n23KG/8KG";

function normalizeFlightDetails(value) {
  return String(value || "")
    .replace(/\r\n/g, "\n")
    .replace(/\t/g, " ")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .join("\n")
    .trim();
}

function validateFlightDetailsFormat(value) {
  const normalized = normalizeFlightDetails(value);
  if (!normalized) return false;

  const lines = normalized.split("\n").map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return false;

  const baggageLine = lines[lines.length - 1];
  const flightLines = lines.slice(0, -1);

  const flightLineRe = /^\d{2}[A-Z]{3}\s+[A-Z0-9]{2,3}-?\d{2,5}\s+[A-Z]{6}\s+\d{2}:\d{2}\s+\d{2}:\d{2}$/i;
  const baggageRe = /^\d{1,2}\s*KG\s*\/\s*\d{1,2}\s*KG$/i;

  return flightLines.every((line) => flightLineRe.test(line)) && baggageRe.test(baggageLine);
}

function cx(...classes) {
  return classes.filter(Boolean).join(" ");
}

function parseMoney(value) {
  if (value === undefined || value === null || String(value).trim() === "") return NaN;
  const normalized = String(value).replace(/\s+/g, "").replace(/,/g, ".");
  const n = Number.parseFloat(normalized);
  return Number.isFinite(n) ? n : NaN;
}

function compactDeep(value) {
  if (Array.isArray(value)) {
    return value
      .map(compactDeep)
      .filter((v) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && v.length === 0));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .map(([k, v]) => [k, compactDeep(v)])
        .filter(([, v]) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && v.length === 0))
    );
  }
  return value;
}

function buildServiceSavePayload({ category, title, description, price, images, details, isExtended }) {
  const net = parseMoney(details.netPrice);
  const gross = parseMoney(details.grossPrice);
  const simplePrice = parseMoney(price);
  const expirationDate = details.expiration ? new Date(details.expiration) : null;

  return compactDeep({
    title: String(title || "").trim(),
    category,
    images,
    price: isExtended ? undefined : simplePrice,
    description: isExtended ? undefined : description,
    details: isExtended
      ? {
          ...(category === "author_tour" ? normalizeAuthorTourDetailsForSave(details) : details),
          flightDetails: normalizeFlightDetails(details.flightDetails),
          netPrice: net,
          grossPrice: gross,
          proofImages: details.proofImages || [],
          ...(expirationDate && Number.isFinite(expirationDate.getTime())
            ? { expiration_ts: Math.floor(expirationDate.getTime() / 1000) }
            : {}),
        }
      : {
          ...details,
          proofImages: details.proofImages || [],
        },
  });
}

function stableFingerprint(value) {
  if (Array.isArray(value)) return `[${value.map(stableFingerprint).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableFingerprint(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function asDetails(service) {
  if (service?.details && typeof service.details === "object") return service.details;
  if (typeof service?.details === "string") {
    try {
      const parsed = JSON.parse(service.details);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function firstText(...values) {
  for (const value of values) {
    if (value !== undefined && value !== null && String(value).trim() !== "") return String(value).trim();
  }
  return "";
}

function parseServiceDateMs(value, endOfDay = true) {
  if (value === undefined || value === null || String(value).trim() === "") return NaN;

  if (typeof value === "number") {
    const ms = value > 9999999999 ? value : value * 1000;
    return Number.isFinite(ms) ? ms : NaN;
  }

  const raw = String(value).trim();

  if (/^\d+$/.test(raw)) {
    const n = Number(raw);
    const ms = n > 9999999999 ? n : n * 1000;
    return Number.isFinite(ms) ? ms : NaN;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const suffix = endOfDay ? "T23:59:59" : "T00:00:00";
    const ms = new Date(`${raw}${suffix}`).getTime();
    return Number.isFinite(ms) ? ms : NaN;
  }

  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : NaN;
}

function isPastServiceDate(value, now = Date.now()) {
  const ms = parseServiceDateMs(value, true);
  return Number.isFinite(ms) && ms < now;
}

function formatServiceDateRange(details) {
  const start = firstText(details.startDate, details.start_date, details.startFlightDate, details.departureFlightDate, details.eventDate);
  const end = firstText(details.endDate, details.end_date, details.endFlightDate, details.returnFlightDate, details.returnDate);
  if (start && end && start !== end) return `${start} → ${end}`;
  return start || end || "";
}

function getServiceRouteText(service, fallback = "—") {
  const d = asDetails(service);
  const category = String(service?.category || "").toLowerCase();

  if (category === "refused_hotel") {
    return [firstText(d.directionCountry, d.country), firstText(d.directionTo, d.city, d.location), firstText(d.hotel)]
      .filter(Boolean)
      .join(" / ") || fallback;
  }

  if (isEventTicketCategory(category)) {
    return [firstText(d.eventName, service?.title), firstText(d.location, d.directionTo, d.city), firstText(d.ticketDetails)]
      .filter(Boolean)
      .join(" / ") || fallback;
  }

  if (category === "visa_support") {
    return firstText(d.visaCountry, d.directionCountry, d.description, fallback);
  }

  const route = [firstText(d.directionFrom, d.fromCity), firstText(d.directionTo, d.toCity), firstText(d.hotel)]
    .filter(Boolean)
    .join(" → ");
  return route || firstText(d.location, d.city, d.city_slug, d.directionCountry, fallback);
}

function getServicePriceText(service, fallback = "—") {
  const d = asDetails(service);
  const price = firstText(d.grossPrice, d.priceGross, d.netPrice, d.priceNet, service?.price);
  if (!price) return fallback;
  const currency = firstText(d.currency, service?.price_currency, service?.currency, "USD");
  return `${price} ${currency}`;
}

function getStatusTone(status) {
  const s = String(status || "draft").toLowerCase();
  if (s === "published" || s === "approved") return "bg-emerald-50 text-emerald-700 ring-emerald-100";
  if (s === "pending") return "bg-blue-50 text-blue-700 ring-blue-100";
  if (s === "archived") return "bg-blue-50 text-blue-700 ring-blue-100";
  if (s === "deleted") return "bg-slate-100 text-slate-600 ring-slate-200";
  if (s === "rejected") return "bg-rose-50 text-rose-700 ring-rose-100";
  return "bg-slate-100 text-slate-700 ring-slate-200";
}

function getServiceStatusLabel(status, t) {
  const raw = String(status || "draft").toLowerCase();
  const key = raw === "approved" ? "published" : raw;

  return t(`service_status.${key}`, {
    defaultValue: t(`moderation.service_status.${key}`, {
      defaultValue: status || "draft",
    }),
  });
}

function serviceHasProof(service) {
  const d = asDetails(service);
  const proof = Array.isArray(d.proofImages) ? d.proofImages : Array.isArray(d.proof_images) ? d.proof_images : [];
  return proof.filter(Boolean).length;
}

function getServiceStatus(service) {
  return String(service?.status || service?.moderation_status || "draft").toLowerCase();
}

function isDeletedService(service) {
  return Boolean(service?.deleted_at || service?.deletedAt || getServiceStatus(service) === "deleted");
}

function isHistoricalRefusedService(service) {
  if (!service || isDeletedService(service)) return false;

  const category = String(service?.category || "").toLowerCase();
  if (!HISTORICAL_REFUSED_CATEGORIES.includes(category)) return false;

  const status = getServiceStatus(service);
  if (status !== "published" && status !== "approved") return false;

  const d = asDetails(service);

  const expirationValues = [
    service?.expiration_at,
    service?.expires_at,
    d.expiration_at,
    d.expiration,
    d.expiration_ts,
  ];

  if (expirationValues.some((value) => isPastServiceDate(value))) return true;

  const endValues = [
    service?.end_date,
    service?.endDate,
    d.endDate,
    d.end_date,
    d.returnDate,
    d.returnFlightDate,
    d.endFlightDate,
    d.checkoutDate,
  ];

  if (endValues.some((value) => isPastServiceDate(value))) return true;

  if (isEventTicketCategory(category) || category === "refused_flight") {
    return [d.eventDate, d.startDate, d.start_date, d.startFlightDate, d.departureFlightDate].some((value) =>
      isPastServiceDate(value)
    );
  }

  return false;
}

function isArchivedService(service) {
  return !isDeletedService(service) && (getServiceStatus(service) === "archived" || isHistoricalRefusedService(service));
}

function isPendingService(service) {
  const status = getServiceStatus(service);
  const moderation = String(service?.moderation_status || "").toLowerCase();
  return !isDeletedService(service) && !isArchivedService(service) && (status === "pending" || moderation === "pending");
}

function isPublishedService(service) {
  const status = getServiceStatus(service);
  return !isDeletedService(service) && !isArchivedService(service) && (status === "published" || status === "approved" || status === "active");
}

function isDraftService(service) {
  const status = getServiceStatus(service);
  return !isDeletedService(service) && !isArchivedService(service) && (status === "draft" || !status);
}

function isRejectedService(service) {
  return !isDeletedService(service) && !isArchivedService(service) && getServiceStatus(service) === "rejected";
}

function getServiceListBucket(service) {
  if (isDeletedService(service)) return "trash";
  if (isArchivedService(service)) return "archive";
  if (isPendingService(service)) return "pending";
  if (isPublishedService(service)) return "published";
  if (isRejectedService(service)) return "rejected";
  return "draft";
}

function getArchiveReasonLabel(service, t) {
  if (getServiceStatus(service) === "archived") {
    return t("service_archive.reason_archived", { defaultValue: "Архив" });
  }

  return t("service_archive.reason_completed", { defaultValue: "Завершено" });
}

function hasFilled(value) {
  return value !== undefined && value !== null && String(value).trim() !== "";
}

function hasFilledArray(value) {
  return Array.isArray(value) && value.some((x) => hasFilled(x));
}

function serviceRequiresProof(category) {
  const cat = String(category || "").toLowerCase();
  return cat.startsWith("refused_") || cat === "author_tour";
}

function authorProgramText(details = {}) {
  if (hasFilled(details.program)) return details.program;
  if (hasFilled(details.programDaysText)) return details.programDaysText;
  if (Array.isArray(details.programDays) && details.programDays.length) {
    return details.programDays
      .map((day, idx) => {
        if (typeof day === "string") return day;
        const title = day?.title || day?.name || "";
        const text = day?.text || day?.description || day?.program || "";
        return [`День ${day?.day || idx + 1}`, title, text].filter(Boolean).join(": ");
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function authorListText(value) {
  if (Array.isArray(value)) return value.filter(Boolean).join("\n");
  if (hasFilled(value)) return value;
  return "";
}

function authorLines(value) {
  if (Array.isArray(value)) {
    return value
      .flatMap((item) => authorLines(item))
      .map((item) => String(item || "").trim())
      .filter(Boolean);
  }

  if (!hasFilled(value)) return [];

  return String(value)
    .replace(/\r\n/g, "\n")
    .split(/\n|;|•/g)
    .map((item) => item.replace(/^[-–—•\s]+/, "").trim())
    .filter(Boolean);
}

function parseAuthorProgramDays(value) {
  const text = String(value || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n")
    .trim();

  if (!text) return [];

  const lines = text.split("\n");
  const days = [];
  let current = null;

  const flush = () => {
    if (!current) return;
    const cleanText = current.text.join("\n").trim();
    days.push({
      day: current.day || days.length + 1,
      ...(current.title ? { title: current.title } : {}),
      ...(cleanText ? { text: cleanText } : {}),
    });
    current = null;
  };

  for (const line of lines) {
    const m = line.match(/^(?:день|day)\s*(\d+)?\s*[:.\-–—]?\s*(.*)$/i);
    if (m) {
      flush();
      current = {
        day: m[1] ? Number(m[1]) : days.length + 1,
        title: String(m[2] || "").trim(),
        text: [],
      };
      continue;
    }

    if (!current) current = { day: days.length + 1, title: "", text: [] };
    current.text.push(line);
  }

  flush();

  return days.length ? days : [{ day: 1, text }];
}

function uniqueAuthorLines(value) {
  const seen = new Set();
  return authorLines(value).filter((item) => {
    const key = String(item || "").trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function buildAuthorNotIncludedFromIncluded(includedValue) {
  const included = uniqueAuthorLines(includedValue);
  return AUTHOR_TOUR_INCLUDED_OPTIONS.filter((option) => !included.some((x) => isSameText(x, option)));
}

function getAuthorProgramValidationIssues(details = {}) {
  const included = uniqueAuthorLines(details.included);
  const programText = authorProgramText(details).toLowerCase();
  return AUTHOR_TOUR_PROGRAM_RULES
    .filter((rule) => included.some((x) => isSameText(x, rule.option)))
    .filter((rule) => !rule.keywords.some((keyword) => programText.includes(String(keyword).toLowerCase())))
    .map((rule) => rule.message);
}

function normalizeAuthorTourDetailsForSave(details = {}) {
  const d = { ...details };

  const included = uniqueAuthorLines(d.included || d.includes || d.includedText);

  if (d.guideIncluded && !included.some((x) => isSameText(x, "Услуги гида"))) included.push("Услуги гида");
  if (d.transportIncluded && !included.some((x) => isSameText(x, "Транспорт по маршруту тура"))) included.push("Транспорт по маршруту тура");

  for(const [key,label] of [['visaIncluded','Виза'],['insuranceIncluded','Страховка'],['earlyCheckIn','Раннее заселение'],['arrivalFastTrack','Arrival Fast Track']]) {
    if(d[key]&&!included.some(x=>isSameText(x,label)))included.push(label);
  }
  if(d.transfer && !['none','нет','no'].includes(String(d.transfer).toLowerCase())&&!included.some(x=>/трансфер|transfer/i.test(x)))included.push('Трансфер');
  delete d.guideIncluded;
  delete d.transportIncluded;
  delete d.transport;

  const notIncluded = buildAuthorNotIncludedFromIncluded(included);

  d.included = included;
  d.includedText = included.join("\n");
  d.notIncluded = notIncluded;
  d.notIncludedText = notIncluded.join("\n");

  const programDays = normalizeAuthorProgramDays(d.programDays);
  if (programDays.length) {
    const programText = authorProgramDaysToText(programDays);
    d.programDays = programDays;
    d.programDaysText = programText;
    d.program = programText;
  } else {
    const programText = authorProgramText(d);
    if (programText) {
      const parsedDays = normalizeAuthorProgramDays(parseAuthorProgramDays(programText));
      const normalizedText = authorProgramDaysToText(parsedDays) || programText;
      d.programDays = parsedDays;
      d.programDaysText = normalizedText;
      d.program = normalizedText;
    }
  }

  d.duration=calcAuthorDurationFromDates(d.startDate,d.endDate)||d.duration||(programDays.length?`${programDays.length} ${pluralRu(programDays.length,"день","дня","дней")}`:"");
  return d;
}

function parseYmdDate(value) {
  const m = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d;
}

function pluralRu(n, one, few, many) {
  const abs = Math.abs(Number(n) || 0);
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function calcAuthorDurationFromDates(startDate, endDate) {
  const start = parseYmdDate(startDate);
  const end = parseYmdDate(endDate);
  if (!start || !end) return "";
  const diffDays = Math.round((end.getTime() - start.getTime()) / 86400000);
  if (diffDays < 0) return "";
  const days = diffDays + 1;
  const nights = Math.max(diffDays, 0);
  return `${days} ${pluralRu(days, "день", "дня", "дней")} / ${nights} ${pluralRu(nights, "ночь", "ночи", "ночей")}`;
}

function asAuthorProgramItems(value) {
  if (Array.isArray(value)) return value.flatMap((x) => asAuthorProgramItems(x));
  if (!hasFilled(value)) return [];
  return String(value)
    .replace(/\r\n/g, "\n")
    .split(/\n|;|•/g)
    .map((x) => x.replace(/^[-–—•\s]+/, "").trim())
    .filter(Boolean);
}

function normalizeAuthorProgramDays(value) {
  if (!Array.isArray(value) || !value.length) return [];
  return value
    .map((day, idx) => {
      if (typeof day === "string") {
        return {
          day: idx + 1,
          location: "",
          items: asAuthorProgramItems(day),
        };
      }

      const location = String(day?.location || day?.city || day?.place || day?.title || day?.name || "").trim();
      const items = [
        ...asAuthorProgramItems(day?.items || day?.points || day?.activities),
        ...asAuthorProgramItems(day?.text || day?.description || day?.program),
      ];

      return {
        day: Number(day?.day) || idx + 1,
        location,
        services:Array.isArray(day?.services)?day.services:[],
        items: items.length ? items : [""],
      };
    })
    .filter((day) => hasFilled(day.location) || day.items.some(hasFilled) || day.services?.length)
    .map((day, idx) => ({ ...day, day: idx + 1, items: day.items.filter((item, itemIdx) => hasFilled(item) || itemIdx === 0) }));
}


function normalizeAuthorProgramDaysDraft(value) {
  if (!Array.isArray(value) || !value.length) return [{ day: 1, location: "", items: [""] }];

  return value.map((day, idx) => {
    if (typeof day === "string") {
      return {
        day: idx + 1,
        location: "",
        items: [String(day || "")],
      };
    }

    const rawItems = Array.isArray(day?.items)
      ? day.items
      : Array.isArray(day?.points)
        ? day.points
        : Array.isArray(day?.activities)
          ? day.activities
          : hasFilled(day?.text || day?.description || day?.program)
            ? String(day?.text || day?.description || day?.program).split(/\r?\n|;|•/g)
            : [""];

    const items = rawItems.length ? rawItems.map((item) => String(item ?? "")) : [""];

    return {
      day: idx + 1,
      services:Array.isArray(day?.services)?day.services:[],
      location: String(day?.location || day?.city || day?.place || day?.title || day?.name || ""),
      items: items.length ? items : [""],
    };
  });
}

function authorProgramDaysDraftToText(days = []) {
  return normalizeAuthorProgramDaysDraft(days)
    .map((day, idx) => {
      const head = `День ${idx + 1}${String(day.location || "").trim() ? `: ${String(day.location || "").trim()}` : ""}`;
      const body = (day.items || []).filter(hasFilled).map((item) => `• ${String(item || "").trim()}`).join("\n");
      return [head, body].filter(Boolean).join("\n");
    })
    .join("\n\n")
    .trim();
}

function authorProgramDaysToText(days = []) {
  return normalizeAuthorProgramDays(days)
    .map((day, idx) => {
      const head = `День ${idx + 1}${day.location ? `: ${day.location}` : ""}`;
      const body = day.items.filter(hasFilled).map((item) => `• ${item}`).join("\n");
      return [head, body].filter(Boolean).join("\n");
    })
    .join("\n\n")
    .trim();
}

function isSameText(a, b) {
  return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
}




const AUTHOR_TOUR_INCLUDED_OPTIONS = AUTHOR_TOUR_INCLUDED_GROUPS.flatMap((group) => group.items);
const AUTHOR_INCLUDED_OPTIONS = AUTHOR_TOUR_INCLUDED_OPTIONS;

const AUTHOR_TOUR_TEMPLATES = [
  { title: "Городской тур", items: ["Услуги гида", "Транспорт по городу", "Экскурсии по программе", "Входные билеты", "Музеи"] },
  { title: "Горный тур", items: ["Трансфер аэропорт → отель", "Транспорт по маршруту тура", "Треккинг", "Пикник", "Услуги гида"] },
  { title: "Паломнический", items: ["Отель", "Halal питание", "Услуги гида", "Транспорт по маршруту тура", "Prayer room"] },
  { title: "Luxury", items: ["VIP транспорт", "Welcome dinner", "Фотограф", "Видеограф", "Страховка"] },
  { title: "Семейный", items: ["Отель", "Завтраки (BB)", "Детская программа", "Детское меню", "Транспорт по маршруту тура", "Услуги гида"] },
];

const AUTHOR_TOUR_PROGRAM_RULES = [
  {
    option: "Катер / лодка",
    keywords: ["катер", "лодк", "паром", "море", "озер", "река", "вод"],
    message: "Вы выбрали «Катер / лодка» — добавьте в программу день или пункт с водной активностью.",
  },
  {
    option: "Лошадь",
    keywords: ["лошад", "конн", "конный", "верхов"],
    message: "Вы выбрали «Лошадь» — добавьте в программу конную активность.",
  },
  {
    option: "Квадроцикл",
    keywords: ["квадро", "atv"],
    message: "Вы выбрали «Квадроцикл» — добавьте этот пункт в программу тура.",
  },
  {
    option: "Мастер-классы",
    keywords: ["мастер", "класс", "workshop"],
    message: "Вы выбрали «Мастер-классы» — укажите мастер-класс в программе дня.",
  },
  {
    option: "Дегустация",
    keywords: ["дегустац", "tasting"],
    message: "Вы выбрали «Дегустация» — добавьте дегустацию в программу.",
  },
];


function buildReadinessItems({ category, title, images, details, isExtended, t }) {
  if (!isExtended) {
    return [
      { ok: hasFilled(title), label: t("service_form.ready_title", { defaultValue: "Название заполнено" }) },
      { ok: Array.isArray(images) && images.length > 0, label: t("service_form.ready_photo", { defaultValue: "Добавлено фото услуги" }) },
    ];
  }

  const proof = Array.isArray(details.proofImages) ? details.proofImages.filter(Boolean).length : 0;
  const gross = parseMoney(details.grossPrice);
  const net = parseMoney(details.netPrice);

  const dateOk = (() => {
    if(category === "author_tour" && details.flexibleDates)return true;
    if (isEventTicketCategory(category)) return hasFilled(details.startDate);
    if (category === "refused_flight") return hasFilled(details.startDate) || hasFilled(details.startFlightDate);
    return hasFilled(details.startDate) && hasFilled(details.endDate);
  })();

  const routeOk = (() => {
    if (category === "refused_hotel") return hasFilled(details.directionCountry) && hasFilled(details.directionTo) && hasFilled(details.hotel);
    if (isEventTicketCategory(category)) return hasFilled(details.eventName || title) && hasFilled(details.location);
    if (category === "visa_support") return hasFilled(details.visaCountry || details.description);
    return hasFilled(details.directionFrom) && hasFilled(details.directionTo);
  })();

  const specificOk = (() => {
    if (category === "author_tour") return hasFilled(authorProgramText(details)) && normalizeAuthorTourDetailsForSave(details).included.length > 0 && hasFilled(normalizeAuthorTourDetailsForSave(details).duration) && getAuthorProgramValidationIssues(details).length === 0;
    if (category === "refused_tour") return hasFilled(details.hotel);
    if (category === "refused_flight") return hasFilled(details.flightDetails);
    if (category === "refused_hotel") return hasFilled(details.accommodationCategory) || hasFilled(details.accommodation);
    if (isEventTicketCategory(category)) return true;
    return true;
  })();

  return [
    { ok: hasFilled(title), label: t("service_form.ready_title", { defaultValue: "Название заполнено" }) },
    { ok: routeOk, label: t("service_form.ready_route", { defaultValue: "Ключевое направление/локация заполнены" }) },
    { ok: dateOk, label: t("service_form.ready_dates", { defaultValue: "Даты заполнены" }) },
    { ok: specificOk, label: t("service_form.ready_category_details", { defaultValue: "Детали категории заполнены" }) },
    { ok: Number.isFinite(net) && net > 0 && Number.isFinite(gross) && gross >= net, label: t("service_form.ready_price", { defaultValue: "Цена нетто и цена для клиента корректны" }) },
    { ok: Array.isArray(images) && images.length > 0, label: t("service_form.ready_photo", { defaultValue: "Добавлено фото услуги" }) },
    { ok: proof > 0, label: t("service_form.ready_proof", { defaultValue: "Добавлен proof для модерации" }) },
  ];
}


function buildValidationIssues({ category, title, description, price, images, details, isExtended, t, requireProof = false }) {
  if(category === "author_tour") details=normalizeAuthorTourDetailsForSave(details);
  const issues = [];
  const add = (ok, label) => {
    if (!ok) issues.push(label);
  };

  add(hasFilled(category), t("validation.category_required", { defaultValue: "Выберите категорию" }));
  add(hasFilled(title), t("validation.title_required", { defaultValue: "Укажите название услуги" }));

  if (!isExtended) {
    const simplePrice = parseMoney(price);
    add(hasFilled(description), t("validation.description_required", { defaultValue: "Добавьте описание" }));
    add(Number.isFinite(simplePrice) && simplePrice > 0, t("validation.price_positive", { defaultValue: "Укажите корректную цену" }));
    add(Array.isArray(images) && images.length > 0, t("validation.photo_required", { defaultValue: "Добавьте хотя бы одно фото" }));
    return issues;
  }

  const net = parseMoney(details.netPrice);
  const gross = parseMoney(details.grossPrice);
  const proofCount = Array.isArray(details.proofImages) ? details.proofImages.filter(Boolean).length : 0;

  if (category === "author_tour") {
    add(hasFilled(details.directionCountry), t("validation.country_required", { defaultValue: "Укажите страну / направление" }));
    add(hasFilled(details.directionFrom), t("validation.from_required", { defaultValue: "Укажите город старта" }));
    add(hasFilled(details.directionTo), t("validation.to_required", { defaultValue: "Укажите город финиша" }));
    add(details.flexibleDates || hasFilled(details.startDate), t("validation.start_date_required", { defaultValue: "Укажите дату начала или включите даты по запросу" }));
    add(details.flexibleDates || hasFilled(details.endDate), t("validation.end_date_required", { defaultValue: "Укажите дату окончания или включите даты по запросу" }));
    add(hasFilled(details.duration), t("validation.duration_required", { defaultValue: "Укажите длительность тура" }));
    add(hasFilled(authorProgramText(details)), t("validation.program_required", { defaultValue: "Добавьте программу авторского тура" }));
    add(authorLines(details.included).length > 0, t("validation.included_required", { defaultValue: "Укажите, что включено в стоимость" }));
    getAuthorProgramValidationIssues(details).forEach((issue) => issues.push(issue));
  }

  if (category === "refused_tour") {
    add(hasFilled(details.directionCountry), t("validation.country_required", { defaultValue: "Укажите страну направления" }));
    add(hasFilled(details.directionFrom), t("validation.from_required", { defaultValue: "Укажите город вылета" }));
    add(hasFilled(details.directionTo), t("validation.to_required", { defaultValue: "Укажите город прибытия" }));
    add(hasFilled(details.startDate), t("validation.start_date_required", { defaultValue: "Укажите дату начала" }));
    add(hasFilled(details.endDate), t("validation.end_date_required", { defaultValue: "Укажите дату окончания" }));
    add(hasFilled(details.hotel), t("validation.hotel_required", { defaultValue: "Укажите отель" }));
  }

  if (category === "refused_hotel") {
    add(hasFilled(details.directionCountry), t("validation.country_required", { defaultValue: "Укажите страну" }));
    add(hasFilled(details.directionTo), t("validation.city_required", { defaultValue: "Укажите город/курорт" }));
    add(hasFilled(details.hotel), t("validation.hotel_required", { defaultValue: "Укажите отель" }));
    add(hasFilled(details.startDate), t("validation.checkin_required", { defaultValue: "Укажите дату заезда" }));
    add(hasFilled(details.endDate), t("validation.checkout_required", { defaultValue: "Укажите дату выезда" }));
    add(hasFilled(details.accommodationCategory) || hasFilled(details.accommodation), t("validation.room_required", { defaultValue: "Укажите номер или размещение" }));
  }

  if (category === "refused_flight") {
    add(hasFilled(details.directionFrom), t("validation.from_required", { defaultValue: "Укажите город вылета" }));
    add(hasFilled(details.directionTo), t("validation.to_required", { defaultValue: "Укажите город прибытия" }));
    add(hasFilled(details.startDate) || hasFilled(details.startFlightDate), t("validation.departure_date_required", { defaultValue: "Укажите дату вылета" }));
    add(hasFilled(details.flightDetails), t("validation.flight_details_required", { defaultValue: "Укажите номер/время рейса" }));
  }

  if (isEventTicketCategory(category)) {
    add(hasFilled(details.eventName || title), category === "refused_ticket" ? t("ground_ticket.event_name_required") : t("validation.event_name_required", { defaultValue: "Укажите название мероприятия" }));
    add(hasFilled(details.location), category === "refused_ticket" ? t("ground_ticket.location_required") : t("validation.location_required", { defaultValue: "Укажите локацию мероприятия" }));
    add(hasFilled(details.startDate), category === "refused_ticket" ? t("ground_ticket.event_date_required") : t("validation.event_date_required", { defaultValue: "Укажите дату мероприятия" }));
  }

  if (category === "visa_support") {
    add(hasFilled(details.visaCountry) || hasFilled(details.description), t("validation.visa_country_required", { defaultValue: "Укажите страну визы или описание" }));
  }

  add(Number.isFinite(net) && net > 0, t("validation.net_positive", { defaultValue: "Укажите корректную цену нетто" }));
  add(Number.isFinite(gross) && gross > 0, t("validation.gross_positive", { defaultValue: "Укажите корректную цену для клиента" }));
  add(!Number.isFinite(net) || !Number.isFinite(gross) || gross >= net, t("validation.gross_ge_net", { defaultValue: "Цена для клиента не может быть меньше нетто" }));
  if (requireProof) add(proofCount > 0, t("validation.proof_required", { defaultValue: "Добавьте proof перед отправкой на модерацию" }));

  return issues;
}

function formatDateShort(value) {
  if (!value) return "";
  const parts = String(value).slice(0, 10).split("-");
  if (parts.length === 3) return `${parts[2]}.${parts[1]}`;
  return String(value);
}

function categoryStickerText(category, t) {
  const map = {
    refused_tour: t("category.refused_tour", { defaultValue: "ОТКАЗНОЙ ТУР" }),
    author_tour: t("category.author_tour", { defaultValue: "АВТОРСКИЙ ТУР" }),
    refused_hotel: t("category.refused_hotel", { defaultValue: "ОТКАЗНОЙ ОТЕЛЬ" }),
    refused_flight: t("category.refused_flight", { defaultValue: "ОТКАЗНОЙ АВИАБИЛЕТ" }),
    refused_ticket: t("category.refused_ticket", { defaultValue: "ОТКАЗНОЙ БИЛЕТ" }),
    refused_event_ticket: t("category.refused_event_ticket", { defaultValue: "ОТКАЗНОЙ БИЛЕТ НА МЕРОПРИЯТИЕ" }),
    visa_support: t("category.visa_support", { defaultValue: "ВИЗОВАЯ ПОДДЕРЖКА" }),
  };
  return map[category] || t(`category.${category}`, { defaultValue: category || "Категория" });
}

function buildAutoTitle({ category, details, t }) {
  const from = firstText(details.directionFrom);
  const to = firstText(details.directionTo, details.location);
  const country = firstText(details.directionCountry, details.visaCountry);
  const hotel = firstText(details.hotel);
  const eventName = firstText(details.eventName);
  const dates = [formatDateShort(details.startDate || details.startFlightDate), formatDateShort(details.endDate || details.returnDate || details.endFlightDate)].filter(Boolean).join("–");

  if (category === "refused_tour") return ["Отказной тур", from && to ? `${from} → ${to}` : country, hotel, dates].filter(Boolean).join(" · ");
  if (category === "author_tour") return ["Авторский тур", from && to ? `${from} → ${to}` : country, hotel, dates].filter(Boolean).join(" · ");
  if (category === "refused_hotel") return ["Отказной отель", hotel, to || country, dates].filter(Boolean).join(" · ");
  if (category === "refused_flight") return ["Отказной авиабилет", from && to ? `${from} → ${to}` : "", dates].filter(Boolean).join(" · ");
  if (isEventTicketCategory(category)) return ["Отказной билет", eventName, to, dates].filter(Boolean).join(" · ");
  if (category === "visa_support") return ["Визовая поддержка", country].filter(Boolean).join(" · ");
  return t("service_form.auto_title_fallback", { defaultValue: "Новая услуга" });
}

function buildAutoDescription({ category, details, t }) {
  const lines = [];
  const push = (label, value) => {
    if (hasFilled(value)) lines.push(`${label}: ${value}`);
  };

  if (category === "refused_tour" || category === "author_tour") {
    lines.push(category === "author_tour" ? "Авторский тур" : "Отказной тур");
    push("Маршрут", [details.directionFrom, details.directionTo].filter(Boolean).join(" → "));
    push("Страна", details.directionCountry);
    push("Даты", [details.startDate, details.endDate].filter(Boolean).join(" → "));
    push("Отель", details.hotel);
    push("Размещение", details.accommodation || details.accommodationCategory);
    push("Питание", details.food);
    push("Детали рейса", normalizeFlightDetails(details.flightDetails));
  } else if (category === "refused_hotel") {
    lines.push("Отказной отель");
    push("Направление", [details.directionCountry, details.directionTo].filter(Boolean).join(" / "));
    push("Отель", details.hotel);
    push("Даты", [details.startDate, details.endDate].filter(Boolean).join(" → "));
    push("Номер/размещение", details.accommodationCategory || details.accommodation);
    push("Питание", details.food);
  } else if (category === "refused_flight") {
    lines.push("Отказной авиабилет");
    push("Маршрут", [details.directionFrom, details.directionTo].filter(Boolean).join(" → "));
    push("Дата вылета", details.startDate || details.startFlightDate);
    push("Дата обратно", details.returnDate || details.endDate);
    push("Детали рейса", normalizeFlightDetails(details.flightDetails));
  } else if (isEventTicketCategory(category)) {
    lines.push(category==="refused_ticket"?"Отказной билет на поезд или автобус":"Отказной билет на мероприятие");
    push(category==="refused_ticket"?"Маршрут":"Событие", details.eventName);
    push("Локация", details.location);
    push("Дата", details.startDate);
    push("Детали билета", details.ticketDetails || details.eventCategory);
  } else if (category === "visa_support") {
    lines.push("Визовая поддержка");
    push("Страна", details.visaCountry);
    push("Описание", details.description);
  }

  const included = [
    details.transfer ? "трансфер" : null,
    details.visaIncluded ? "виза включена" : null,
    details.insuranceIncluded ? "страховка включена" : null,
    details.earlyCheckIn ? "раннее заселение" : null,
    details.arrivalFastTrack ? "Fast Track" : null,
  ].filter(Boolean);
  if (included.length) push("Дополнительно", included.join(", "));
  return lines.filter(Boolean).join("\n").trim() || t("service_form.auto_description_fallback", { defaultValue: "Описание будет сформировано после заполнения полей." });
}

function MarketplacePreviewCard({ category, title, routeText, dateRangeText, priceText, images, details, includedPreview, t }) {
  const {i18n}=useTranslation();
  const [audience,setAudience]=useState("tourist");
  if(category.startsWith("refused_")&&audience==="colleague")priceText=details.netPrice?details.netPrice+" "+(details.currency||"USD"):"Цена для коллег не указана";
  title=category==="author_tour"?translatedTourText(details.authorTranslations,"title",title,i18n.language):title;
  if(category==="author_tour"){details=localizedTourDetails(details,i18n.language);includedPreview=details.included||includedPreview;}
  const proofCount = Array.isArray(details.proofImages) ? details.proofImages.filter(Boolean).length : 0;
  const urgency = getServiceUrgency(details?.expiration || details?.expiration_at || details?.expires_at);
  return (
    <div className="overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-[0_20px_55px_rgba(15,23,42,0.10)]">
      <div className="relative h-48 bg-gradient-to-br from-orange-100 via-amber-50 to-sky-50">
        {images?.[0] ? <img src={images[0]} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-400"><div className="text-4xl">🏝️</div><div className="text-xs font-black">{t("service_form.preview_photo_hint", { defaultValue: "Фото появится здесь" })}</div></div>}
        <div className="absolute left-3 top-3 rounded-full bg-white/95 px-3 py-1 text-[10px] font-black uppercase tracking-wide text-orange-700 shadow ring-1 ring-orange-100">{categoryStickerText(category, t)}</div>
        <div className="absolute right-3 top-3 rounded-full bg-slate-950/85 px-3 py-1 text-[10px] font-black text-white shadow">{proofCount ? fillEditorText(editorText(i18n.language).confirmationCount,{count:proofCount}) : t("service_form.no_proof", { defaultValue: "No proof" })}</div>
        <div className="absolute bottom-3 left-3 rounded-full bg-white/95 px-3 py-1 text-[10px] font-black text-slate-800 shadow ring-1 ring-slate-100">{urgency.badge}</div>
      </div>
      <div className="space-y-3 p-4">
        {category.startsWith("refused_")&&<div role="group" aria-label="Просмотр по роли" className="flex gap-2">{[["tourist",editorText(i18n.language).tourist],["colleague",editorText(i18n.language).colleague]].map(([key,label])=><button type="button" key={key} aria-pressed={audience===key} onClick={()=>setAudience(key)} className={`rounded-lg border px-3 py-2 text-sm ${audience===key?"bg-slate-900 text-white":"bg-white"}`}>{label}</button>)}</div>}
        <h3 className="line-clamp-2 text-lg font-black leading-snug text-slate-950">{title || t("service_form.preview_title_empty", { defaultValue: "Название услуги" })}</h3>
        <div className="rounded-2xl bg-slate-50 p-3 text-sm font-bold leading-6 text-slate-700 ring-1 ring-slate-100">
          <div>📍 {routeText || t("service_form.preview_route_empty", { defaultValue: "Маршрут будет показан здесь" })}</div>
          <div>🗓 {dateRangeText || t("not_specified", { defaultValue: "Не указано" })}</div>
        </div>
        <div className="rounded-2xl bg-slate-950 p-4 text-white">
          <div className="text-[10px] font-black uppercase tracking-[0.16em] text-white/45">{t("price", { defaultValue: "Цена" })}</div>
          <div className="mt-1 text-3xl font-black tracking-[-0.04em]">{priceText || t("service_form.preview_price_empty", { defaultValue: "Цена появится здесь" })}</div><PreliminaryTourPrice details={details} category={category}/>
        </div>
        {includedPreview.length > 0 && <div className="flex flex-wrap gap-1.5">{includedPreview.map((x) => <span key={x} className="rounded-full bg-emerald-50 px-2 py-1 text-xs font-black text-emerald-700 ring-1 ring-emerald-100">{x}</span>)}</div>}
        <div className="rounded-2xl bg-orange-50 p-3 text-xs font-semibold leading-5 text-orange-800 ring-1 ring-orange-100">
          {proofCount ? t("service_form.preview_trust_with_proof", { defaultValue: "Proof добавлен: карточка выглядит надежнее для клиента и модерации." }) : t("service_form.preview_trust_without_proof", { defaultValue: "Добавьте proof: клиенту и админу будет проще понять подлинность предложения." })}
        </div>
      </div>

    </div>
  );
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function Field({ label, children, hint, correctionGroup }) {
  return (
    <div className="min-w-0"><label className="block">
      <span className="mb-1.5 block text-sm font-bold text-slate-700">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs font-semibold text-slate-400">{hint}</span> : null}
    </label>{correctionGroup && <ProviderCorrectionNote group={correctionGroup}/>}</div>
  );
}

function TextInput(props) {
  return (
    <input
      {...props}
      className={cx(
        "h-11 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-orange-400 focus:ring-4 focus:ring-orange-100",
        props.className
      )}
    />
  );
}

function SelectInput(props) {
  return (
    <select
      {...props}
      className={cx(
        "h-11 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-800 outline-none transition focus:border-orange-400 focus:ring-4 focus:ring-orange-100",
        props.className
      )}
    />
  );
}

function OptionTextInput({ value, onChange, options = [], placeholder, listId, className }) {
  const normalizedOptions = (options || []).map((x) => ({ value: optionValue(x), label: optionText(x) })).filter((x) => x.value);
  return (
    <>
      <TextInput
        value={value || ""}
        onChange={onChange}
        placeholder={placeholder}
        list={listId}
        className={className}
      />
      <datalist id={listId}>
        {normalizedOptions.map((x) => (
          <option key={x.value} value={x.value}>{x.label}</option>
        ))}
      </datalist>
    </>
  );
}

function useDebouncedLoader(asyncFn, delay = 350) {
  const timerRef = useRef(null);
  const controllerRef = useRef(null);
  const resolveRef = useRef(null);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    controllerRef.current?.abort?.();
    resolveRef.current?.([]);
  }, []);

  return useCallback((inputValue) => new Promise((resolve) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    controllerRef.current?.abort?.();
    resolveRef.current?.([]);
    resolveRef.current = resolve;
    const query = String(inputValue || "").trim();
    if (query.length < 2) {
      resolveRef.current = null;
      resolve([]);
      return;
    }
    const controller = new AbortController();
    controllerRef.current = controller;
    timerRef.current = setTimeout(async () => {
      try {
        resolve(await asyncFn(query, controller.signal));
      } catch (error) {
        if (error?.code !== "ERR_CANCELED") console.warn("City autocomplete failed", error);
        resolve([]);
      } finally {
        if (resolveRef.current === resolve) resolveRef.current = null;
      }
    }, delay);
  }), [asyncFn, delay]);
}

const POPULAR_CITY_OPTIONS = [
  "Tashkent", "Samarkand", "Bukhara", "Khiva", "Shahrisabz", "Nukus",
  "Fergana", "Andijan", "Namangan", "Termez",
].map((name) => ({ value: name, label: name }));

const selectStyles = {
  control: (base, state) => ({
    ...base,
    minHeight: 44,
    borderRadius: 8,
    borderColor: state.isFocused ? "#fb923c" : "#e2e8f0",
    boxShadow: state.isFocused ? "0 0 0 4px #ffedd5" : "none",
    fontSize: 14,
    fontWeight: 600,
    ":hover": { borderColor: state.isFocused ? "#fb923c" : "#cbd5e1" },
  }),
  valueContainer: (base) => ({ ...base, padding: "5px 12px" }),
  menu: (base) => ({ ...base, zIndex: 30, borderRadius: 8, overflow: "hidden" }),
  option: (base, state) => ({
    ...base,
    fontSize: 14,
    fontWeight: 600,
    backgroundColor: state.isSelected ? "#0f172a" : state.isFocused ? "#fff7ed" : "#fff",
    color: state.isSelected ? "#fff" : "#334155",
  }),
  multiValue: (base) => ({ ...base, borderRadius: 999, backgroundColor: "#0f172a" }),
  multiValueLabel: (base) => ({ ...base, color: "#fff", fontWeight: 700, paddingLeft: 9 }),
  multiValueRemove: (base) => ({ ...base, color: "#fff", borderRadius: 999, ":hover": { backgroundColor: "#334155", color: "#fff" } }),
};

const LANGUAGE_ALIASES = {
  russian: "ru", "русский": "ru", ru: "ru",
  english: "en", "английский": "en", en: "en",
  uzbek: "uz", "узбекский": "uz", "o‘zbek": "uz", "o'zbek": "uz", uz: "uz",
  german: "de", "немецкий": "de", de: "de",
  french: "fr", "французский": "fr", fr: "fr",
  spanish: "es", "испанский": "es", es: "es",
  turkish: "tr", "турецкий": "tr", tr: "tr",
  arabic: "ar", "арабский": "ar", ar: "ar",
  chinese: "zh", "китайский": "zh", zh: "zh",
};

function normalizeLanguageCodes(details) {
  if (Array.isArray(details?.guideLanguages) && details.guideLanguages.length) {
    return [...new Set(details.guideLanguages.map((code) => String(code || "").trim().toLowerCase()).filter(Boolean))];
  }
  return [...new Set(
    String(details?.guideLanguage || "")
      .split(/[,;/]+/)
      .map((value) => LANGUAGE_ALIASES[value.trim().toLowerCase()] || "")
      .filter(Boolean)
  )];
}

function languageLabel(code, uiLanguage) {
  const normalized = String(code || "").toLowerCase();
  try {
    const locale = String(uiLanguage || "en").slice(0, 2);
    const localized = new Intl.DisplayNames([locale], { type: "language" }).of(normalized);
    if (localized && localized.toLowerCase() !== normalized) {
      return localized.charAt(0).toUpperCase() + localized.slice(1);
    }
  } catch {
    // Older browsers fall back to the ISO catalog below.
  }
  return ISO6391.getName(normalized) || ISO6391.getNativeName(normalized) || normalized.toUpperCase();
}

function TextArea(props) {
  return (
    <textarea
      {...props}
      className={cx(
        "min-h-[108px] w-full rounded-lg border border-slate-200 bg-white px-3.5 py-3 text-sm font-semibold leading-6 text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-orange-400 focus:ring-4 focus:ring-orange-100",
        props.className
      )}
    />
  );
}

function Toggle({ checked, onChange, label, hint }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={cx(
        "flex items-start gap-3 rounded-2xl border p-3 text-left transition",
        checked
          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
          : "border-slate-200 bg-white text-slate-700 hover:border-orange-200 hover:bg-orange-50/50"
      )}
    >
      <span className={cx("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-black", checked ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-400")}>
        {checked ? "✓" : ""}
      </span>
      <span>
        <span className="block text-sm font-black">{label}</span>
        {hint ? <span className="mt-0.5 block text-xs font-medium text-current/70">{hint}</span> : null}
      </span>
    </button>
  );
}

function ImageUploader({ title, hint, images, onChange, max = 10 }) {
  const { t } = useTranslation();
  const handleFiles = async (event) => {
    const files = Array.from(event.target.files || []).slice(0, Math.max(0, max - images.length));
    if (!files.length) return;
    const next = [];
    for (const file of files) {
      if (!String(file.type || "").startsWith("image/")) continue;
      next.push(await fileToDataUrl(file));
    }
    onChange([...images, ...next].slice(0, max));
    event.target.value = "";
  };

  return (
    <section aria-label={title} className="rounded-[1.5rem] border border-slate-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-black text-slate-900">{title}</div>
          {hint ? <div className="mt-1 text-xs font-medium leading-5 text-slate-500">{hint}</div> : null}
        </div>
        {!!images.length && (
          <button type="button" onClick={() => onChange([])} className="text-xs font-black text-rose-600 hover:underline">
            {t("marketplace_form.photos_clear", { defaultValue: "Очистить" })}
          </button>
        )}
      </div>

      {images.length > 0 ? (
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
          {images.map((src, idx) => (
            <div key={`${src}-${idx}`} className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-50">
              <img src={src} alt="" className="h-20 w-full object-cover" />
              <button
                type="button"
                onClick={() => onChange(images.filter((_, i) => i !== idx))}
                aria-label={t("provider_corrections.remove_image",{number:idx+1})} className="absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-full bg-white/90 text-xs font-black text-rose-600 shadow sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-3 rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm font-semibold text-slate-400">
          {t("marketplace_form.photos_empty", { defaultValue: "Изображений пока нет" })}
        </div>
      )}

      <label className="mt-3 inline-flex cursor-pointer rounded-2xl bg-orange-500 px-4 py-2.5 text-sm font-black text-white shadow-sm transition hover:bg-orange-600">
        <input type="file" accept="image/*" multiple className="hidden" onChange={handleFiles} />
        {t("marketplace_form.photos_choose", { defaultValue: "Выбрать файлы" })}
      </label>
    </section>
  );
}


function formatSupportAmount(value) {
  const n = Number(value || 0);
  return new Intl.NumberFormat("ru-RU").format(Number.isFinite(n) ? n : 0);
}

function SupportAfterCreateModal({ open, service, onClose, onPay, busy, error }) {
  const [amount, setAmount] = useState(50000);
  const [customAmount, setCustomAmount] = useState("");

  if (!open || !service?.id) return null;

  const presets = [20000, 50000, 100000, 200000];
  const cleanCustom = Number(String(customAmount || "").replace(/\D/g, ""));
  const finalAmount = cleanCustom > 0 ? cleanCustom : amount;

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/55 px-3 py-6 backdrop-blur-sm">
      <div className="w-full max-w-xl overflow-hidden rounded-[2rem] bg-white shadow-2xl ring-1 ring-black/10">
        <div className="bg-gradient-to-br from-slate-950 via-slate-900 to-orange-500 px-6 py-6 text-white">
          <div className="inline-flex rounded-full bg-white/15 px-3 py-1 text-[11px] font-black uppercase tracking-[0.18em] ring-1 ring-white/20">
            Поддержка проекта
          </div>
          <h3 className="mt-4 text-2xl font-black tracking-[-0.04em]">
            Услуга создана. Хотите поддержать проект?
          </h3>
          <p className="mt-2 text-sm font-semibold leading-6 text-white/85">
            Добровольная поддержка помогает развивать Bot Otkaznyx Turov и Travella. Для объявления #R{service.id} донат сохранится в админке как поддержка, связанная с этой услугой.
          </p>
        </div>

        <div className="space-y-4 p-6">
          <div className="rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800 ring-1 ring-emerald-100">
            ✅ {service.title || "Новая услуга"} сохранена. Оплата поддержки необязательная.
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {presets.map((x) => (
              <button
                key={x}
                type="button"
                onClick={() => {
                  setAmount(x);
                  setCustomAmount("");
                }}
                className={cx(
                  "rounded-2xl px-3 py-3 text-sm font-black ring-1 transition",
                  finalAmount === x && !customAmount
                    ? "bg-orange-500 text-white ring-orange-500"
                    : "bg-slate-50 text-slate-800 ring-slate-200 hover:bg-slate-100"
                )}
              >
                {formatSupportAmount(x)} сум
              </button>
            ))}
          </div>

          <label className="block">
            <span className="text-sm font-black text-slate-700">Своя сумма, сум</span>
            <input
              value={customAmount}
              onChange={(e) => setCustomAmount(e.target.value)}
              inputMode="numeric"
              placeholder="Например: 75000"
              className="mt-2 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-base font-bold text-slate-900 outline-none transition focus:border-orange-400 focus:ring-4 focus:ring-orange-100"
            />
          </label>

          {error ? (
            <div className="rounded-2xl bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700 ring-1 ring-rose-100">
              {error}
            </div>
          ) : null}

          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={busy || finalAmount <= 0}
              onClick={() => onPay(finalAmount)}
              className="rounded-2xl bg-orange-500 px-5 py-3 text-sm font-black text-white shadow-lg shadow-orange-100 transition hover:bg-orange-600 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
            >
              {busy ? "Создаём Payme ссылку…" : `Поддержать на ${formatSupportAmount(finalAmount)} сум`}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="rounded-2xl border border-slate-200 bg-white px-5 py-3 text-sm font-black text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
            >
              Не сейчас
            </button>
          </div>

          <p className="text-center text-xs font-semibold leading-5 text-slate-500">
            После Payme вы вернётесь на страницу подтверждения. Созданная услуга останется сохранённой независимо от доната.
          </p>
        </div>
      </div>
    </div>
  );
}


function AuthorTourIncludedBuilder({ values, otherValue, searchValue, onSearchChange, onToggle, onApplyTemplate, onOtherChange, t }) {
  const {i18n}=useTranslation();
  const label=text=>authorTourLabel(text,i18n.language);
  const selected = uniqueAuthorLines(values);
  const query = String(searchValue || "").trim().toLowerCase();
  const notIncluded = buildAuthorNotIncludedFromIncluded(selected);

  const groupHasVisibleItems = (group) => {
    if (!query) return true;
    return group.items.some((item) => `${label(group.title)} ${label(item)} ${item}`.toLowerCase().includes(query));
  };

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:col-span-2">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="text-sm font-black text-slate-950">
            {t("service_form.author_included_builder", { defaultValue: "Что входит в тур" })}
          </div>
          <p className="mt-1 text-xs font-semibold leading-5 text-slate-500">
            {t("service_form.author_included_builder_hint", { defaultValue: "Отметьте только то, что входит. Всё невыбранное автоматически попадёт в «не включено»." })}
          </p>
        </div>
        <div className="rounded-2xl bg-slate-50 px-3 py-2 text-xs font-black text-slate-600 ring-1 ring-slate-100">
          {t("service_form.author_selected_count", { defaultValue: "Выбрано" })}: {selected.length}
        </div>
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-[1fr_280px]">
        <div className="space-y-4">
          <TextInput
            value={searchValue || ""}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t("service_form.author_search_inclusions", { defaultValue: "Поиск: трансфер, гид, страховка..." })}
            className="bg-slate-50"
          />

          <div className="flex flex-wrap gap-2">
            {AUTHOR_TOUR_TEMPLATES.map((tpl) => (
              <button
                key={tpl.title}
                type="button"
                onClick={() => onApplyTemplate(tpl.items)}
                className="rounded-full border border-orange-100 bg-orange-50 px-3 py-2 text-xs font-black text-orange-700 transition hover:bg-orange-100"
              >
                + {label(tpl.title)}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {AUTHOR_TOUR_INCLUDED_GROUPS.filter(groupHasVisibleItems).map((group) => {
              const visibleItems = query
                ? group.items.filter((item) => `${label(group.title)} ${label(item)} ${item}`.toLowerCase().includes(query))
                : group.items;

              if (!visibleItems.length) return null;

              return (
                <div key={label(group.title)} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                  <div className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs font-black uppercase tracking-wide text-slate-600">
                    {group.title}
                  </div>
                  <div className="grid gap-px bg-slate-100 sm:grid-cols-2 lg:grid-cols-3">
                    {visibleItems.map((option) => {
                      const checked = selected.some((x) => isSameText(x, option));
                      return (
                        <label key={option} className="flex min-h-[42px] cursor-pointer items-center gap-2 bg-white px-3 py-2 text-sm font-bold text-slate-700 transition hover:bg-orange-50/50">
                          <input type="checkbox" checked={checked} onChange={(e) => onToggle(option, e.target.checked)} />
                          <span>{label(option)}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          <div>
            <div className="mb-1.5 block text-xs font-black uppercase tracking-wide text-slate-500">
              {t("service_form.author_other_included", { defaultValue: "Другое включено" })}
            </div>
            <TextArea
              value={otherValue || ""}
              onChange={(e) => onOtherChange(e.target.value)}
              placeholder={t("service_form.author_other_included_ph", { defaultValue: "Каждый пункт с новой строки: например, сопровождение врача, оборудование..." })}
              rows={3}
            />
          </div>
        </div>

        <div className="space-y-3">
          <div className="rounded-2xl border border-emerald-100 bg-emerald-50 p-3">
            <div className="text-xs font-black uppercase tracking-wide text-emerald-700">
              {t("service_form.included", { defaultValue: "Включено" })}
            </div>
            <div className="mt-2 max-h-56 space-y-1 overflow-auto pr-1 text-sm font-bold text-emerald-900">
              {selected.length ? selected.map((item) => <div key={item}>✅ {label(item)}</div>) : <div className="text-emerald-700/70">{t("service_form.author_empty_selected", { defaultValue: "Пока ничего не выбрано" })}</div>}
            </div>
          </div>

          <div className="rounded-2xl border border-rose-100 bg-rose-50 p-3">
            <div className="text-xs font-black uppercase tracking-wide text-rose-700">
              {t("service_form.not_included", { defaultValue: "Не включено автоматически" })}
            </div>
            <div className="mt-2 max-h-56 space-y-1 overflow-auto pr-1 text-sm font-bold text-rose-900">
              {notIncluded.length ? notIncluded.slice(0, 24).map((item) => <div key={item}>— {label(item)}</div>) : <div className="text-rose-700/70">{t("service_form.author_all_selected", { defaultValue: "Все стандартные пункты выбраны" })}</div>}
              {notIncluded.length > 24 ? <div className="pt-1 text-xs font-black text-rose-700/70">+{notIncluded.length - 24}</div> : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}


function AuthorProgramDaysEditor({ serviceContext, value, activeIndex, setActiveIndex, onChange, t, textFor=(_key,value)=>value, onTextEdit=()=>{} }) {
  const days = normalizeAuthorProgramDaysDraft(value);
  const safeIndex = Math.min(Math.max(activeIndex || 0, 0), days.length - 1);
  const activeDay = days[safeIndex] || days[0];

  const emit = (nextDays, nextIndex = safeIndex) => {
    const normalized = normalizeAuthorProgramDaysDraft(nextDays);
    onChange(normalized);
    setActiveIndex(Math.min(Math.max(nextIndex, 0), normalized.length - 1));
  };

  const patchDay = (patch) => {
    emit(days.map((day, idx) => (idx === safeIndex ? { ...day, ...patch } : day)));
  };

  const updateItem = (itemIndex, text) => {
    const items = [...(activeDay.items || [""])];
    onTextEdit(`program.${safeIndex}.item.${itemIndex}`,text);
    items[itemIndex] = text;
    patchDay({ items });
  };

  const addDay = () => {
    emit([...days, { day: days.length + 1, location: "", items: [""] }], days.length);
  };

  const removeDay = () => {
    if (days.length <= 1) return;
    emit(days.filter((_, idx) => idx !== safeIndex), Math.max(0, safeIndex - 1));
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {days.map((day, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => setActiveIndex(idx)}
            className={cx(
              "rounded-xl px-3 py-2 text-xs font-black transition",
              idx === safeIndex ? "bg-blue-50 text-blue-700 ring-1 ring-blue-200" : "bg-slate-50 text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
            )}
          >
            {t("service_form.author_day", { defaultValue: "День" })} {idx + 1}
          </button>
        ))}
        <button type="button" onClick={addDay} className="rounded-xl bg-white px-3 py-2 text-xs font-black text-blue-700 ring-1 ring-blue-200 transition hover:bg-blue-50">
          + {t("service_form.add_day", { defaultValue: "Добавить день" })}
        </button>
        {days.length > 1 && (
          <button type="button" onClick={removeDay} className="ml-auto rounded-xl bg-red-50 px-3 py-2 text-xs font-black text-red-600 ring-1 ring-red-100 transition hover:bg-red-100">
            {t("service_form.delete_day", { defaultValue: "Удалить день" })}
          </button>
        )}
      </div>

      <div className="grid gap-3">
        <Field label={t("service_form.day_location", { defaultValue: "Локация дня" })}>
          <TextInput
            value={textFor(`program.${safeIndex}.location`,activeDay.location || "")}
            onChange={(e) => {onTextEdit(`program.${safeIndex}.location`,e.target.value);patchDay({ location: e.target.value });}}
            placeholder={t("service_form.ph_day_location", { defaultValue: "Например: Ташкент" })}
          />
        </Field>

        <AuthorDayServices key={safeIndex} days={days} index={safeIndex} onChange={emit} context={serviceContext}/>
        <div>
          <div className="mb-1.5 block text-xs font-black uppercase tracking-wide text-slate-500">
            {t("service_form.day_program", { defaultValue: "Программа дня" })}
          </div>
          <div className="space-y-2">
            {(activeDay.items && activeDay.items.length ? activeDay.items : [""]).map((item, itemIdx) => (
              <div key={itemIdx} className="flex items-center gap-2">
                <span className="w-5 shrink-0 text-center text-xs font-black text-slate-400">{itemIdx + 1}</span>
                <TextInput
                  value={textFor(`program.${safeIndex}.item.${itemIdx}`,item || "")}
                  onChange={(e) => updateItem(itemIdx, e.target.value)}
                  placeholder={t("service_form.ph_day_item", { defaultValue: "Например: Встреча в отеле" })}
                />
                <button
                  type="button"
                  onClick={() => patchDay({ items: (activeDay.items || []).filter((_, idx) => idx !== itemIdx) })}
                  disabled={(activeDay.items || []).length <= 1}
                  className="h-10 w-10 rounded-xl bg-slate-50 text-sm font-black text-slate-400 ring-1 ring-slate-200 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => patchDay({ items: [...(activeDay.items || []), ""] })}
            className="mt-3 rounded-xl bg-blue-50 px-3 py-2 text-xs font-black text-blue-700 ring-1 ring-blue-100 transition hover:bg-blue-100"
          >
            + {t("service_form.add_program_item", { defaultValue: "Добавить пункт программы" })}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function DashboardServices({ viewMode = "create" }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  // Production uses the same-origin API proxy, avoiding a separate cross-origin
  // connection and preflight for every private editor request.
  const API_BASE = import.meta.env.DEV ? import.meta.env.VITE_API_BASE_URL : "";
  const api = useMemo(() => {
    const instance = axios.create({ baseURL: API_BASE });
    instance.interceptors.request.use((cfg) => {
      const tok = localStorage.getItem("token") || localStorage.getItem("providerToken");
      if (tok) cfg.headers.Authorization = `Bearer ${tok}`;
      return cfg;
    });
    return instance;
  }, [API_BASE]);

  const [profile, setProfile] = useState(null);
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError,setLoadError]=useState(null);
  const [tab, setTab] = useState("create");
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [selectedService, setSelectedService] = useState(null);
  const providerCorrection = useProviderCorrections(api,selectedService);
  const [serviceListFilter, setServiceListFilter] = useState("active");
  const [serviceSearch, setServiceSearch] = useState("");
  const [confirmModal, setConfirmModal] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [supportPromptService, setSupportPromptService] = useState(null);
  const [supportPayBusy, setSupportPayBusy] = useState(false);
  const [supportPayError, setSupportPayError] = useState("");
  const editBaselineRef = useRef(null);
  const authorWorkflowRef=useRef(null);
  const [authorProgrammeProject,setAuthorProgrammeProject]=useState(null);
  const historySavingRef=useRef(false);historySavingRef.current=saving;
  const [draftSavedAt,setDraftSavedAt]=useState(null);
  const [privateDraft,setPrivateDraft]=useState(null),[recoveredPrivate,setRecoveredPrivate]=useState(null);

  const [requestedCategory, setCategory] = useState(() => viewMode !== "manage" && new URLSearchParams(location.search).get("category") === "author_tour" ? "author_tour" : "");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [images, setImages] = useState([]);
  const [details, setDetails] = useState(DEFAULT_DETAILS);
  const [authorProgramDayIndex, setAuthorProgramDayIndex] = useState(0);
  const [authorInclusionSearch, setAuthorInclusionSearch] = useState("");

  const isAgent = ["agent","tour_agent"].includes(profile?.type);
  const category = requestedCategory === "author_tour" && !isAgent ? "" : requestedCategory;
  const isGuide = profile?.type === "guide";
  const canonicalCategory = canonicalServiceCategory(category);
  const guideService = GUIDE_CATEGORY_IDS.some(id => canonicalServiceCategory(id) === canonicalCategory) || ["city_tour_guide", "city_tour_guide_with_transport"].includes(canonicalCategory);
  const transportService = TRANSPORT_CATEGORY_IDS.includes(canonicalCategory) || TRANSPORT_CATEGORY_IDS.some(id => canonicalServiceCategory(id) === canonicalCategory);
  const hotelService = canonicalCategory === canonicalServiceCategory("hotel_room");

  const isExtended = isAgent && EXTENDED_AGENT_CATEGORIES.includes(category);

  const availableGuideLanguages = useMemo(() => {
    const profileCodes = Array.isArray(profile?.languages) ? profile.languages : [];
    const selectedCodes = normalizeLanguageCodes(details);
    return [...new Set([...profileCodes, ...selectedCodes, ...(profileCodes.length ? [] : ["ru", "uz", "en"])])]
      .map((code) => String(code || "").trim().toLowerCase())
      .filter(Boolean);
  }, [profile?.languages, details.guideLanguages, details.guideLanguage]);

  const languageOptions = useMemo(() => {
    const preferred = new Set(availableGuideLanguages);
    return ISO6391.getAllCodes()
      .map((code) => ({ value: code, label: languageLabel(code, i18n.language) }))
      .sort((a, b) => {
        const preferredDifference = Number(preferred.has(b.value)) - Number(preferred.has(a.value));
        return preferredDifference || a.label.localeCompare(b.label, i18n.language);
      });
  }, [availableGuideLanguages, i18n.language]);

  const loadCityOptionsRaw = useCallback(async (query, signal) => {
    const username = import.meta.env.VITE_GEONAMES_USERNAME;
    if (!username) {
      return POPULAR_CITY_OPTIONS.filter((option) => option.label.toLowerCase().includes(query.toLowerCase()));
    }
    const { data } = await axios.get("https://secure.geonames.org/searchJSON", {
      params: {
        q: query,
        name_startsWith: query,
        featureClass: "P",
        maxRows: 15,
        orderby: "population",
        style: "FULL",
        lang: String(i18n.language || "en").slice(0, 2),
        username,
      },
      signal,
    });
    const seen = new Set();
    return (data?.geonames || []).flatMap((city) => {
      const name = String(city?.name || "").trim();
      if (!name) return [];
      const region = String(city?.adminName1 || "").trim();
      const country = String(city?.countryName || "").trim();
      const label = [name, region, country].filter(Boolean).join(", ");
      const key = `${name}|${city?.countryCode || ""}`.toLowerCase();
      if (seen.has(key)) return [];
      seen.add(key);
      return [{
        value: name,
        label,
        city: name,
        geonameId: city?.geonameId || null,
        countryCode: city?.countryCode || "",
        latitude: city?.lat || null,
        longitude: city?.lng || null,
      }];
    });
  }, [i18n.language]);

  const loadCityOptions = useDebouncedLoader(loadCityOptionsRaw);

  useEffect(()=>{if(step!==2||!profile?.id||profile.meeting_points)return;let active=true;const id=profile.id;api.get('/api/providers/service-editor-meeting-points',{timeout:10000}).then(res=>{if(active)setProfile(previous=>previous?.id===id?{...previous,meeting_points:Array.isArray(res.data)?res.data:[]}:previous);}).catch(()=>{});return()=>{active=false;};},[step,profile?.id,profile?.meeting_points,api]);

  const meetingPointOptions = useMemo(() => {
    const standard = [
      t("marketplace_form.meeting_hotel", { defaultValue: "Отель клиента" }),
      t("marketplace_form.meeting_airport", { defaultValue: "Аэропорт" }),
      t("marketplace_form.meeting_city_center", { defaultValue: "Центр города" }),
    ];
    const saved = services
      .map((service) => service?.details?.meetingPoint || service?.details?.meeting_point || "")
      .filter(Boolean);
    const profileAddress = String(profile?.address || "").trim();
    return [...new Set([...standard, ...(profile?.meeting_points||[]), ...(profileAddress ? [profileAddress] : []), ...saved])];
  }, [services, profile?.address, profile?.meeting_points, t]);

  const steps = useMemo(
    () => [
      { id: 1, label: t("service_form.step_main", { defaultValue: "Основное" }), hint: t("service_form.step_main_hint", { defaultValue: "Категория, название, направление" }) },
      { id: 2, label: t("service_form.step_details", { defaultValue: "Детали" }), hint: t("service_form.step_details_hint", { defaultValue: "Отель, рейс, размещение" }) },
      { id: 3, label: t("service_form.step_value", { defaultValue: "Ценность" }), hint: t("service_form.step_value_hint", { defaultValue: "Что включено и proof" }) },
      { id: 4, label: category === "author_tour" ? (t('author_draft.calculation')) : t("service_form.step_price", { defaultValue: "Цена" }), hint: t("service_form.step_price_hint", { defaultValue: "Стоимость и актуальность" }) },
      { id: 5, label: t("service_form.step_preview", { defaultValue: "Предпросмотр" }), hint: t("service_form.step_preview_hint", { defaultValue: "Как увидит клиент" }) },
      ...(category === "author_tour" ? [{id:6,label:t('author_draft.departures')},{id:7,label:t('author_draft.bookings')}] : []),
    ],
    [t, category, i18n.language]
  );

  const categoryGroups = useMemo(() => marketplaceGroups(profile?.type), [profile?.type]);
  const allowedProducts = useMemo(() => new Set(categoryGroups.flatMap(g => g.services.map(s => s.id))), [categoryGroups]);
  const productLabel = id => {
    if (isGuide && allowedProducts.has(id)) {
      const transport = id === "city_tour_guide_with_transport";
      if (i18n.language.startsWith("ru")) return transport ? "Гид с транспортом" : "Гид";
      if (i18n.language.startsWith("uz")) return transport ? "Transportli gid" : "Gid";
      return transport ? "Guide with transport" : "Guide";
    }
    if (id?.startsWith("author_") && PROVIDER_SERVICE_LABELS[id]) return authorTourLabel(PROVIDER_SERVICE_LABELS[id], i18n.language);
    return t(`provider_services.items.${id}`, {defaultValue: getCategoryMeta(id, t).label});
  };
  const legacyNotice = t("marketplace_create.legacy_read_only");

  const requestedEditorServiceId=new URLSearchParams(location.search).get("service");
  const [loadingOlderServices, setLoadingOlderServices] = useState(false);
  const serviceLoadRef = useRef(null);
  const loadServicePage = (before, signal) => api.get("/api/providers/services", {
    params: { limit: 5, before },
    timeout: 30000,
    signal,
  });
  const loadAll = async () => {
    serviceLoadRef.current?.abort();
    const controller = new AbortController();
    serviceLoadRef.current = controller;
    try {
      setLoading(true);setLoadError(null);setLoadingOlderServices(false);
      const requestedId=new URLSearchParams(location.search).get("service");
      const startedAt=Date.now();
      const [profileRes, servicesRes] = await Promise.all([
        api.get("/api/providers/service-editor-context",{timeout:15000}),
        viewMode==="manage"?loadServicePage(null, controller.signal):requestedId?api.get("/api/providers/services/"+encodeURIComponent(requestedId),{timeout:20000}).then(r=>({data:[r.data]})):Promise.resolve({data:[]}),
      ]);
      if (controller.signal.aborted) return;
      setProfile(profileRes.data || {});
      const loadedServices = Array.isArray(servicesRes.data) ? servicesRes.data : servicesRes.data.items;
      setServices(loadedServices);
      let before = servicesRes.data.nextBefore;
      if (before) {
        setLoadingOlderServices(true);
        setLoading(false);
        while (before) {
          const { data } = await loadServicePage(before, controller.signal);
          if (controller.signal.aborted) return;
          setServices(current => [...current, ...data.items]);
          before = data.nextBefore;
        }
      }
      console.debug('[service-editor] initial data ready', {service:requestedId||'new',ms:Date.now()-startedAt});
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error(err);setLoadError(err);
      tError(t("services_load_error", { defaultValue: "Не удалось загрузить услуги" }));
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setLoadingOlderServices(false);
      }
    }
  };

  useEffect(() => {
    if(viewMode!=="manage"&&requestedEditorServiceId&&String(selectedService?.id)===requestedEditorServiceId)return;
    loadAll();
    return () => serviceLoadRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode,requestedEditorServiceId]);

  const resetForm = () => {
    setRecoveredPrivate(null);setPrivateDraft(null);
    setDraftSavedAt(null);
    editBaselineRef.current = null;
    setSelectedService(null);
    setCategory("");
    setTitle("");
    setDescription("");
    setPrice("");
    setImages([]);
    setDetails({ ...DEFAULT_DETAILS });
    setAuthorProgramDayIndex(0);
    setAuthorInclusionSearch("");
    setStep(1);
    setTab("create");
  };

  const startNewService = async () => {
    await clearAuthorDraft(profile?.id).catch(()=>{});
    resetForm();
    navigate("/dashboard/services/marketplace");
  };

  const patchDetails = (patch) => setDetails(prev => {
 let next={...prev,...patch};if(category.startsWith('refused_')){if(Object.hasOwn(patch,'startDate'))next=updateLinkedDates(next,category,'start',patch.startDate);if(Object.hasOwn(patch,'endDate'))next=updateLinkedDates(next,category,'end',patch.endDate);}return next;
 });

  const selectGuideLanguages = (options) => {
    const next = (options || []).map((option) => option.value);
    patchDetails({
      guideLanguages: next,
      guideLanguage: next.map((code) => languageLabel(code, i18n.language)).join(", "),
    });
  };

  const selectCity = (option) => {
    patchDetails({
      location: option?.city || option?.value || "",
      locationGeonameId: option?.geonameId || null,
      locationCountryCode: option?.countryCode || "",
      locationLatitude: option?.latitude || null,
      locationLongitude: option?.longitude || null,
    });
  };

  const patchAuthorProgramDays = (nextDays) => {
    const draftDays = normalizeAuthorProgramDaysDraft(nextDays);
    const programText = authorProgramDaysDraftToText(draftDays);
    patchDetails({ programDays: draftDays, programDaysText: programText, program: programText });
  };

  const patchAuthorInclusions = (nextIncluded) => {
    const included = uniqueAuthorLines(nextIncluded);
    const notIncluded = buildAuthorNotIncludedFromIncluded(included);
    patchDetails({
      included,
      includedText: included.join("\n"),
      notIncluded,
      notIncludedText: notIncluded.join("\n"),
      visaIncluded:included.some(x=>isSameText(x,"Виза")),
      insuranceIncluded:included.some(x=>isSameText(x,"Страховка")),
      earlyCheckIn:included.some(x=>isSameText(x,"Раннее заселение")),
      arrivalFastTrack:included.some(x=>isSameText(x,"Arrival Fast Track")),
      transfer:undefined,guideIncluded:false,transportIncluded:false,
    });
  };

  const patchAuthorChecklist = (option, checked) => {
    const current = uniqueAuthorLines(details.included);
    const without = current.filter((x) => !isSameText(x, option));
    patchAuthorInclusions(checked ? [...without, option] : without);
  };

  const applyAuthorTemplate = (items) => {
    patchAuthorInclusions([...uniqueAuthorLines(details.included), ...authorLines(items)]);
  };

  const patchAuthorChecklistOther = (text) => {
    const current = uniqueAuthorLines(details.included);
    const checked = current.filter((x) => AUTHOR_TOUR_INCLUDED_OPTIONS.some((option) => isSameText(option, x)));
    const otherLines = authorLines(text).filter((x) => !AUTHOR_TOUR_INCLUDED_OPTIONS.some((option) => isSameText(option, x)));
    patchAuthorInclusions([...checked, ...otherLines]);
  };

  const getAuthorOtherChecklistText = () => {
    return uniqueAuthorLines(details.included)
      .filter((x) => !AUTHOR_TOUR_INCLUDED_OPTIONS.some((option) => isSameText(option, x)))
      .join("\n");
  };

  const patchAuthorDate = (field, value) => {
    const nextStart = field === "startDate" ? value : details.startDate;
    const nextEnd = field === "endDate" ? value : details.endDate;
    patchDetails({ [field]: value, duration: calcAuthorDurationFromDates(nextStart, nextEnd) });
  };

  const loadServiceToEdit = (service, { stayOnPage = false } = {}) => {
    if (!allowedProducts.has(service.category)) {
      tWarn(legacyNotice);
      if (stayOnPage) navigate("/dashboard/services/my", { replace: true });
      return;
    }
    if (viewMode === "manage" && !stayOnPage) {
      navigate(`/dashboard/services/marketplace?service=${service.id}`);
      return;
    }
    setRecoveredPrivate(null);setPrivateDraft(null);
    const rawDetails = asDetails(service);
    const d = service.category === "author_tour" ? normalizeAuthorTourDetailsForSave(rawDetails) : rawDetails;
    const hydratedDetails = {
      ...DEFAULT_DETAILS,
      ...d,
      proofImages: Array.isArray(d.proofImages || d.proof_images) ? (d.proofImages || d.proof_images) : [],
    };
    const serviceIsExtended = isAgent && EXTENDED_AGENT_CATEGORIES.includes(service.category);
    editBaselineRef.current = stableFingerprint(buildServiceSavePayload({
      category: service.category || "",
      title: service.title || "",
      description: service.description || d.description || "",
      price: service.price ?? "",
      images: Array.isArray(service.images) ? service.images : [],
      details: hydratedDetails,
      isExtended: serviceIsExtended,
    }));
    setSelectedService(service);
    setCategory(service.category || "");
    setTitle(service.title || "");
    setDescription(service.description || d.description || "");
    setPrice(service.price ?? "");
    setImages(Array.isArray(service.images) ? service.images : []);
    setDetails(hydratedDetails);
    setAuthorProgramDayIndex(0);
    setStep(service.category === "author_tour" ? Math.max(1,Math.min(7,Number(d.authorDraftStep)||1)) : 1);
    setTab("create");
  };

  useEffect(() => {
    if (loading || viewMode === "manage") return;

    const requestedServiceId = new URLSearchParams(location.search).get("service");
    if (!requestedServiceId) {
      if (selectedService) resetForm();
      return;
    }

    const requestedService = services.find(
      (service) => String(service.id) === String(requestedServiceId)
    );
    if (!requestedService || String(selectedService?.id) === String(requestedService.id)) return;

    loadServiceToEdit(requestedService, { stayOnPage: true });
    // loadServiceToEdit only copies the selected service into form state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, location.search, services, selectedService?.id, viewMode]);

  const currentValidationIssues = useMemo(
    () => buildValidationIssues({ category, title, description, price, images, details, isExtended, t, requireProof: false }),
    [category, title, description, price, images, details, isExtended, t]
  );

  const moderationValidationIssues = useMemo(
    () => buildValidationIssues({ category, title, description, price, images, details, isExtended, t, requireProof: serviceRequiresProof(category) }),
    [category, title, description, price, images, details, isExtended, t]
  );

  const providerCorrectionDirty=Boolean(selectedService && editBaselineRef.current !== stableFingerprint(buildServiceSavePayload({category,title,description,price,images,details,isExtended})));
  const providerErrors=category.startsWith('refused_')?validateModerationEditor({category,expiration_at:details.expiration},details):{};
  const providerRecovery=useEditorRecovery({enabled:!!selectedService&&category.startsWith('refused_'),storageKey:editorRecoveryKey('provider',profile?.id,selectedService?.id),baseline:editBaselineRef.current,snapshot:stableFingerprint(buildServiceSavePayload({category,title,description,price,images,details,isExtended})),onRestore:value=>{setTitle(value.title||'');setDetails(value.details||{});setImages(value.images||[]);}});
  useEffect(()=>{if(!providerCorrectionDirty)return;const warn=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[providerCorrectionDirty]);
  const goToProviderField=field=>{setStep(['netPrice','grossPrice','surcharges','galaDinner','expiration_at'].includes(field)?4:1);requestAnimationFrame(()=>requestAnimationFrame(()=>{const target=document.querySelector('[data-provider-field="'+field+'"], [data-editor-field="'+field+'"]');if(target){const input=target.matches('input,textarea,select')?target:target.querySelector('input,textarea,select');(input||target).focus();target.scrollIntoView({behavior:'smooth',block:'center'});}}));};
  const navigateCorrectionFields=(group)=>{
    if(isExtended) setStep(({dates:1,details:1,hotel:2,proof:3,photos:3,price:4})[group] || 1);
    requestAnimationFrame(()=>document.getElementById(group==="photos"?"provider-public-photos":group==="proof"?"provider-proof-images":"provider-service-fields")?.scrollIntoView({behavior:"smooth",block:"start"}));
  };

  const validate = () => {
    if(category === "author_tour" && (!selectedService || getServiceStatus(selectedService) === "draft")) {
      if(hasFilled(title))return true;
      tWarn(t("validation.title_required",{defaultValue:"Укажите название услуги"}));return false;
    }
    if(Object.keys(providerErrors).length){goToProviderField(Object.keys(providerErrors)[0]);tWarn(Object.values(providerErrors)[0]);return false;}
    const feeErrors=category.startsWith("refused_")?pricingErrors(details,category,i18n.language):[];if(feeErrors.length){goToProviderField("surcharges");tWarn(feeErrors[0]);return false;}
    if (currentValidationIssues.length > 0) {
      tWarn(currentValidationIssues[0]);
      return false;
    }
    return true;
  };

  const applyAutoTitle = () => {
    const nextTitle = buildAutoTitle({ category, details, t });
    setTitle(nextTitle);
    tSuccess(t("service_form.auto_title_applied", { defaultValue: "Название сформировано" }));
  };

  const applyAutoDescription = () => {
    const nextDescription = buildAutoDescription({ category, details, t });
    if (isExtended) {
      patchDetails({ description: nextDescription });
    } else {
      setDescription(nextDescription);
    }
    tSuccess(t("service_form.auto_description_applied", { defaultValue: "Описание сформировано" }));
  };

  const saveAuthorDraft = async () => {
    if(saving||!authorWorkflowRef.current||!autoDraftStatus.canSave)return;
    try {setSaving(true);const id=await authorWorkflowRef.current.saveDraft();autoDraftStatus.markSaved();const res=await api.get('/api/providers/services/'+id);const saved=res.data;setServices(previous=>[saved,...previous.filter(s=>Number(s.id)!==Number(id))]);if(saved){loadServiceToEdit(saved,{stayOnPage:true});navigate('/dashboard/services/marketplace?service='+id,{replace:true});}setDraftSavedAt(new Date());tSuccess(t('author_draft.saved_message'));}catch(e){tError(e.response?.data?.message||e.message);}finally{setSaving(false);}
  };
  const flushHistoryDraft=async()=>{
    for(let i=0;historySavingRef.current&&i<100;i++)await new Promise(resolve=>setTimeout(resolve,100));
    if(historySavingRef.current||!authorWorkflowRef.current)throw Error(t('author_history.busy'));
    setSaving(true);try{return await authorWorkflowRef.current.saveDraft({silent:true});}finally{setSaving(false);}
  };
  const restoreAuthorSource=(key,value)=>{
    if(key==='title'){setTitle(value);return;}if(key==='description'){setDescription(value);return;}
    if(key==='detail.includedOtherText'){patchAuthorChecklistOther(value);return;}
    if(key.startsWith('detail.')){patchDetails({[key.slice(7)]:value});return;}
    const match=/^program\.(\d+)\.(location|item\.(\d+))$/.exec(key);if(!match)return;
    const days=normalizeAuthorProgramDaysDraft(details.programDays?.length?details.programDays:parseAuthorProgramDays(authorProgramText(details)));const index=Number(match[1]);
    while(days.length<=index)days.push({day:days.length+1,location:'',items:['']});
    if(match[2]==='location')days[index].location=value;else{const itemIndex=Number(match[3]);while(days[index].items.length<=itemIndex)days[index].items.push('');days[index].items[itemIndex]=value;}
    patchAuthorProgramDays(days);
  };
  const authorTextFields={...tourTextFields(title,description,details,details.programDays?.length?details.programDays:parseAuthorProgramDays(authorProgramText(details))),"detail.includedOtherText":getAuthorOtherChecklistText()};
  const tourTranslation=useAuthorTourTranslations({enabled:!loading&&category==='author_tour',identity:String(selectedService?.id||'new'),language:i18n.language,fields:authorTextFields,meta:details.authorTranslations,setDetails,projectId:details.authorProjectId,beforeRestore:flushHistoryDraft,applySource:restoreAuthorSource});
  const autoDraftStatus=useAuthorDraftAutosave({enabled:!loading&&viewMode!=="manage"&&category==='author_tour',accountId:profile?.id,serviceKey:new URLSearchParams(location.search).get('service')||'new',serverUpdatedAt:selectedService?.updated_at,
    value:{category,title,description,price,images,details,step,privateDraft},
    restore:v=>{setTitle(v.title||'');setDescription(v.description||'');setPrice(v.price??'');setImages(v.images||[]);setDetails({...DEFAULT_DETAILS,...v.details});setStep(v.step||1);setRecoveredPrivate(v.privateDraft||null);}
  });
  const [revisionRefresh, refreshRevision] = useState(0);
  const saveService = async () => {
    if(providerRecovery.offer)return tWarn("Сначала восстановите правки или оставьте данные с сервера.");
    const wasEditing = !!selectedService?.id;
    const createdCategory = category;
    const payload = buildServiceSavePayload({ category, title, description, price, images, details, isExtended });

    if (wasEditing && editBaselineRef.current === stableFingerprint(payload)) {
      tWarn(t("service_no_changes", { defaultValue: "Изменений нет. Сохранение не требуется." }));
      return;
    }

    const companionValidation = companionError(details.companion);
    if (companionValidation) return tError(companionValidation);
    const galaError = galaDinnerError(details.galaDinner, details);
    if (galaError) {goToProviderField("galaDinner");return tError(galaError);}
    if (!validate()) return;
    try {
      setSaving(true);
      const res = selectedService?.id
        ? await api.put(`/api/providers/services/${selectedService.id}`, { ...payload, expected_edit_version: selectedService.edit_version })
        : await api.post("/api/providers/services", payload);
      const saved = res.data;
      providerRecovery.clear();
      if (saved.service_revision) {
        refreshRevision(value => value + 1);
        tSuccess(t("service_revision.pending"));
        return;
      }
      if(createdCategory === "author_tour" && details.authorProjectId && saved?.id) await api.post(`/api/author-tour-projects/for-service/${saved.id}`,{project_id:details.authorProjectId});
      setServices((prev) => {
        if (selectedService?.id) return prev.map((s) => (s.id === selectedService.id ? saved : s));
        return [...prev, saved];
      });
      tSuccess(wasEditing ? t("service_updated", { defaultValue: "Услуга обновлена" }) : t("service_added", { defaultValue: "Услуга добавлена" }));
      const shouldOfferSupport = !wasEditing && saved?.id && HISTORICAL_REFUSED_CATEGORIES.includes(createdCategory);
      if (shouldOfferSupport) {
        setSupportPayError("");
        setSupportPromptService(saved);
      } else if (saved?.id && createdCategory === "author_tour") {
        loadServiceToEdit(saved,{stayOnPage:true});
        navigate("/dashboard/services/marketplace?service="+saved.id,{replace:true});
      } else if (saved?.id && providerCorrection.correction) {
        loadServiceToEdit(saved,{stayOnPage:true});
      } else if (saved?.id) {
        navigate("/dashboard/services/my");
      }
    } catch (err) {
      console.error(err);
      tError(err?.response?.data?.message || t("add_error", { defaultValue: "Ошибка сохранения" }));
    } finally {
      setSaving(false);
    }
  };

  const createSupportPaymentAfterService = async (amountSum) => {
    if (!supportPromptService?.id) return;
    try {
      setSupportPayBusy(true);
      setSupportPayError("");
      const res = await api.post("/api/provider-support/create", {
        amount_sum: amountSum,
        service_id: supportPromptService.id,
        note: `Web support after service #R${supportPromptService.id}`,
      });
      const payUrl = res?.data?.pay_url;
      if (!payUrl) throw new Error("Payme ссылка не создана");
      redirectToPaymeGuide(payUrl, {
        purpose: "provider_support",
        amount: amountSum,
        orderId: res?.data?.order_id || res?.data?.order?.id || null,
        serviceId: supportPromptService?.id || null,
      });
    } catch (err) {
      console.error(err);
      setSupportPayError(err?.response?.data?.message || err?.message || "Не удалось создать оплату Payme");
    } finally {
      setSupportPayBusy(false);
    }
  };

  const deleteService = (service, event) => {
    event?.stopPropagation?.();
    if (!service?.id) return;
    setConfirmModal({ type: "delete", service });
  };

  const performDeleteService = async (service) => {
    if (!service?.id) return;
    try {
      await api.delete(`/api/providers/services/${service.id}`);
      const deletedAt = new Date().toISOString();
      setServices((prev) =>
        prev.map((s) =>
          s.id === service.id
            ? { ...s, status: "deleted", deleted_at: deletedAt }
            : s
        )
      );
      if (selectedService?.id === service.id) {
        setSelectedService((prev) =>
          prev ? { ...prev, status: "deleted", deleted_at: deletedAt } : prev
        );
      }
      setServiceListFilter("trash");
      tSuccess(t("service_deleted", { defaultValue: "Услуга удалена" }));
    } catch (err) {
      console.error(err);
      tError(t("delete_error", { defaultValue: "Ошибка удаления" }));
      throw err;
    }
  };


  const purgeServiceForever = (service, event) => {
    event?.stopPropagation?.();
    if (!service?.id) return;
    setConfirmModal({ type: "purge", service });
  };

  const performPurgeServiceForever = async (service) => {
    if (!service?.id) return;
    try {
      await api.delete(`/api/providers/services/${service.id}/purge`);
      setServices((prev) => prev.filter((s) => s.id !== service.id));
      if (selectedService?.id === service.id) {
        setSelectedService(null);
      }
      tSuccess(t("service_purged", { defaultValue: "Услуга удалена навсегда" }));
    } catch (err) {
      console.error(err);
      const blockers = err?.response?.data?.blockers;
      const suffix = Array.isArray(blockers) && blockers.length ? ` (${blockers.join(", ")})` : "";
      tError((err?.response?.data?.message || t("purge_error", { defaultValue: "Не удалось удалить навсегда" })) + suffix);
      throw err;
    }
  };

  const restoreServiceFromTrash = (service, event) => {
    event?.stopPropagation?.();
    if (!service?.id) return;
    setConfirmModal({ type: "restore", service });
  };

  const performRestoreServiceFromTrash = async (service) => {
    if (!service?.id) return;

    try {
      const res = await api.post(`/api/providers/services/${service.id}/restore`, {});
      const restored = res.data || { ...service, status: "draft", moderation_status: "draft", deleted_at: null };

      setServices((prev) => prev.map((s) => (s.id === service.id ? restored : s)));

      if (selectedService?.id === service.id) {
        loadServiceToEdit(restored);
      }

      setServiceListFilter("draft");
      tSuccess(t("service_restored", { defaultValue: "Услуга восстановлена в черновики" }));
    } catch (err) {
      console.error(err);
      tError(err?.response?.data?.message || t("restore_error", { defaultValue: "Не удалось восстановить услугу" }));
      throw err;
    }
  };

  const serviceActionPending = useRef(false);
  const performServiceAction = async (service, action, event) => {
    event?.stopPropagation?.();
    if (!service?.id || !action || serviceActionPending.current) return;
    serviceActionPending.current = true;

    try {
      const res = await api.post(`/api/providers/services/${service.id}/action`, { action, expected_edit_version: service.edit_version });
      const updated = res.data || service;

      setServices((prev) => prev.map((s) => (s.id === service.id ? updated : s)));

      if (selectedService?.id === service.id) {
        loadServiceToEdit(updated);
      }

      const messages = {
        extend7: t("service_action.extended", { defaultValue: "Услуга продлена на 7 дней" }),
        unpublish: t("service_action.unpublished", { defaultValue: "Услуга снята с актуальных" }),
        archive: t("service_action.archived", { defaultValue: "Услуга перенесена в архив" }),
        restore_active: isPublishedService(updated) ? t("service_action.restored_active", { defaultValue: "Услуга возвращена в актуальные" }) : t("service_lifecycle_product.restored_draft"),
        withdraw_review: t("service_lifecycle_product.withdrawn"),
      };
      tSuccess(messages[action] || t("service_updated", { defaultValue: "Услуга обновлена" }));
    } catch (err) {
      console.error(err);
      tError(err?.response?.data?.message || t("service_action.error", { defaultValue: "Не удалось выполнить действие" }));
    } finally {
      serviceActionPending.current = false;
    }
  };

  const handleConfirmModalConfirm = async () => {
    if (!confirmModal?.service) return;
    try {
      setConfirmBusy(true);
      if (confirmModal.type === "delete") {
        await performDeleteService(confirmModal.service);
      }
      if (confirmModal.type === "restore") {
        await performRestoreServiceFromTrash(confirmModal.service);
      }
      if (confirmModal.type === "purge") {
        await performPurgeServiceForever(confirmModal.service);
      }
      setConfirmModal(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const submitForModeration = async (service, event, correction = null) => {
    event?.stopPropagation?.();
    if (!service?.id) return;

    if(!correction) {
      try {const response=await api.get(`/api/providers/services/${service.id}/corrections`);if(response.data.correction){loadServiceToEdit(service);tWarn(t("provider_corrections.open_checklist"));return;}}
      catch(error){tError(error.response?.data?.message || t("provider_corrections.load_error"));return;}
    }

    const serviceDetails = asDetails(service);
    const serviceIsExtended = isAgent && EXTENDED_AGENT_CATEGORIES.includes(service.category);
    const issues = buildValidationIssues({
      category: service.category,
      title: service.title,
      description: service.description || serviceDetails.description || "",
      price: service.price,
      images: Array.isArray(service.images) ? service.images : [],
      details: { ...DEFAULT_DETAILS, ...serviceDetails, proofImages: Array.isArray(serviceDetails.proofImages || serviceDetails.proof_images) ? (serviceDetails.proofImages || serviceDetails.proof_images) : [] },
      isExtended: serviceIsExtended,
      t,
      requireProof: serviceRequiresProof(service.category),
    });

    if (issues.length > 0) {
      tWarn(issues[0]);
      if (selectedService?.id !== service.id) loadServiceToEdit(service);
      setStep(5);
      return;
    }

    try {
      await api.post(`/api/providers/services/${service.id}/submit`, correction ? {correction} : {});
      setServices((prev) => prev.map((s) => (s.id === service.id ? { ...s, status: "pending", moderation_status: "pending" } : s)));
      if (selectedService?.id === service.id) {
        setSelectedService((prev) => prev ? { ...prev, status: "pending", moderation_status: "pending" } : prev);
      }
      tSuccess(t("moderation.submitted_toast", { defaultValue: "Отправлено на модерацию" }));
    } catch (err) {
      console.error(err);
      const response = err?.response?.data;
      if(String(response?.code || "").startsWith("CORRECTION_")){providerCorrection.reload();tError(response.message);return;}
      const blockerKeys = {
        TITLE_REQUIRED: "validation.title_required",
        DESCRIPTION_REQUIRED: "validation.description_required",
        PRICE_REQUIRED: "validation.price_positive",
        NET_PRICE_REQUIRED: "validation.net_positive",
        GROSS_PRICE_REQUIRED: "validation.gross_positive",
        GROSS_PRICE_TOO_LOW: "validation.gross_ge_net",
        PHOTO_REQUIRED: "validation.photo_required",
        PROOF_IMAGES_REQUIRED: "validation.proof_required",
        COUNTRY_REQUIRED: "validation.country_required",
        FROM_REQUIRED: "validation.from_required",
        TO_REQUIRED: "validation.to_required",
        CITY_REQUIRED: "validation.city_required",
        START_DATE_REQUIRED: "validation.start_date_required",
        END_DATE_REQUIRED: "validation.end_date_required",
        DEPARTURE_DATE_REQUIRED: "validation.departure_date_required",
        HOTEL_REQUIRED: "validation.hotel_required",
        ACCOMMODATION_REQUIRED: "validation.room_required",
        CHECKIN_REQUIRED: "validation.checkin_required",
        CHECKOUT_REQUIRED: "validation.checkout_required",
        EVENT_NAME_REQUIRED: "validation.event_name_required",
        EVENT_CITY_REQUIRED: "validation.location_required",
        EVENT_DATE_REQUIRED: "validation.event_date_required",
        FLIGHT_DETAILS_REQUIRED: "validation.flight_details_required",
        PROGRAM_REQUIRED: "validation.program_required",
        INCLUDED_REQUIRED: "validation.included_required",
      };
      const details = Array.isArray(response?.blockerDetails) ? response.blockerDetails : [];
      if (details.length > 0) {
        const fields = details.map((blocker) => {
          const key = blockerKeys[blocker?.code];
          return key ? t(key) : blocker?.label;
        }).filter(Boolean);
        tError(t("moderation.submit_blocked", {
          fields: fields.join("; "),
          defaultValue: `Before submitting for moderation, fix: ${fields.join("; ")}`,
        }));
      } else {
        tError(t("submit_error", { defaultValue: "Failed to submit for moderation" }));
      }
    }
  };

  const routeText = getServiceRouteText(
    { category, title, price, details: { ...details } },
    t("service_form.preview_route_empty", { defaultValue: "Маршрут будет показан здесь" })
  );
  const dateRangeText = formatServiceDateRange(details);
  const rawPreviewPrice = isExtended ? details.grossPrice : price;
  const priceText = rawPreviewPrice ? `${rawPreviewPrice} ${firstText(details.currency, profile?.currency, "USD")}` : "";
  const includedPreview = category === "author_tour" ? normalizeAuthorTourDetailsForSave(details).included : [
    details.insuranceIncluded ? t("insurance_included", { defaultValue: "Страховка" }) : null,
    details.earlyCheckIn ? t("early_check_in", { defaultValue: "Раннее заселение" }) : null,
    details.arrivalFastTrack ? t("arrival_fast_track", { defaultValue: "Fast Track" }) : null,
    details.visaIncluded ? t("visa_included", { defaultValue: "Виза" }) : null,
    details.transfer ? t("transfer", { defaultValue: "Трансфер" }) : null,
  ].filter(Boolean);

  const readinessItems = buildReadinessItems({ category, title, images, details, isExtended, t });
  const readinessDone = readinessItems.filter((item) => item.ok).length;
  const readinessAllDone = readinessItems.length > 0 && readinessItems.every((item) => item.ok);

  const serviceListStats = useMemo(() => {
    const stats = {
      all: services.length,
      active: 0,
      draft: 0,
      pending: 0,
      published: 0,
      rejected: 0,
      archive: 0,
      trash: 0,
    };

    for (const service of services) {
      const bucket = getServiceListBucket(service);
      stats[bucket] += 1;
      if (bucket !== "archive" && bucket !== "trash") stats.active += 1;
    }

    return stats;
  }, [services]);

  const serviceListTabs = useMemo(
    () => [
      { id: "active", label: t("service_lifecycle_product.in_progress"), count: serviceListStats.active },
      { id: "draft", label: t("service_list_filter.draft", { defaultValue: "Черновики" }), count: serviceListStats.draft },
      { id: "pending", label: t("service_list_filter.pending", { defaultValue: "На модерации" }), count: serviceListStats.pending },
      { id: "published", label: t("service_list_filter.published", { defaultValue: "Опубликованные" }), count: serviceListStats.published },
      { id: "rejected", label: t("service_list_filter.rejected", { defaultValue: "Отклонённые" }), count: serviceListStats.rejected },
      { id: "archive", label: t("service_list_filter.archive", { defaultValue: "Архив" }), count: serviceListStats.archive },
      { id: "trash", label: t("service_list_filter.trash", { defaultValue: "Корзина" }), count: serviceListStats.trash },
    ],
    [serviceListStats, t]
  );

  const filteredServiceSections = useMemo(() => {
    const labels = {
      draft: t("service_group.draft", { defaultValue: "Черновики" }),
      pending: t("service_group.pending", { defaultValue: "На модерации" }),
      published: t("service_group.published", { defaultValue: "Опубликованные" }),
      rejected: t("service_group.rejected", { defaultValue: "Отклонённые" }),
      archive: t("service_group.archive", { defaultValue: "Архив" }),
      trash: t("service_group.trash", { defaultValue: "Корзина" }),
    };

    const order = serviceListFilter === "active" ? ["draft", "pending", "published", "rejected"] : [serviceListFilter];

    const query = serviceSearch.trim().toLocaleLowerCase();

    return order
      .map((bucket) => ({
        id: bucket,
        label: labels[bucket] || bucket,
        items: services.filter((service) => {
          if (getServiceListBucket(service) !== bucket) return false;
          if (!query) return true;
          const details = asDetails(service);
          return [
            service.title,
            service.category,
            getServiceRouteText(service, ""),
            details.hotel,
            details.eventName,
          ].some((value) => String(value || "").toLocaleLowerCase().includes(query));
        }),
      }))
      .filter((section) => section.items.length > 0);
  }, [services, serviceListFilter, serviceSearch, t]);

  const filteredServicesCount = filteredServiceSections.reduce((sum, section) => sum + section.items.length, 0);

  if (loading) {
    return <div className="rounded-3xl bg-white p-6 text-sm font-semibold text-slate-500 shadow-sm">{t("loading", { defaultValue: "Загрузка…" })}</div>;
  }

  const loadErrorNotice = loadError && <div role="alert" className="rounded-2xl border bg-white p-6"><p>{t("services_load_error",{defaultValue:"Не удалось загрузить услуги"})}</p><button type="button" className="mt-3 rounded-lg bg-[#FF5722] px-4 py-2 font-bold text-white" onClick={loadAll}>{t("retry",{defaultValue:"Повторить"})}</button></div>;
  if(loadError && (viewMode !== "manage" || !services.length))return loadErrorNotice;
  if (!profile?.id) return null;

  return (
    <ProviderCorrectionContext.Provider value={providerCorrection.correction}><div className="space-y-6">
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-xl font-black text-slate-950 sm:text-2xl">
                {viewMode === "manage"
                  ? t("provider_services_tab_created", { defaultValue: "Мои услуги" })
                  : t("marketplace_create.title", { defaultValue: "Создать услугу для Marketplace" })}
              </h2>
              <p className="mt-1 max-w-2xl text-sm font-medium leading-5 text-slate-500">
                {viewMode === "manage"
                  ? t("service_form.manage_hint", { defaultValue: "Управляйте статусами, актуальностью и публикацией созданных услуг." })
                  : t("marketplace_create.subtitle", { defaultValue: "Выберите тип услуги и последовательно заполните карточку для клиента." })}
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              {viewMode === "manage" && <div className="grid grid-cols-3 gap-2 text-center">
                <button type="button" onClick={() => setServiceListFilter("active")} className={cx("min-w-[88px] rounded-lg px-3 py-2 ring-1 transition", serviceListFilter === "active" ? "bg-slate-900 text-white ring-slate-900" : "bg-slate-50 text-slate-950 ring-slate-200 hover:bg-slate-100")}>
                  <div className={cx("text-lg font-black", serviceListFilter === "active" ? "text-white" : "text-slate-950")}>{serviceListStats.active}</div>
                  <div className={cx("text-[10px] font-bold", serviceListFilter === "active" ? "text-white/70" : "text-slate-500")}>{t("service_lifecycle_product.in_progress")}</div>
                </button>
                <button type="button" onClick={() => setServiceListFilter("pending")} className={cx("min-w-[88px] rounded-lg px-3 py-2 ring-1 transition", serviceListFilter === "pending" ? "bg-amber-500 text-white ring-amber-500" : "bg-amber-50 text-amber-700 ring-amber-100 hover:bg-amber-100")}>
                  <div className={cx("text-lg font-black", serviceListFilter === "pending" ? "text-white" : "text-amber-700")}>{serviceListStats.pending}</div>
                  <div className={cx("text-[10px] font-bold", serviceListFilter === "pending" ? "text-white/80" : "text-amber-700")}>{t("service_list_filter.pending", { defaultValue: "На проверке" })}</div>
                </button>
                <button type="button" onClick={() => setServiceListFilter("published")} className={cx("min-w-[88px] rounded-lg px-3 py-2 ring-1 transition", serviceListFilter === "published" ? "bg-emerald-600 text-white ring-emerald-600" : "bg-emerald-50 text-emerald-700 ring-emerald-100 hover:bg-emerald-100")}>
                  <div className={cx("text-lg font-black", serviceListFilter === "published" ? "text-white" : "text-emerald-700")}>{serviceListStats.published}</div>
                  <div className={cx("text-[10px] font-bold", serviceListFilter === "published" ? "text-white/80" : "text-emerald-700")}>{t("service_list_filter.published", { defaultValue: "Опубликовано" })}</div>
                </button>
              </div>}
              <button
                type="button"
                onClick={() => viewMode === "manage" ? startNewService() : navigate("/dashboard/services/my")}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-orange-500 px-5 text-sm font-black text-white shadow-sm transition hover:bg-orange-600"
              >
                {viewMode === "manage" ? <Plus aria-hidden="true" className="h-4 w-4" /> : <Layers3 aria-hidden="true" className="h-4 w-4" />}
                {viewMode === "manage"
                  ? t("provider_services_tab_create", { defaultValue: "Создать услугу" })
                  : t("provider_services_tab_created", { defaultValue: "Мои услуги" })}
              </button>
            </div>
          </div>
        </div>

        <div className={viewMode === "manage" ? "bg-white" : "bg-slate-50/70"}>
          {loadErrorNotice}
          {loadingOlderServices && <p role="status" className="px-4 pt-3 text-sm text-slate-500">{t("service_list.loading_older", { defaultValue: "Загружаем остальные услуги…" })}</p>}
          {viewMode === "manage" && (
          <aside className="border-b border-slate-200 bg-white lg:border-b-0 lg:border-r">
            <div className="border-b border-slate-100 bg-white p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <label className="relative block min-w-0 flex-1">
                <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={serviceSearch}
                  onChange={(event) => setServiceSearch(event.target.value)}
                  placeholder={t("service_form.search_services", { defaultValue: "Поиск по услугам" })}
                  className="h-11 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm font-semibold outline-none transition focus:border-orange-400 focus:bg-white focus:ring-4 focus:ring-orange-100"
                />
              </label>
              <div className="flex max-w-full gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1" role="tablist" aria-label={t("service_filters", { defaultValue: "Фильтры услуг" })}>
                {serviceListTabs.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={serviceListFilter === item.id}
                    onClick={() => setServiceListFilter(item.id)}
                    className={cx(
                      "inline-flex h-9 shrink-0 items-center gap-2 rounded-md px-3 text-xs font-black transition",
                      serviceListFilter === item.id
                        ? "bg-white text-slate-950 shadow-sm ring-1 ring-slate-200"
                        : "text-slate-500 hover:bg-white/60 hover:text-slate-800"
                    )}
                  >
                    <span>{item.label}</span>
                    <span className={cx("rounded-full px-1.5 py-0.5 text-[10px]", serviceListFilter === item.id ? "bg-slate-900 text-white" : "bg-slate-200 text-slate-600")}>{item.count}</span>
                  </button>
                ))}
              </div>
              </div>
            </div>

            <div className="space-y-4 p-3">
              {serviceListFilter === "archive" && (
                <div className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs font-semibold leading-5 text-blue-800">
                  {t("service_archive.hint", {
                    defaultValue:
                      "В архиве хранится история завершённых и снятых с публикации услуг.",
                  })}
                </div>
              )}

              {services.length === 0 ? (
                <div className="rounded-[1.5rem] border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-sm font-semibold text-slate-500">
                  {t("provider_services_empty", { defaultValue: "Пока нет созданных услуг." })}
                </div>
              ) : filteredServicesCount === 0 ? (
                <div className="rounded-[1.5rem] border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-sm font-semibold text-slate-500">
                  {t("service_list_filter.empty", { defaultValue: "В этом разделе пока нет услуг." })}
                </div>
              ) : (
                filteredServiceSections.map((section) => (
                    <div key={section.id} className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                      <div className="flex items-center justify-between border-b border-slate-200 px-1 pb-2 text-xs font-black uppercase tracking-wide text-slate-500 md:col-span-2 xl:col-span-3">
                      <span>{section.label}</span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-600">{section.items.length}</span>
                    </div>

                    {section.items.map((service) => {
                      const d = asDetails(service);
                      const proofCount = serviceHasProof(service);
                      const dateText = formatServiceDateRange(d);
                      const route = getServiceRouteText(service, t("not_specified", { defaultValue: "Не указано" }));
                      const readOnly = !allowedProducts.has(service.category);
                      const canSubmit = service.status === "draft" || service.status === "rejected" || !service.status;
                      const serviceDetails = { ...DEFAULT_DETAILS, ...d, proofImages: Array.isArray(d.proofImages || d.proof_images) ? (d.proofImages || d.proof_images) : [] };
                      const serviceSubmitIssues = buildValidationIssues({
                        category: service.category,
                        title: service.title,
                        description: service.description || d.description || "",
                        price: service.price,
                        images: Array.isArray(service.images) ? service.images : [],
                        details: serviceDetails,
                        isExtended: isAgent && EXTENDED_AGENT_CATEGORIES.includes(service.category),
                        t,
                        requireProof: serviceRequiresProof(service.category),
                      });
                      const isSubmitReady = serviceSubmitIssues.length === 0;
                      const isSelected = selectedService?.id === service.id;
                      const isTrashOrArchive = isDeletedService(service) || isArchivedService(service);
                      const status = getServiceStatus(service);
                      const canWithdraw = isPendingService(service) && !isArchivedService(service) && !isDeletedService(service);
                      const canArchive = !isDeletedService(service) && !isArchivedService(service) && !canWithdraw && !isPublishedService(service);
                      const canRestoreActive = !isDeletedService(service) && status === "archived";
                      const canExtend = !isDeletedService(service) && (status === "published" || status === "archived" || isArchivedService(service));
                      const canUnpublish = !isDeletedService(service) && !isArchivedService(service) && status === "published";

                      return (
                        <article
                          key={service.id}
                          className={cx(
                            "group overflow-hidden rounded-lg border bg-white shadow-sm transition",
                            isSelected
                              ? "border-orange-300 ring-4 ring-orange-100"
                              : "border-slate-200 hover:border-orange-200 hover:shadow-md",
                            isTrashOrArchive && "opacity-75"
                          )}
                        >
                          <button type="button" disabled={readOnly} onClick={() => loadServiceToEdit(service)} className="w-full p-3 text-left">
                            <div className="flex gap-3">
                              <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-orange-50">
                                {service.images?.[0] ? (
                                  <img src={service.images[0]} alt="" className="h-full w-full object-cover" />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center text-orange-500"><ImageIcon aria-hidden="true" className="h-7 w-7" /></div>
                                )}
                                <span className="absolute left-1.5 top-1.5 rounded-full bg-white/90 px-1.5 py-0.5 text-[9px] font-black text-orange-700 shadow-sm">
                                  #{service.id}
                                </span>
                              </div>

                              <div className="min-w-0 flex-1">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="truncate text-sm font-black leading-5 text-slate-950">
                                      {translatedTourText(service.details?.authorTranslations,"title",service.title,i18n.language) || t("not_specified", { defaultValue: "Не указано" })}
                                    </div>
                                    <div className="mt-0.5 truncate text-[10px] font-black uppercase tracking-wide text-orange-600">
                                      {productLabel(service.category)}
                                    </div>
                                  </div>
                                  <span className={cx("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ring-1", getStatusTone(service.status))}>
                                    {getServiceStatusLabel(service.status || service.moderation_status || "draft", t)}
                                  </span>
                                </div>

                                <div className="mt-2 space-y-1 text-xs font-semibold text-slate-600">
                                  <div className="flex min-w-0 items-center gap-1.5"><MapPin aria-hidden="true" className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{route}</span></div>
                                  <div className="flex min-w-0 items-center gap-1.5"><CalendarDays aria-hidden="true" className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{dateText || "—"}</span></div>
                                  <div className="flex min-w-0 items-center gap-1.5"><BadgeDollarSign aria-hidden="true" className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{getServicePriceText(service)}</span></div>
                                </div>

                                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                  <span className={cx("rounded-full px-2 py-0.5 text-[10px] font-black ring-1", proofCount ? "bg-emerald-50 text-emerald-700 ring-emerald-100" : "bg-rose-50 text-rose-700 ring-rose-100")}>
                                    {proofCount ? t("refusal_editor_product.confirmationCount",{count:proofCount}) : t("service_form.proof_missing_short", { defaultValue: "No proof" })}
                                  </span>
                                  {isDeletedService(service) ? (
                                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-black text-slate-600 ring-1 ring-slate-200">
                                      {t("service_status.in_trash", { defaultValue: "В корзине" })}
                                    </span>
                                  ) : isArchivedService(service) ? (
                                    <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-black text-blue-700 ring-1 ring-blue-100">
                                      {getArchiveReasonLabel(service, t)}
                                    </span>
                                  ) : status === "pending" || String(service.moderation_status || "").toLowerCase() === "pending" ? (
                                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-black text-amber-700 ring-1 ring-amber-100">
                                      {t("service_status.pending", { defaultValue: "На модерации" })}
                                    </span>
                                  ) : status === "draft" ? (
                                    <span className="rounded-full bg-slate-50 px-2 py-0.5 text-[10px] font-black text-slate-600 ring-1 ring-slate-200">
                                      {t("service_status.draft", { defaultValue: "Черновик" })}
                                    </span>
                                  ) : status === "rejected" || String(service.moderation_status || "").toLowerCase() === "rejected" ? (
                                    <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-black text-rose-700 ring-1 ring-rose-100">
                                      {t("service_status.rejected", { defaultValue: "Отклонено" })}
                                    </span>
                                  ) : d.isActive === false ? (
                                    <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-black text-rose-700 ring-1 ring-rose-100">
                                      {t("inactive", { defaultValue: "Неактуально" })}
                                    </span>
                                  ) : status === "published" || status === "approved" ? (
                                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-black text-emerald-700 ring-1 ring-emerald-100">
                                      {t("is_active", { defaultValue: "Актуально" })}
                                    </span>
                                  ) : (
                                    <span className="rounded-full bg-slate-50 px-2 py-0.5 text-[10px] font-black text-slate-600 ring-1 ring-slate-200">
                                      {getServiceStatusLabel(service.status || service.moderation_status || "draft", t)}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </button>

                          {readOnly ? <p className="border-t px-3 py-2 text-xs text-slate-600">{legacyNotice}</p> : <>
                          {service.category === "author_tour" && getServiceStatus(service) === "draft" && <button type="button" onClick={()=>loadServiceToEdit(service)} className="w-full border-t border-slate-100 bg-orange-50 px-4 py-3 text-left text-sm font-bold text-[#FF5722]">{t('author_draft.continue')}</button>}
                          {service.rejected_reason && ["draft","rejected"].includes(getServiceStatus(service)) && <div className="border-t border-amber-200 bg-amber-50 p-3 text-sm"><strong>{t("provider_corrections.card_title")}</strong><p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words">{service.rejected_reason}</p><button type="button" onClick={()=>loadServiceToEdit(service)} className="mt-2 font-bold text-amber-900 underline">{t("provider_corrections.card_open")}</button></div>}
                          {isDeletedService(service) && (
                            <div className="border-t border-slate-100 bg-slate-50 px-3 py-2">
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={(e) => restoreServiceFromTrash(service, e)}
                                  className="rounded-2xl bg-emerald-600 px-3 py-2 text-xs font-black text-white shadow-sm transition hover:bg-emerald-700"
                                >
                                  {t("restore_service", { defaultValue: "Восстановить" })}
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => purgeServiceForever(service, e)}
                                  className="rounded-2xl bg-rose-600 px-3 py-2 text-xs font-black text-white shadow-sm transition hover:bg-rose-700"
                                >
                                  {t("service_action.purge", { defaultValue: "Навсегда" })}
                                </button>
                              </div>
                            </div>
                          )}

                          {!isDeletedService(service) && (canExtend || canUnpublish || canArchive || canRestoreActive || canWithdraw) && (
                            <div className="border-t border-slate-100 bg-white px-3 py-2">
                              <div className="grid grid-cols-2 gap-2">
                                {canRestoreActive && (
                                  <button
                                    type="button"
                                    onClick={(e) => performServiceAction(service, "restore_active", e)}
                                    className="rounded-2xl bg-emerald-600 px-3 py-2 text-xs font-black text-white shadow-sm transition hover:bg-emerald-700"
                                  >
                                    {t("service_action.restore_active", { defaultValue: "Вернуть" })}
                                  </button>
                                )}
                                {canExtend && (
                                  <button
                                    type="button"
                                    onClick={(e) => performServiceAction(service, "extend7", e)}
                                    className="rounded-2xl bg-orange-500 px-3 py-2 text-xs font-black text-white shadow-sm transition hover:bg-orange-600"
                                  >
                                    {t("service_action.extend7", { defaultValue: "+7 дней" })}
                                  </button>
                                )}
                                {canUnpublish && (
                                  <button
                                    type="button"
                                    onClick={(e) => performServiceAction(service, "unpublish", e)}
                                    className="rounded-2xl bg-slate-700 px-3 py-2 text-xs font-black text-white shadow-sm transition hover:bg-slate-800"
                                  >
                                    {t("service_lifecycle_product.unpublish")}
                                  </button>
                                )}
                                {canWithdraw && (
                                  <button type="button" className="min-h-11 rounded-lg border border-[#FFAD7A] px-3 font-bold text-[#8C2C15]" onClick={(event) => performServiceAction(service, "withdraw_review", event)}>
                                    {t("service_lifecycle_product.withdraw")}
                                  </button>
                                )}
                                {canArchive && (
                                  <button
                                    type="button"
                                    onClick={(e) => performServiceAction(service, "archive", e)}
                                    className="rounded-2xl bg-blue-600 px-3 py-2 text-xs font-black text-white shadow-sm transition hover:bg-blue-700"
                                  >
                                    {t("service_action.archive", { defaultValue: "В архив" })}
                                  </button>
                                )}
                              </div>
                            </div>
                          )}

                          {canSubmit && !isTrashOrArchive && (
                            <div className="border-t border-slate-100 bg-slate-50 px-3 py-2">
                              <button
                                type="button"
                                onClick={(e) => submitForModeration(service, e)}
                                disabled={!isSubmitReady}
                                className="w-full rounded-2xl bg-blue-600 px-3 py-2 text-xs font-black text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                                title={!isSubmitReady ? serviceSubmitIssues[0] : undefined}
                              >
                                {isSubmitReady
                                  ? t("moderation.send_to_review", { defaultValue: "На модерацию" })
                                  : t("service_form.fix_before_submit", { defaultValue: "Доработать" })}
                              </button>
                            </div>
                          )}
                          </>}
                        </article>
                      );
                    })}
                  </div>
                ))
              )}
            </div>

          </aside>
          )}

          {viewMode !== "manage" && (
          <section className="min-w-0 bg-slate-50/70 p-4 sm:p-5">
            {selectedService && category!=="author_tour" && <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="text-xl font-black tracking-[-0.03em] text-slate-950">
                  {selectedService
                    ? t("edit_service", { defaultValue: "Редактирование услуги" })
                    : t("provider_services_tab_create", { defaultValue: "Создать услугу" })}
                </div>
                <div className="mt-1 text-sm font-semibold text-slate-500">
                  {selectedService ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-orange-50 px-2 py-1 text-[11px] font-black text-orange-700 ring-1 ring-orange-100">
                        #{selectedService.id}
                      </span>

                      <span
                        className={cx(
                          "rounded-full px-2 py-1 text-[11px] font-black ring-1",
                          getStatusTone(selectedService.status)
                        )}
                      >
                        {getServiceStatusLabel(selectedService.status || selectedService.moderation_status || "draft", t)}
                      </span>

                      <span className="rounded-full bg-emerald-50 px-2 py-1 text-[11px] font-black text-emerald-700 ring-1 ring-emerald-100">
                        {fillEditorText(editorText(i18n.language).confirmationCount,{count:serviceHasProof({details})})}
                      </span>

                      <span className="font-bold text-slate-500">
                        {priceText || "—"}
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>}

            <div className={cx("mx-auto space-y-5", category === "author_tour" ? "w-full" : "max-w-[1180px]")}>
            <EditorRecoveryNotice recovery={providerRecovery}/>
            {Object.entries(providerErrors).length>0&&<div role="alert" className="mb-4 rounded-xl bg-rose-50 p-4 text-sm text-rose-800"><p className="font-bold">⚠️ Проверьте поля</p>{Object.entries(providerErrors).map(([field,error])=><button type="button" key={field} className="mt-2 block text-left underline" onClick={()=>goToProviderField(field)}>{error} →</button>)}</div>}
            {selectedService && <ProviderCorrectionPanel state={providerCorrection} dirty={providerCorrectionDirty} saving={saving} onSave={saveService} onNavigate={navigateCorrectionFields} onSubmit={correction=>submitForModeration(selectedService,null,correction)}/>}
            {selectedService && isPublishedService(selectedService) && <ProviderServiceRevision key={selectedService.id} serviceId={selectedService.id} refreshKey={revisionRefresh + (draftSavedAt?.getTime() || 0)} onRestore={proposed => loadServiceToEdit({ ...selectedService, ...proposed }, { stayOnPage: true })}/>}
            {selectedService && <CorrectionTimeline key={selectedService.id} api={api} url={`/api/providers/services/${selectedService.id}/correction-history`}/>}


            {selectedService && (
              <div className={cx("mb-5 overflow-hidden rounded-[1.75rem] border border-orange-100 bg-gradient-to-br from-orange-50 via-white to-slate-50 shadow-sm",category==="author_tour"&&"tc-identity")}>
                <div className="flex flex-col gap-4 p-4 md:flex-row md:items-center">
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-orange-100">
                    {images?.[0] ? <img src={images[0]} alt="" className="h-full w-full object-cover" /> : <ImageIcon aria-hidden="true" className="h-8 w-8 text-orange-500" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-black text-orange-700 ring-1 ring-orange-100">#{selectedService.id}</span>
                      <span className={cx("rounded-full px-2.5 py-1 text-[11px] font-black ring-1", getStatusTone(selectedService.status))}>{getServiceStatusLabel(selectedService.status || selectedService.moderation_status || "draft", t)}</span>
                      <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-black text-slate-600 ring-1 ring-slate-100">
                        {t(`category.${category}`, { defaultValue: category })}
                      </span>
                    </div>
                    <div className="mt-2 truncate text-lg font-black text-slate-950">
                      {title || t("edit_service", { defaultValue: "Редактирование услуги" })}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-3 text-xs font-bold text-slate-500">
                      <span className="inline-flex items-center gap-1"><MapPin aria-hidden="true" className="h-3.5 w-3.5" />{routeText}</span>
                      <span className="inline-flex items-center gap-1"><CalendarDays aria-hidden="true" className="h-3.5 w-3.5" />{dateRangeText || "—"}</span>
                      <span className="inline-flex items-center gap-1"><BadgeDollarSign aria-hidden="true" className="h-3.5 w-3.5" />{priceText || "—"}</span>
                      <span className="inline-flex items-center gap-1">{serviceHasProof({ details }) ? <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-emerald-600" /> : <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 text-amber-600" />}{t("service_form.proof_label", { defaultValue: "Подтверждение" })}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {!category && (
              <div className="mx-auto max-w-5xl">
                <div className="mb-4">
                  <div className="text-lg font-black text-slate-950">
                    {t("marketplace_create.choose_title", { defaultValue: "Что вы хотите предложить?" })}
                  </div>
                  <div className="mt-1 text-sm font-medium text-slate-500">
                    {t(`marketplace_create.role_hint.${profile?.type}`, {
                      defaultValue: t("marketplace_create.choose_hint", { defaultValue: "Выберите один тип. Набор полей настроится автоматически." }),
                    })}
                  </div>
                </div>
                <div className="space-y-5">
                  {categoryGroups.map((group) => (
                    <section key={group.id} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                      <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-3">
                        <h3 className="text-sm font-black text-slate-900">
                          {group.labels?.[i18n.language.slice(0,2)] || t(`provider_services.groups.${group.id}`, { defaultValue: group.label })}
                        </h3>
                        <span className="text-xs font-bold text-slate-400">{group.services.length}</span>
                      </div>
                      <div className="grid sm:grid-cols-2 lg:grid-cols-3">
                        {group.services.map((service, index) => {
                          const cat = service.id;
                          return (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => { setCategory(cat); setStep(1); setDetails({ ...DEFAULT_DETAILS }); }}
                              className={cx(
                                "group flex min-h-24 items-start gap-3 p-4 text-left transition hover:bg-orange-50/60",
                                index > 0 && "border-t border-slate-100",
                                "sm:[&:nth-child(2)]:border-t-0 sm:[&:nth-child(even)]:border-l",
                                "lg:[&:nth-child(3)]:border-t-0 lg:[&:nth-child(3n+1)]:border-l-0 lg:[&:nth-child(n+4)]:border-t lg:[&:not(:nth-child(3n+1))]:border-l"
                              )}
                            >
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 transition group-hover:bg-orange-100 group-hover:text-orange-600">
                                <Layers3 aria-hidden="true" className="h-5 w-5" />
                              </span>
                              <span className="min-w-0">
                                <span className="block text-sm font-black leading-5 text-slate-950">
                                  {productLabel(cat)}
                                </span>
                                <span className="mt-1 block text-xs font-medium leading-4 text-slate-500">
                                  {t("marketplace_create.card_hint", { defaultValue: "Открыть форму и назначить цену" })}
                                </span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              </div>
            )}

            {category && <ProviderCorrectionNote group="details"/>}
            {category==='author_tour'&&<div className="author-tour-tools"><AuthorTourTranslationEditor fields={authorTextFields} meta={details.authorTranslations} controller={tourTranslation}/>
            <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm"><span role="status" aria-live="polite">{t('author_translation.'+tourTranslation.status)}</span>{tourTranslation.status==='error'&&<button type="button" onClick={tourTranslation.retry} className="ml-3 font-bold text-[#FF5722]">{t('author_translation.retry')}</button>}</div>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4"><p className="text-sm text-slate-500"><span role="status" aria-live="polite">{t('author_draft.status.'+autoDraftStatus.status)}{draftSavedAt&&autoDraftStatus.status==='saved'?' · '+draftSavedAt.toLocaleTimeString(i18n.language==='uz'?'uz-UZ':i18n.language,{hour:'2-digit',minute:'2-digit'}):''}</span></p><button type="button" onClick={saveAuthorDraft} disabled={saving||!autoDraftStatus.canSave} className="rounded-lg bg-[#FF5722] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{saving?t('author_draft.saving'):t('author_draft.save')}</button></div></div>}
            {category && (
              <div id="provider-service-fields" className={cx("mx-auto mt-2 grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start", category === "author_tour" ? "author-tour-workspace w-full" : "max-w-5xl")}>
                <aside className="space-y-3 lg:sticky lg:top-5">
                  <div className="rounded-lg border border-slate-200 bg-white p-4">
                    <div className="text-[11px] font-black uppercase tracking-wide text-slate-400">{t("marketplace_form.service_type", { defaultValue: "Тип услуги" })}</div>
                    <div className="mt-2 text-sm font-black text-slate-950">{productLabel(category)}</div>
                    {!selectedService && <button type="button" onClick={() => { setCategory(""); setStep(1); }} className="mt-3 text-xs font-black text-orange-600 hover:text-orange-700">{t("marketplace_form.change_type", { defaultValue: "Изменить тип" })}</button>}
                  </div>

                  <ServiceOptions transport={hasVehicleOptions(category)} value={details.service_options} currency={details.currency||profile?.currency||'USD'} onChange={service_options=>patchDetails({service_options})}/>
                  {isExtended && (
                    <nav className="rounded-lg border border-slate-200 bg-white p-2" aria-label={t("marketplace_form.creation_steps", { defaultValue: "Шаги создания услуги" })}>
                      {steps.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          aria-current={step === item.id ? "step" : undefined}
                          onClick={() => setStep(item.id)}
                          className={cx("flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition", step === item.id ? "bg-slate-950 text-white" : "text-slate-600 hover:bg-slate-50")}
                        >
                          <span className={cx("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-black", step === item.id ? "bg-white text-slate-950" : "bg-slate-100 text-slate-500")}>{item.id}</span>
                          <span className="text-sm font-black">{item.label}</span>
                        </button>
                      ))}
                    </nav>
                  )}

                  {!isExtended && (
                    <div className="rounded-lg border border-slate-200 bg-white p-4 text-xs font-medium leading-5 text-slate-500">
                      {t("marketplace_form.sidebar_hint", { defaultValue: "Заполните данные, добавьте фотографии и сохраните услугу как черновик." })}
                    </div>
                  )}
                </aside>

                <div className="min-w-0">
                <div className="space-y-5">
                  {category === "author_tour" && <AuthorTourInlineWorkflow onProjectChange={setAuthorProgrammeProject} ref={authorWorkflowRef} onDraftChange={setPrivateDraft} localDraft={recoveredPrivate} key={selectedService?.id || 'new-author-tour'} step={step} service={selectedService} seed={{title,country:details.directionCountry||'',currency:details.currency||profile?.currency||'USD',pax:Number(details.maxPax||details.pax||14),days:normalizeAuthorProgramDays(details.programDays?.length?details.programDays:parseAuthorProgramDays(authorProgramText(details))).map(d=>({city:d.location||details.directionFrom||'',daytime:d.items.filter(Boolean).join('\n')||(d.services||[]).map(s=>s.label).join('\n'),evening:''})),images,included:normalizeAuthorTourDetailsForSave(details).includedText||'',excluded:normalizeAuthorTourDetailsForSave(details).notIncludedText||''}} cardDetails={{...normalizeAuthorTourDetailsForSave(details),authorRootDescription:description}} onCurrencyChange={currency=>patchDetails({currency})} onPaxChange={pax=>patchDetails({pax})} onProjectCreated={id=>patchDetails({authorProjectId:id})} onCardSaved={async id=>{refreshRevision(value=>value+1);const res=await api.get('/api/providers/services/'+id);const saved=res.data;if(!saved)throw new Error('Saved tour card could not be loaded');setServices(previous=>[saved,...previous.filter(s=>Number(s.id)!==Number(id))]);loadServiceToEdit(saved,{stayOnPage:true});setStep(4);navigate('/dashboard/services/marketplace?service='+id,{replace:true});}}/>}
                  {!isExtended ? (
                    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                      <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-orange-50 text-orange-600">
                          <Layers3 aria-hidden="true" className="h-5 w-5" />
                        </div>
                        <div>
                          <div className="text-base font-black text-slate-950">{t("marketplace_form.main_info", { defaultValue: "Основная информация" })}</div>
                          <div className="text-xs font-medium text-slate-500">{t("marketplace_form.main_info_hint", { defaultValue: "То, что клиент увидит в карточке услуги" })}</div>
                        </div>
                      </div>

                      <div className="grid gap-5 p-5 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                          <Field correctionGroup="details" label={t("title", { defaultValue: "Название услуги" })} hint={t("marketplace_form.title_hint", { defaultValue: "Короткое и конкретное: например, «Обзорная экскурсия по Самарканду»" })}>
                            <TextInput value={tourTranslation.text("title",title)} onChange={(e) => {tourTranslation.edit("title",e.target.value);setTitle(e.target.value);}} placeholder={t("marketplace_form.title_placeholder", { defaultValue: "Введите название" })} />
                          </Field>
                        </div>

                        <Field
                          label={t("marketplace_form.city", { defaultValue: "Город или регион" })}
                          hint={t("marketplace_form.city_hint", { defaultValue: "Выберите город из GeoNames или введите свой вариант" })}
                        >
                          <AsyncCreatableSelect
                            cacheOptions
                            defaultOptions={POPULAR_CITY_OPTIONS}
                            loadOptions={loadCityOptions}
                            value={details.location ? { value: details.location, label: details.location } : null}
                            onChange={selectCity}
                            onCreateOption={(value) => selectCity({ value, city: value })}
                            isClearable
                            formatCreateLabel={(value) => t("marketplace_form.use_city", { defaultValue: "Использовать «{{value}}»", value })}
                            noOptionsMessage={({ inputValue }) => inputValue.trim().length < 2
                              ? t("marketplace_form.city_type_more", { defaultValue: "Введите минимум 2 символа" })
                              : t("marketplace_form.city_not_found", { defaultValue: "Город не найден. Можно сохранить введённое название" })}
                            loadingMessage={() => t("marketplace_form.city_loading", { defaultValue: "Ищем города…" })}
                            placeholder={t("marketplace_form.city_placeholder", { defaultValue: "Выберите или начните вводить город" })}
                            styles={selectStyles}
                            components={{ DropdownIndicator: () => <MapPin aria-hidden="true" className="mr-3 h-4 w-4 text-slate-400" /> }}
                          />
                        </Field>

                        <Field label={t("marketplace_form.duration", { defaultValue: "Продолжительность" })}>
                          <div className="relative">
                            <Clock3 aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                            <TextInput className="pl-9" value={details.duration} onChange={(e) => patchDetails({ duration: e.target.value })} placeholder={t("marketplace_form.duration_placeholder", { defaultValue: "Например, 4 часа" })} />
                          </div>
                        </Field>

                        {(guideService || transportService) && (
                          <Field
                            label={transportService ? t("marketplace_form.pickup_point", { defaultValue: "Место подачи" }) : t("marketplace_form.meeting_point", { defaultValue: "Место встречи" })}
                            hint={t("marketplace_form.meeting_point_hint", { defaultValue: "Выберите вариант из списка или укажите точный адрес" })}
                          >
                            <OptionTextInput
                              listId="marketplace-meeting-point-options"
                              options={meetingPointOptions}
                              value={details.meetingPoint}
                              onChange={(e) => patchDetails({ meetingPoint: e.target.value })}
                              placeholder={t("marketplace_form.meeting_point_placeholder", { defaultValue: "Выберите место или начните вводить адрес" })}
                            />
                          </Field>
                        )}

                        {guideService && (
                          <Field
                            label={t("marketplace_form.languages", { defaultValue: "Языки проведения" })}
                            hint={t("marketplace_form.languages_hint", { defaultValue: "Выберите один или несколько языков. Языки профиля показаны первыми" })}
                          >
                            <Select
                              isMulti
                              closeMenuOnSelect={false}
                              options={languageOptions}
                              value={languageOptions.filter((option) => normalizeLanguageCodes(details).includes(option.value))}
                              onChange={selectGuideLanguages}
                              placeholder={t("marketplace_form.languages_placeholder", { defaultValue: "Выберите или найдите язык" })}
                              noOptionsMessage={() => t("marketplace_form.languages_not_found", { defaultValue: "Язык не найден" })}
                              styles={selectStyles}
                              components={{ DropdownIndicator: () => <Languages aria-hidden="true" className="mr-3 h-4 w-4 text-slate-400" /> }}
                            />
                          </Field>
                        )}

                        <Field label={transportService ? t("marketplace_form.seats", { defaultValue: "Количество мест" }) : t("marketplace_form.max_guests", { defaultValue: "Максимум гостей" })}>
                          <div className="relative">
                            <Users aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                            <TextInput className="pl-9" type="number" min="1" value={details.maxPax} onChange={(e) => patchDetails({ maxPax: e.target.value })} placeholder={t("marketplace_form.guests_placeholder", { defaultValue: "Например, 8" })} />
                          </div>
                        </Field>

                        <Field correctionGroup="price" label={`${hotelService ? t("service_lifecycle_product.room_price") : t("marketplace_form.price", { defaultValue: "Цена за услугу" })}${profile?.currency ? `, ${profile.currency}` : ""}`} hint={t("marketplace_form.price_hint", { defaultValue: "Итоговая стоимость, которую увидит клиент" })}>
                          <div className="relative">
                            <BadgeDollarSign aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                            <TextInput className="pl-9" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="0" />
                          </div>
                        </Field>

                        <div className="sm:col-span-2">
                          <Field correctionGroup="details" label={t("description", { defaultValue: "Описание" })} hint={t("marketplace_form.description_hint", { defaultValue: "Расскажите о маршруте, программе и важных условиях" })}>
                            <TextArea value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t("marketplace_form.description_placeholder", { defaultValue: "Что входит в услугу и как она проходит" })} />
                          </Field>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      {step === 1 && (
                        <div className="rounded-[1.5rem] border border-slate-200 bg-white p-4 shadow-sm">
                          <div className="mb-4">
                            <div className="text-lg font-black text-slate-950">{t("service_form.step_main", { defaultValue: "Основное" })}</div>
                            <div className="text-sm font-medium text-slate-500">
                              {category === "refused_hotel"
                                ? t("service_form.step_main_hotel_hint", { defaultValue: "Для отеля показываем только направление, город, отель и даты проживания." })
                                : isEventTicketCategory(category)
                                  ? category === "refused_ticket" ? t("ground_ticket.step_main_event_hint") : t("service_form.step_main_event_hint", { defaultValue: "Для мероприятия показываем событие, город/локацию и дату." })
                                  : category === "refused_flight"
                                    ? t("service_form.step_main_flight_hint", { defaultValue: "Для авиабилета показываем маршрут и даты рейса." })
                                    : t("service_form.step_main_hint", { defaultValue: "Название, направление и даты" })}
                            </div>
                          </div>
                          <div className="grid gap-4 sm:grid-cols-2">
                            <div className="sm:col-span-2">
                              <Field
                                label={t("title", { defaultValue: "Название" })}
                                hint={t("service_form.hint_title", { defaultValue: "Коротко и понятно: например, «Отказной тур в Нячанг» или «Билет на концерт Coldplay»." })}
                              >
                                <TextInput
                                  value={tourTranslation.text("title",title)}
                                  onChange={(e) => {tourTranslation.edit("title",e.target.value);setTitle(e.target.value);}}
                                  placeholder={
                                    category === "author_tour"
                                      ? t("service_form.ph_title_author", { defaultValue: "Например: Авторский тур по Самарканду и горам" })
                                      : category === "refused_hotel"
                                      ? t("service_form.ph_title_hotel", { defaultValue: "Например: Отказной отель в Шарм-эль-Шейхе" })
                                      : category === "refused_flight"
                                        ? t("service_form.ph_title_flight", { defaultValue: "Например: Отказной авиабилет Ташкент → Дубай" })
                                        : isEventTicketCategory(category)
                                          ? category === "refused_ticket" ? t("ground_ticket.ph_title_event") : t("service_form.ph_title_event", { defaultValue: "Например: Отказной билет на концерт" })
                                          : t("service_form.ph_title", { defaultValue: "Например: Отказной тур в Нячанг" })
                                  }
                                />
                                <div className="mt-2 flex flex-wrap gap-2">
                                  <button type="button" onClick={applyAutoTitle} className="rounded-xl bg-slate-950 px-3 py-2 text-xs font-black text-white transition hover:bg-slate-800">
                                    {t("service_form.auto_title", { defaultValue: "Сформировать название" })}
                                  </button>
                                  <button type="button" onClick={applyAutoDescription} className="rounded-xl bg-orange-50 px-3 py-2 text-xs font-black text-orange-700 ring-1 ring-orange-100 transition hover:bg-orange-100">
                                    {t("service_form.auto_description", { defaultValue: "Сформировать описание" })}
                                  </button>
                                </div>
                              </Field>
                            </div>
                            {category.startsWith("refused_") && (
                              <div className="min-w-0 sm:col-span-2">
                                <Field label={t("refused_additional_contact.label")} hint={t("refused_additional_contact.hint")}>
                                  <TextArea
                                    value={details.additionalContact || ""}
                                    onChange={(event) => patchDetails({ additionalContact: event.target.value })}
                                    rows={2}
                                    maxLength={500}
                                  />
                                </Field>
                              </div>
                            )}

                            {category === "refused_hotel" && (
                              <>
                                <Field correctionGroup="details" label={t("direction_country", { defaultValue: "Страна" })} hint={t("service_form.hint_country_hotel", { defaultValue: "Страна, где находится отель." })}>
                                  <OptionTextInput listId="svc-destination-country-options" options={SERVICE_FIELD_OPTIONS.destinationCountry} value={tourTranslation.text("detail.directionCountry",details.directionCountry)} onChange={(e) => {tourTranslation.edit("detail.directionCountry",e.target.value);patchDetails({ directionCountry: e.target.value });}} placeholder={t("service_form.ph_country", { defaultValue: "Например: Египет" })} />
                                </Field>
                                <Field label={t("city", { defaultValue: "Город / курорт" })} hint={t("service_form.hint_city_hotel", { defaultValue: "Город или курорт отеля." })}>
                                  <TextInput value={tourTranslation.text("detail.directionTo",details.directionTo)} onChange={(e) => {tourTranslation.edit("detail.directionTo",e.target.value);patchDetails({ directionTo: e.target.value });}} placeholder={t("service_form.ph_city_hotel", { defaultValue: "Например: Шарм-эль-Шейх" })} />
                                </Field>
                                <Field correctionGroup="dates" label={t("check_in", { defaultValue: "Дата заезда" })}>
                                  <TextInput data-provider-field="startDate" type="date" value={details.startDate} onChange={(e) => patchDetails({ startDate: e.target.value })} />
                                </Field>
                                <Field correctionGroup="dates" label={t("check_out", { defaultValue: "Дата выезда" })}>
                                  <TextInput data-provider-field="endDate" type="date" value={details.endDate} onChange={(e) => patchDetails({ endDate: e.target.value })} />
                                </Field>
                              </>
                            )}

                            {isEventTicketCategory(category) && (
                              <>
                                <Field label={category === "refused_ticket" ? t("ground_ticket.event_name") : t("event_name", { defaultValue: "Название события" })} hint={category === "refused_ticket" ? t("ground_ticket.hint_event_name") : t("service_form.hint_event_name", { defaultValue: "Концерт, матч, выставка или другое мероприятие." })}>
                                  <TextInput value={details.eventName} onChange={(e) => patchDetails({ eventName: e.target.value })} placeholder={category === "refused_ticket" ? t("ground_ticket.ph_event_name") : t("service_form.ph_event_name", { defaultValue: "Например: Coldplay Live" })} />
                                </Field>
                                <Field label={category === "refused_ticket" ? t("ground_ticket.event_category") : t("event_category", { defaultValue: "Тип события" })}>
                                  <TextInput value={details.eventCategory} onChange={(e) => patchDetails({ eventCategory: e.target.value })} placeholder={category === "refused_ticket" ? t("ground_ticket.ph_event_category") : t("service_form.ph_event_category", { defaultValue: "Концерт / спорт / театр" })} />
                                </Field>
                                <Field correctionGroup="dates" label={category === "refused_ticket" ? t("ground_ticket.event_date") : t("event_date", { defaultValue: "Дата события" })}>
                                  <TextInput data-provider-field="startDate" type="date" value={details.startDate} onChange={(e) => patchDetails({ startDate: e.target.value })} />
                                </Field>
                                <Field label={t("location", { defaultValue: "Локация" })} hint={category === "refused_ticket" ? t("ground_ticket.hint_event_location") : t("service_form.hint_event_location", { defaultValue: "Город, площадка или зал." })}>
                                  <TextInput value={details.location} onChange={(e) => patchDetails({ location: e.target.value })} placeholder={category === "refused_ticket" ? t("ground_ticket.ph_event_location") : t("service_form.ph_event_location", { defaultValue: "Например: Dubai Arena" })} />
                                </Field>
                              </>
                            )}

                            <div className="sm:col-span-2"><CompanionEditor category={category} value={details.companion} onChange={companion => patchDetails({ companion })} /><div className="mt-3"><CompanionSummary category={category} value={details.companion} /></div></div>


                            {category === "refused_flight" && (
                              <>
                                <Field correctionGroup="details" label={t("direction_from", { defaultValue: "Город вылета" })} hint={t("service_form.hint_from_flight", { defaultValue: "Откуда вылетает пассажир." })}>
                                  <OptionTextInput listId="svc-departure-city-options" options={SERVICE_FIELD_OPTIONS.departureCity} value={tourTranslation.text("detail.directionFrom",details.directionFrom)} onChange={(e) => {tourTranslation.edit("detail.directionFrom",e.target.value);patchDetails({ directionFrom: e.target.value });}} placeholder={t("service_form.ph_from", { defaultValue: "Например: Ташкент" })} />
                                </Field>
                                <Field correctionGroup="details" label={t("direction_to", { defaultValue: "Город прибытия" })} hint={t("service_form.hint_to_flight", { defaultValue: "Куда прилетает пассажир." })}>
                                  <TextInput value={tourTranslation.text("detail.directionTo",details.directionTo)} onChange={(e) => {tourTranslation.edit("detail.directionTo",e.target.value);patchDetails({ directionTo: e.target.value });}} placeholder={t("service_form.ph_to", { defaultValue: "Например: Дубай" })} />
                                </Field>
                                <Field correctionGroup="dates" label={t("departure_date", { defaultValue: "Дата вылета" })}>
                                  <TextInput type="date" value={details.startDate || details.startFlightDate || ""} onChange={(e) => patchDetails({ startDate: e.target.value, startFlightDate: e.target.value })} />
                                </Field>
                                <Field correctionGroup="dates" label={t("return_date", { defaultValue: "Дата обратно" })} hint={t("service_form.hint_return_optional", { defaultValue: "Заполните только если билет туда-обратно." })}>
                                  <TextInput type="date" value={details.returnDate || details.endDate || ""} onChange={(e) => patchDetails({ returnDate: e.target.value, endDate: e.target.value })} />
                                </Field>
                              </>
                            )}

                            {category === "refused_tour" && (
                              <>
                                <Field correctionGroup="details" label={t("direction_country", { defaultValue: "Страна назначения" })} hint={t("service_form.hint_country", { defaultValue: "Страна отдыха или назначения." })}>
                                  <OptionTextInput listId="svc-destination-country-options" options={SERVICE_FIELD_OPTIONS.destinationCountry} value={tourTranslation.text("detail.directionCountry",details.directionCountry)} onChange={(e) => {tourTranslation.edit("detail.directionCountry",e.target.value);patchDetails({ directionCountry: e.target.value });}} placeholder={t("service_form.ph_country", { defaultValue: "Например: Вьетнам" })} />
                                </Field>
                                <Field correctionGroup="details" label={t("direction_from", { defaultValue: "Город вылета" })} hint={t("service_form.hint_from", { defaultValue: "Откуда начинается поездка." })}>
                                  <OptionTextInput listId="svc-departure-city-options" options={SERVICE_FIELD_OPTIONS.departureCity} value={tourTranslation.text("detail.directionFrom",details.directionFrom)} onChange={(e) => {tourTranslation.edit("detail.directionFrom",e.target.value);patchDetails({ directionFrom: e.target.value });}} placeholder={t("service_form.ph_from", { defaultValue: "Например: Ташкент" })} />
                                </Field>
                                <Field correctionGroup="details" label={t("direction_to", { defaultValue: "Город прибытия" })} hint={t("service_form.hint_to", { defaultValue: "Куда прилетает турист." })}>
                                  <TextInput value={tourTranslation.text("detail.directionTo",details.directionTo)} onChange={(e) => {tourTranslation.edit("detail.directionTo",e.target.value);patchDetails({ directionTo: e.target.value });}} placeholder={t("service_form.ph_to", { defaultValue: "Например: Нячанг" })} />
                                </Field>
                                <Field correctionGroup="dates" label={t("start_date", { defaultValue: "Дата начала" })}>
                                  <TextInput data-provider-field="startDate" type="date" value={details.startDate} onChange={(e) => patchDetails({ startDate: e.target.value, startFlightDate: e.target.value })} />
                                </Field>
                                <Field correctionGroup="dates" label={t("end_date", { defaultValue: "Дата окончания" })}>
                                  <TextInput data-provider-field="endDate" type="date" value={details.endDate} onChange={(e) => patchDetails({ endDate: e.target.value, endFlightDate: e.target.value })} />
                                </Field>
                              </>
                            )}

                            {category === "author_tour" && (
                              <>
                                <Field correctionGroup="details" label={t("direction_country", { defaultValue: "Страна / направление" })} hint={t("service_form.hint_author_country", { defaultValue: "Куда проходит авторский тур." })}>
                                  <TextInput value={tourTranslation.text("detail.directionCountry",details.directionCountry)} onChange={(e) => {tourTranslation.edit("detail.directionCountry",e.target.value);patchDetails({ directionCountry: e.target.value });}} placeholder={t("service_form.ph_country", { defaultValue: "Например: Узбекистан" })} />
                                </Field>
                                <Field correctionGroup="details" label={t("direction_from", { defaultValue: "Город старта" })}>
                                  <TextInput value={tourTranslation.text("detail.directionFrom",details.directionFrom)} onChange={(e) => {tourTranslation.edit("detail.directionFrom",e.target.value);patchDetails({ directionFrom: e.target.value });}} placeholder={t("service_form.ph_author_from", { defaultValue: "Например: Самарканд" })} />
                                </Field>
                                <Field correctionGroup="details" label={t("direction_to", { defaultValue: "Город финиша" })}>
                                  <TextInput value={tourTranslation.text("detail.directionTo",details.directionTo)} onChange={(e) => {tourTranslation.edit("detail.directionTo",e.target.value);patchDetails({ directionTo: e.target.value });}} placeholder={t("service_form.ph_author_to", { defaultValue: "Например: Бухара" })} />
                                </Field>
                                <Field correctionGroup="dates" label={t("start_date", { defaultValue: "Дата начала" })}>
                                  <TextInput data-provider-field="startDate" type="date" value={details.startDate} disabled={!!details.flexibleDates} onChange={(e) => patchAuthorDate("startDate", e.target.value)} />
                                </Field>
                                <Field correctionGroup="dates" label={t("end_date", { defaultValue: "Дата окончания" })}>
                                  <TextInput data-provider-field="endDate" type="date" value={details.endDate} disabled={!!details.flexibleDates} onChange={(e) => patchAuthorDate("endDate", e.target.value)} />
                                </Field>
                                <div className="flex items-end">
                                  <label className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm font-bold text-slate-700">
                                    <input type="checkbox" checked={!!details.flexibleDates} onChange={(e) => patchDetails({ flexibleDates: e.target.checked, startDate: e.target.checked ? "" : details.startDate, endDate: e.target.checked ? "" : details.endDate, duration: e.target.checked ? "" : calcAuthorDurationFromDates(details.startDate, details.endDate) })} />
                                    {t("service_form.flexible_dates", { defaultValue: "Даты по запросу" })}
                                  </label>
                                </div>
                              </>
                            )}

                            {category === "visa_support" && (
                              <>
                                <Field label={t("visa_country", { defaultValue: "Страна визы" })}>
                                  <TextInput value={details.visaCountry} onChange={(e) => patchDetails({ visaCountry: e.target.value })} placeholder={t("service_form.ph_visa_country", { defaultValue: "Например: ОАЭ" })} />
                                </Field>
                                <div className="sm:col-span-2">
                                  <Field correctionGroup="details" label={t("description", { defaultValue: "Описание" })}>
                                    <TextArea value={tourTranslation.text("detail.description",details.description)} onChange={(e) => {tourTranslation.edit("detail.description",e.target.value);patchDetails({ description: e.target.value });}} />
                                  </Field>
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      )}

                      {step === 2 && (
                        <div className="rounded-[1.5rem] border border-slate-200 bg-white p-4 shadow-sm">
                          <div className="mb-4">
                            <div className="text-lg font-black text-slate-950">{t("service_form.step_details", { defaultValue: "Детали" })}</div>
                            <div className="text-sm font-medium text-slate-500">
                              {category === "refused_hotel"
                                ? t("service_form.step_details_hotel_hint", { defaultValue: "Номер, размещение, питание и условия отеля." })
                                : isEventTicketCategory(category)
                                  ? category === "refused_ticket" ? t("ground_ticket.step_details_event_hint") : t("service_form.step_details_event_hint", { defaultValue: "Категория билета, сектор, ряд, место и важные условия." })
                                  : category === "refused_flight"
                                    ? t("service_form.step_details_flight_hint", { defaultValue: "Тип рейса, детали рейса и багаж." })
                                    : t("service_form.step_details_hint", { defaultValue: "Отель, рейс, размещение" })}
                            </div>
                          </div>
                          <div className="grid gap-4 sm:grid-cols-2">
                            {category === "refused_tour" && (
                              <>
                                <Field correctionGroup="hotel" label={t("hotel", { defaultValue: "Отель" })} hint={t("service_form.hint_hotel", { defaultValue: "Название отеля так, как его увидит клиент." })}>
                                  <TextInput value={details.hotel} onChange={(e) => patchDetails({ hotel: e.target.value })} placeholder={t("service_form.ph_hotel", { defaultValue: "Например: Rixos Radamis Sharm El Sheikh 5*" })} />
                                </Field>
                                <Field correctionGroup="hotel" label={t("accommodation_category", { defaultValue: "Категория размещения" })} hint={t("service_form.hint_room", { defaultValue: "Категория номера или комнаты." })}>
                                  <OptionTextInput listId="svc-room-category-options" options={SERVICE_FIELD_OPTIONS.roomCategory} value={details.accommodationCategory} onChange={(e) => patchDetails({ accommodationCategory: e.target.value })} placeholder={t("service_form.ph_room", { defaultValue: "Например: Deluxe Sea View" })} />
                                </Field>
                                <Field correctionGroup="hotel" label={t("accommodation", { defaultValue: "Размещение" })} hint={t("service_form.hint_accommodation", { defaultValue: "Состав туристов: взрослые, дети, младенцы." })}>
                                  <OptionTextInput listId="svc-accommodation-options" options={SERVICE_FIELD_OPTIONS.accommodation} value={details.accommodation} onChange={(e) => patchDetails({ accommodation: e.target.value })} placeholder={t("service_form.ph_accommodation", { defaultValue: "Например: DBL или 2ADL+1CHD" })} />
                                </Field>
                                <Field label={t("food", { defaultValue: "Питание" })} hint={t("service_form.hint_food", { defaultValue: "Выберите тип питания из ваучера или заявки." })}>
                                  <OptionTextInput listId="svc-meal-options" options={SERVICE_FIELD_OPTIONS.meal} value={details.food} onChange={(e) => patchDetails({ food: e.target.value })} placeholder={t("food_options.select", { defaultValue: "RO / BB / HB / AI или свой вариант" })} />
                                </Field>
                              </>
                            )}

                            {category === "author_tour" && (
                              <>
                                <Field label={t("service_form.author_duration", { defaultValue: "Длительность" })} hint={t("service_form.hint_author_duration_auto", { defaultValue: "Считается автоматически по датам. Если даты по запросу — можно оставить пустым." })}>
                                  <TextInput value={normalizeAuthorTourDetailsForSave(details).duration} readOnly placeholder={t("service_form.ph_author_duration_auto", { defaultValue: "Автоматически после выбора дат" })} className="bg-slate-50 text-slate-500" />
                                </Field>
                                <Field label={t("service_form.author_format", { defaultValue: "Формат тура" })}>
                                  <SelectInput value={details.tourFormat || "group"} onChange={(e) => patchDetails({ tourFormat: e.target.value })}>
                                    <option value="group">{t("service_form.author_format_group", { defaultValue: "Групповой" })}</option>
                                    <option value="private">{t("service_form.author_format_private", { defaultValue: "Индивидуальный" })}</option>
                                    <option value="custom">{t("service_form.author_format_custom", { defaultValue: "Под запрос" })}</option>
                                  </SelectInput>
                                </Field>
                                <Field label={t("service_form.author_min_pax", { defaultValue: "Мин. человек" })}>
                                  <TextInput value={details.minPax} onChange={(e) => patchDetails({ minPax: e.target.value })} placeholder="2" />
                                </Field>
                                <Field label={t("service_form.author_max_pax", { defaultValue: "Макс. человек" })}>
                                  <TextInput value={details.maxPax} onChange={(e) => patchDetails({ maxPax: e.target.value, pax: Number(e.target.value) })} placeholder="14" />
                                </Field>
                                <Field label={t("service_form.guide_language", { defaultValue: "Язык гида" })}>
                                  <TextInput value={tourTranslation.text("detail.guideLanguage",details.guideLanguage)} onChange={(e) => {tourTranslation.edit("detail.guideLanguage",e.target.value);patchDetails({ guideLanguage: e.target.value });}} placeholder={t("service_form.ph_guide_language", { defaultValue: "Русский / английский / узбекский" })} />
                                </Field>
                                <Field label={t("service_form.meeting_point", { defaultValue: "Место встречи" })}>
                                  <TextInput value={tourTranslation.text("detail.meetingPoint",details.meetingPoint)} onChange={(e) => {tourTranslation.edit("detail.meetingPoint",e.target.value);patchDetails({ meetingPoint: e.target.value });}} placeholder={t("service_form.ph_meeting_point", { defaultValue: "Отель / аэропорт / центр города" })} />
                                </Field>
                                <div className="sm:col-span-2">
                                  <div className="mb-1.5 block text-xs font-black uppercase tracking-wide text-slate-500">
                                    {t("service_form.author_program", { defaultValue: "Программа тура" })}
                                  </div>
                                  <AuthorProgramDaysEditor
                                    serviceContext={{projectId:details.authorProjectId,project:authorProgrammeProject&&Number(authorProgrammeProject.marketplace_service_id)===Number(selectedService?.id)?authorProgrammeProject:null,title,pax:Number(details.maxPax||details.pax||14),currency:details.currency||profile?.currency||'USD',country:details.directionCountry||'',details}}
                                    value={details.programDays?.length ? details.programDays : parseAuthorProgramDays(authorProgramText(details))}
                                    activeIndex={authorProgramDayIndex}
                                    setActiveIndex={setAuthorProgramDayIndex}
                                    textFor={tourTranslation.text}
                                    onTextEdit={tourTranslation.edit}
                                    onChange={patchAuthorProgramDays}
                                    t={t}
                                  />
                                </div>
                                {getAuthorProgramValidationIssues(details).length ? (
                                  <div className="sm:col-span-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold leading-6 text-amber-900">
                                    <div className="mb-1 text-xs font-black uppercase tracking-wide text-amber-700">
                                      {t("service_form.author_program_checks", { defaultValue: "Проверьте связь с программой" })}
                                    </div>
                                    {getAuthorProgramValidationIssues(details).map((issue) => (
                                      <div key={issue}>• {issue}</div>
                                    ))}
                                  </div>
                                ) : null}
                                <div className="sm:col-span-2">
                                  <Field label={t("service_form.cancellation_policy", { defaultValue: "Условия отмены / важные условия" })}>
                                    <TextArea value={tourTranslation.text("detail.cancellationPolicy",details.cancellationPolicy)} onChange={(e) => {tourTranslation.edit("detail.cancellationPolicy",e.target.value);patchDetails({ cancellationPolicy: e.target.value });}} />
                                  </Field>
                                  <Toggle checked={details.changeable} onChange={v=>patchDetails({changeable:v})} label={t("changeable",{defaultValue:"Можно вносить изменения"})}/>
                                </div>
                              </>
                            )}

                            {category === "refused_hotel" && (
                              <>
                                <Field correctionGroup="hotel" label={t("hotel", { defaultValue: "Отель" })} hint={t("service_form.hint_hotel", { defaultValue: "Название отеля так, как его увидит клиент." })}>
                                  <TextInput value={details.hotel} onChange={(e) => patchDetails({ hotel: e.target.value })} placeholder={t("service_form.ph_hotel", { defaultValue: "Например: Rixos Radamis Sharm El Sheikh 5*" })} />
                                </Field>
                                <Field label={t("room_category", { defaultValue: "Категория номера" })}>
                                  <OptionTextInput listId="svc-room-category-options" options={SERVICE_FIELD_OPTIONS.roomCategory} value={details.accommodationCategory} onChange={(e) => patchDetails({ accommodationCategory: e.target.value })} placeholder={t("service_form.ph_room", { defaultValue: "Например: Deluxe Sea View" })} />
                                </Field>
                                <Field correctionGroup="hotel" label={t("accommodation", { defaultValue: "Размещение" })}>
                                  <OptionTextInput listId="svc-accommodation-options" options={SERVICE_FIELD_OPTIONS.accommodation} value={details.accommodation} onChange={(e) => patchDetails({ accommodation: e.target.value })} placeholder={t("service_form.ph_accommodation", { defaultValue: "Например: DBL / 2ADL" })} />
                                </Field>
                                <Field label={t("food", { defaultValue: "Питание" })}>
                                  <OptionTextInput listId="svc-meal-options" options={SERVICE_FIELD_OPTIONS.meal} value={details.food} onChange={(e) => patchDetails({ food: e.target.value })} placeholder={t("food_options.select", { defaultValue: "RO / BB / HB / AI или свой вариант" })} />
                                </Field>
                              </>
                            )}

                            {category === "refused_flight" && (
                              <>
                                <Field label={t("flight_type", { defaultValue: "Тип рейса" })}>
                                  <SelectInput value={details.flightType} onChange={(e) => {
                                    const nextType = e.target.value;
                                    patchDetails({
                                      flightType: nextType,
                                      oneWay: nextType !== "round_trip",
                                      returnDate: nextType === "round_trip" ? details.returnDate : "",
                                      endDate: nextType === "round_trip" ? details.endDate : "",
                                      returnFlightDate: nextType === "round_trip" ? details.returnFlightDate : "",
                                      endFlightDate: nextType === "round_trip" ? details.endFlightDate : "",
                                    });
                                  }}>
                                    <option value="one_way">{t("one_way", { defaultValue: "В одну сторону" })}</option>
                                    <option value="round_trip">{t("round_trip", { defaultValue: "Туда-обратно" })}</option>
                                  </SelectInput>
                                </Field>
                                <Field label={t("baggage", { defaultValue: "Багаж" })} hint={t("service_form.hint_baggage", { defaultValue: "Например: 23 кг + ручная кладь 8 кг, только ручная кладь или без багажа." })}>
                                  <TextInput value={details.baggage || ""} onChange={(e) => patchDetails({ baggage: e.target.value })} placeholder={t("service_form.ph_baggage", { defaultValue: "23KG + 8KG" })} />
                                </Field>
                                <Field label={t("seats_count", { defaultValue: "Количество мест" })} hint={t("service_form.hint_flight_seats", { defaultValue: "Сколько авиабилетов осталось у поставщика." })}>
                                  <TextInput type="number" min="1" value={details.seats || details.quantity || ""} onChange={(e) => patchDetails({ seats: e.target.value, quantity: e.target.value })} placeholder="1" />
                                </Field>
                              </>
                            )}

                            {isEventTicketCategory(category) && (
                              <>
                                <Field label={t("ticketDetails", { defaultValue: "Детали билета" })} hint={category === "refused_ticket" ? t("ground_ticket.hint_ticket_details") : t("service_form.hint_ticket_details", { defaultValue: "Сектор, ряд, место, категория, количество билетов." })}>
                                  <TextArea value={details.ticketDetails} onChange={(e) => patchDetails({ ticketDetails: e.target.value })} placeholder={category === "refused_ticket" ? t("ground_ticket.ph_ticket_details") : t("service_form.ph_ticket_details", { defaultValue: "Например: Sector A, Row 5, Seat 12–13, 2 tickets" })} />
                                </Field>
                                <Field label={t("tickets_count", { defaultValue: "Количество билетов" })} hint={t("service_form.hint_ticket_quantity", { defaultValue: "Сколько билетов можно продать клиенту." })}>
                                  <TextInput type="number" min="1" value={details.quantity || details.seats || ""} onChange={(e) => patchDetails({ quantity: e.target.value, seats: e.target.value })} placeholder="2" />
                                </Field>
                              </>
                            )}

                            {["refused_tour", "refused_flight"].includes(category) && (
                              <div className="sm:col-span-2">
                                <Field
                                  label={t("flight_details", { defaultValue: "Детали рейса" })}
                                  hint={t("service_form.flight_details_format_hint", {
                                    defaultValue:
                                      "Строгий формат: 15MAY HH-9911 TASDXB 18:00 21:00 / 22MAY HH-9912 DXBTAS 22:00 05:00 / 23KG/8KG",
                                  })}
                                >
                                  <TextArea
                                    value={details.flightDetails}
                                    onChange={(e) => patchDetails({ flightDetails: e.target.value.toUpperCase() })}
                                    placeholder={FLIGHT_DETAILS_EXAMPLE}
                                    className="min-h-[132px] font-mono text-[13px] leading-6"
                                  />
                                </Field>
                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                  <button type="button" onClick={() => patchDetails({ flightDetails: FLIGHT_DETAILS_EXAMPLE })} className="rounded-xl bg-slate-950 px-3 py-2 text-xs font-black text-white transition hover:bg-slate-800">
                                    {t("service_form.insert_flight_example", { defaultValue: "Вставить пример формата" })}
                                  </button>
                                  <span className="text-xs font-semibold text-slate-500">
                                    {t("service_form.flight_details_required", { defaultValue: "Это поле обязательно для отказного тура и авиабилета." })}
                                  </span>
                                </div>
                              </div>
                            )}

                            {category === "visa_support" && (
                              <>
                                <Field label={t("visa_country", { defaultValue: "Страна визы" })}><TextInput value={details.visaCountry} onChange={(e) => patchDetails({ visaCountry: e.target.value })} /></Field>
                                <div className="sm:col-span-2"><Field correctionGroup="details" label={t("description", { defaultValue: "Описание" })}><TextArea value={tourTranslation.text("detail.description",details.description)} onChange={(e) => {tourTranslation.edit("detail.description",e.target.value);patchDetails({ description: e.target.value });}} /></Field></div>
                              </>
                            )}
                          </div>
                        </div>
                      )}

                      {step === 3 && (
                        <div className="space-y-4">
                          <div className="rounded-[1.5rem] border border-slate-200 bg-white p-4 shadow-sm">
                            <div className="mb-4">
                              <div className="text-lg font-black text-slate-950">{t("service_form.step_value", { defaultValue: "Ценность" })}</div>
                              <div className="text-sm font-medium text-slate-500">{t("service_form.step_value_hint", { defaultValue: "Что включено и proof" })}</div>
                            </div>
                            {category === "author_tour" ? <div className="grid gap-3 sm:grid-cols-2">
                                <AuthorTourIncludedBuilder
                                  values={details.included}
                                  otherValue={tourTranslation.text("detail.includedOtherText",getAuthorOtherChecklistText())}
                                  searchValue={authorInclusionSearch}
                                  onSearchChange={setAuthorInclusionSearch}
                                  onToggle={patchAuthorChecklist}
                                  onApplyTemplate={applyAuthorTemplate}
                                  onOtherChange={text=>{tourTranslation.edit("detail.includedOtherText",text);patchAuthorChecklistOther(text);}}
                                  t={t}
                                />
                            </div> : (
                            <div className="grid gap-3 sm:grid-cols-2">
                              <Field label={t("transfer", { defaultValue: "Трансфер" })}>
                                <OptionTextInput listId="svc-transfer-options" options={transferOptions} value={details.transfer} onChange={(e) => patchDetails({ transfer: e.target.value })} placeholder={t("food_options.select", { defaultValue: "individual / group / none или свой вариант" })} />
                              </Field>
                              <Toggle checked={details.visaIncluded} onChange={(v) => patchDetails({ visaIncluded: v })} label={t("visa_included", { defaultValue: "Виза включена" })} />
                              <Toggle checked={details.insuranceIncluded} onChange={(v) => patchDetails({ insuranceIncluded: v })} label={t("insurance_included", { defaultValue: "Страховка включена" })} />
                              <Toggle checked={details.earlyCheckIn} onChange={(v) => patchDetails({ earlyCheckIn: v })} label={t("early_check_in", { defaultValue: "Раннее заселение" })} />
                              <Toggle checked={details.arrivalFastTrack} onChange={(v) => patchDetails({ arrivalFastTrack: v })} label={t("arrival_fast_track", { defaultValue: "Arrival Fast Track" })} />
                              <Toggle checked={details.changeable} onChange={(v) => patchDetails({ changeable: v })} label={t("changeable", { defaultValue: "Можно вносить изменения" })} />
                            </div>
                            )}
                          </div>
                          <div id="provider-proof-images"><ProviderCorrectionNote group="proof"/></div>
                          <ImageUploader
                            title={t("service_form.proof_trust_title", { defaultValue: "Подтверждение подлинности" })}
                            hint={t("provider_corrections.proof_hint")}
                            images={details.proofImages || []}
                            onChange={(next) => patchDetails({ proofImages: next })}
                            max={6}
                          />
                          <div className={cx("rounded-[1.5rem] border p-4", (details.proofImages || []).filter(Boolean).length ? "border-emerald-100 bg-emerald-50 text-emerald-800" : "border-amber-100 bg-amber-50 text-amber-800")}>
                            <div className="flex items-start gap-3">
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-white text-lg shadow-sm">
                                {(details.proofImages || []).filter(Boolean).length ? "✅" : "⚠️"}
                              </span>
                              <div>
                                <div className="text-sm font-black">
                                  {(details.proofImages || []).filter(Boolean).length
                                    ? t("service_form.proof_ok_title", { defaultValue: "Proof добавлен" })
                                    : t("service_form.proof_missing_title", { defaultValue: "Без proof нельзя отправить отказную услугу на модерацию" })}
                                </div>
                                <div className="mt-1 text-xs font-semibold leading-5 opacity-80">
                                  {(details.proofImages || []).filter(Boolean).length
                                    ? t("service_form.proof_ok_hint", { defaultValue: "Админ увидит подтверждение, а карточка будет выглядеть надежнее для клиента." })
                                    : t("service_form.proof_missing_hint", { defaultValue: "Загрузите скрин/ваучер/подтверждение брони. Это защищает маркетплейс от фейковых отказов." })}
                                </div>
                                <div className="mt-2 text-xs font-black">
                                  {t("refusal_editor_product.confirmation_label")}: {(details.proofImages || []).filter(Boolean).length}/6
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      {step === 4 && category !== "author_tour" && (
                        <div className="rounded-[1.5rem] border border-slate-200 bg-white p-4 shadow-sm">
                          <div className="mb-4">
                            <div className="text-lg font-black text-slate-950">{t("service_form.step_price", { defaultValue: "Цена" })}</div>
                            <div className="text-sm font-medium text-slate-500">{t("service_form.step_price_hint", { defaultValue: "Стоимость и актуальность" })}</div>
                          </div>
                          <div className="grid gap-4 sm:grid-cols-2">
                            <Field correctionGroup="price" label={`${t("refusal_editor.net")}${details.companion?.priceBasis === "per_person" ? " — за одного попутчика" : ""}`} hint={t("refusal_editor.net_hint")}><TextInput inputMode="decimal" data-provider-field="netPrice" value={details.netPrice} onChange={(e) => patchDetails({ netPrice: e.target.value })} placeholder={t("service_form.ph_net_price", { defaultValue: "Например: 2500" })} /></Field>
                            <Field correctionGroup="price" label={`${t("refusal_editor.gross")}${details.companion?.priceBasis === "per_person" ? " — за одного попутчика" : ""}`} hint={t("refusal_editor.gross_hint")}><TextInput inputMode="decimal" data-provider-field="grossPrice" value={details.grossPrice} onChange={(e) => patchDetails({ grossPrice: e.target.value })} placeholder={t("service_form.ph_gross_price", { defaultValue: "Например: 2750" })} /></Field>
                            <Field label={t("expiration_timer", { defaultValue: "Таймер актуальности" })} hint={t("service_form.expiration_hint", { defaultValue: "После этого времени предложение станет менее актуальным." })}>
                              <TextInput data-provider-field="expiration_at" type="datetime-local" value={details.expiration} onChange={(e) => patchDetails({ expiration: e.target.value })} />
                            </Field>
                            <Toggle checked={details.isActive} onChange={(v) => patchDetails({ isActive: v })} label={t("is_active", { defaultValue: "Актуально" })} />
                            <div className="sm:col-span-2"><BuyerCount category={category} details={details} lang={i18n.language.slice(0,2)}/></div>
                            <div data-provider-field="surcharges" className="sm:col-span-2"><RefusalPricingEditor category={category} details={details} currency={details.currency||profile?.currency||"USD"} onChange={patchDetails}/></div>
                            <div className="sm:col-span-2"><LinkedDatesNotice category={category} details={details} expiration={details.expiration} onChange={patchDetails} onExpiration={()=>goToProviderField("expiration_at")}/></div>
                          </div>
                        </div>
                      )}

                      {step === 5 && (
                        <div className="rounded-[1.5rem] border border-orange-100 bg-gradient-to-br from-orange-50 to-white p-4 shadow-sm">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                            <div>
                              <div className="text-lg font-black text-slate-950">{t("service_form.step_preview", { defaultValue: "Предпросмотр" })}</div>
                              <p className="mt-1 text-sm font-medium leading-6 text-slate-600">{t("service_form.step_preview_hint", { defaultValue: "Проверьте, как клиент увидит вашу услугу." })}</p>
                            </div>
                            <div className={cx("rounded-2xl px-3 py-2 text-xs font-black ring-1", readinessAllDone ? "bg-emerald-50 text-emerald-700 ring-emerald-100" : "bg-amber-50 text-amber-700 ring-amber-100")}>
                              {readinessDone}/{readinessItems.length} {t("service_form.ready_done", { defaultValue: "готово" })}
                            </div>
                          </div>

                          <div className="mt-4 rounded-[1.5rem] border border-slate-200 bg-white p-4 shadow-sm">
                            <div className="mb-3 text-sm font-black text-slate-950">{t("service_form.ready_checklist", { defaultValue: "Checklist перед модерацией" })}</div>
                            <div className="grid gap-2 sm:grid-cols-2">
                              {readinessItems.map((item) => (
                                <div key={item.label} className={cx("flex items-center gap-2 rounded-2xl px-3 py-2 text-xs font-black ring-1", item.ok ? "bg-emerald-50 text-emerald-700 ring-emerald-100" : "bg-slate-50 text-slate-500 ring-slate-100")}>
                                  <span className={cx("flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px]", item.ok ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-500")}>{item.ok ? "✓" : "•"}</span>
                                  <span>{item.label}</span>
                                </div>
                              ))}
                            </div>
                            {!readinessAllDone && (
                              <div className="mt-3 rounded-2xl bg-amber-50 px-3 py-2 text-xs font-semibold leading-5 text-amber-800 ring-1 ring-amber-100">
                                {t("service_form.ready_hint", { defaultValue: "Можно сохранить черновик сейчас, но перед модерацией лучше закрыть все пункты checklist." })}
                              </div>
                            )}
                          </div>

                          <div className="mt-4">
                            <MarketplacePreviewCard
                              category={category}
                              title={title}
                              routeText={routeText}
                              dateRangeText={dateRangeText}
                              priceText={priceText}
                              images={images}
                              details={details}
                              includedPreview={includedPreview}
                              t={t}
                            />
                          </div>

                          {moderationValidationIssues.length > 0 && (
                            <div className="mt-4 rounded-[1.5rem] border border-rose-100 bg-rose-50 p-4 text-rose-800">
                              <div className="text-sm font-black">{t("service_form.cannot_submit_yet", { defaultValue: "Пока нельзя отправить на модерацию" })}</div>
                              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs font-semibold leading-5">
                                {moderationValidationIssues.slice(0, 8).map((issue) => <li key={issue}>{issue}</li>)}
                              </ul>
                            </div>
                          )}                        </div>
                      )}
                    </>
                  )}

                  {!isExtended && providerCorrection.correction?.reasonCodes.some(code=>["NO_PROOF","BAD_PROOF"].includes(code)) && <div id="provider-proof-images"><ProviderCorrectionNote group="proof"/><ImageUploader title={t("service_form.proof_label",{defaultValue:"Подтверждение"})} hint={t("provider_corrections.proof_hint")} images={details.proofImages || []} onChange={next=>patchDetails({proofImages:next})} max={6}/></div>}
                  {(!isExtended || step === 3) && (
                    <div id="provider-public-photos"><ProviderCorrectionNote group="photos"/><ImageUploader title={t("service_images", { defaultValue: "Фото услуги" })} hint={t("images_hint", { defaultValue: "До 10 изображений, ≤ 3 МБ каждое" })} images={images} onChange={setImages} max={10} /></div>
                  )}

                  {isExtended && category !== "author_tour" && <div role="status" aria-live="polite" className="rounded-xl border border-sky-100 bg-sky-50 p-4 text-sm text-sky-950"><p className="font-bold">{step}/5 · {steps.find(item => item.id === step)?.label}</p><p className="mt-1">{t("refusal_editor.step_" + step, { defaultValue: ({1:"📅 Проверьте маршрут и даты поездки.",2:"🧳 Уточните условия предложения.",3:"🖼️ Фото видят клиенты. Подтверждения доступны только для проверки.",4:"💰 Укажите обе цены и срок продажи.",5:"✅ Проверьте карточку и сохраните изменения."})[step] })}</p><p className="mt-2 text-xs">{saving ? t("saving",{defaultValue:"⏳ Сохраняем…"}) : providerCorrectionDirty ? t("refusal_editor.unsaved",{defaultValue:"● Есть несохранённые изменения. Нажмите «Сохранить», когда закончите."}) : t("refusal_editor.saved",{defaultValue:"✓ Изменений нет"})}</p></div>}
                  <div className={cx("sticky bottom-0 z-20 -mx-4 flex flex-wrap gap-2 border-t border-slate-100 bg-white/90 px-4 py-4 backdrop-blur sm:-mx-6 sm:px-6",category === "author_tour" && step >= 6 && "hidden")}>
                    {isExtended && step > 1 && (
                      <button type="button" onClick={() => setStep((v) => Math.max(1, v - 1))} className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm font-black text-slate-600">
                        {t("service_form.prev_step", { defaultValue: "Назад" })}
                      </button>
                    )}
                    {category === "author_tour" && step < 5 && <button type="button" onClick={saveAuthorDraft} disabled={saving||!autoDraftStatus.canSave} className="shrink-0 rounded-lg border border-[#FF5722] bg-white px-4 py-3 text-sm font-bold text-[#FF5722] disabled:opacity-50">{t('author_draft.save')}</button>}
                    {selectedService && isExtended && category !== "author_tour" && step < 5 && <button type="button" onClick={saveService} disabled={saving} className="min-h-11 shrink-0 rounded-lg bg-[#FF5722] px-4 py-3 text-sm font-bold text-[#21140E] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8C2C15] disabled:opacity-60">{saving ? t("saving",{defaultValue:"Сохраняем…"}) : isPublishedService(selectedService) ? t("service_revision.send") : t("common.save",{defaultValue:"Сохранить"})}</button>}
                    {isExtended && step < 5 ? (
                      <button type="button" onClick={() => setStep((v) => Math.min(steps.length, v + 1))} className="w-full rounded-lg bg-slate-950 py-3 text-sm font-black text-white shadow-sm hover:bg-slate-800">
                        {t("service_form.next_step", { defaultValue: "Следующий шаг" })}
                      </button>
                    ) : (
                      <button type="button" onClick={category === "author_tour" ? saveAuthorDraft : saveService} disabled={saving||(category === "author_tour"&&!autoDraftStatus.canSave)} className="min-h-11 w-full rounded-xl bg-[#FF5722] px-4 py-3 text-sm font-bold text-[#21140E] shadow-sm transition hover:bg-[#FFAD7A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8C2C15] disabled:opacity-60">
                        {saving ? t("saving", { defaultValue: "Сохраняю…" }) : category === "author_tour" && (!selectedService || getServiceStatus(selectedService) === "draft") ? t('author_draft.save') : isPublishedService(selectedService || {}) && category !== "author_tour" ? t("service_revision.send") : t("save_service", { defaultValue: "Сохранить услугу" })}
                      </button>
                    )}
                    {selectedService?.id && isDeletedService(selectedService) && (
                      <>
                        <button type="button" onClick={(e) => restoreServiceFromTrash(selectedService, e)} className="rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-black text-white">
                          {t("restore_service", { defaultValue: "Восстановить" })}
                        </button>
                        <button type="button" onClick={(e) => purgeServiceForever(selectedService, e)} className="rounded-2xl bg-rose-700 px-4 py-3 text-sm font-black text-white">
                          {t("service_action.purge", { defaultValue: "Удалить навсегда" })}
                        </button>
                      </>
                    )}

                    {selectedService?.id && !isDeletedService(selectedService) && (
                      <>
                        {getServiceStatus(selectedService) === "archived" ? (
                          <button type="button" onClick={(e) => performServiceAction(selectedService, "restore_active", e)} className="rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-black text-white">
                            {t("service_action.restore_active", { defaultValue: "Вернуть" })}
                          </button>
                        ) : isPendingService(selectedService) ? (
                          <button type="button" onClick={(e) => performServiceAction(selectedService, "withdraw_review", e)} className="min-h-11 rounded-xl border border-[#FFAD7A] px-4 font-bold text-[#8C2C15]">
                            {t("service_lifecycle_product.withdraw")}
                          </button>
                        ) : !isPublishedService(selectedService) && !isArchivedService(selectedService) && (
                          <button type="button" onClick={(e) => performServiceAction(selectedService, "archive", e)} className="rounded-2xl bg-blue-600 px-4 py-3 text-sm font-black text-white">
                            {t("service_action.archive", { defaultValue: "В архив" })}
                          </button>
                        )}

                        {(getServiceStatus(selectedService) === "published" || getServiceStatus(selectedService) === "approved") && !isArchivedService(selectedService) && (
                          <button type="button" onClick={(e) => performServiceAction(selectedService, "unpublish", e)} className="rounded-2xl bg-slate-700 px-4 py-3 text-sm font-black text-white">
                            {t("service_lifecycle_product.unpublish")}
                          </button>
                        )}

                        {(getServiceStatus(selectedService) === "published" || getServiceStatus(selectedService) === "approved" || isArchivedService(selectedService)) && (
                          <button type="button" onClick={(e) => performServiceAction(selectedService, "extend7", e)} className="rounded-2xl bg-orange-500 px-4 py-3 text-sm font-black text-white">
                            {t("service_action.extend7", { defaultValue: "+7 дней" })}
                          </button>
                        )}
                      </>
                    )}
                    {selectedService?.id && !isDeletedService(selectedService) && <button type="button" onClick={() => deleteService(selectedService)} className="rounded-2xl bg-rose-600 px-4 py-3 text-sm font-black text-white">{t("service_lifecycle_product.trash")}</button>}
                  </div>
                </div>

                </div>
              </div>
            )}
            </div>
          </section>
          )}
        </div>
      </div>

      <SupportAfterCreateModal
        open={!!supportPromptService}
        service={supportPromptService}
        busy={supportPayBusy}
        error={supportPayError}
        onClose={() => {
          if (!supportPayBusy) {
            setSupportPayError("");
            setSupportPromptService(null);
            navigate("/dashboard/services/my");
          }
        }}
        onPay={createSupportPaymentAfterService}
      />

      <ConfirmModal
        open={!!confirmModal}
        danger={confirmModal?.type === "delete" || confirmModal?.type === "purge"}
        busy={confirmBusy}
        title={
          confirmModal?.type === "delete"
            ? t("confirm_delete_service_title", { defaultValue: "Удалить услугу" })
            : confirmModal?.type === "purge"
              ? t("confirm_purge_service_title", { defaultValue: "Удалить навсегда" })
              : t("confirm_restore_service_title", { defaultValue: "Восстановить услугу" })
        }
        message={
          confirmModal?.type === "delete"
            ? t("confirm_delete_service_full", {
                defaultValue: `Удалить #R${confirmModal?.service?.id || ""}? Услуга уйдет в корзину и будет скрыта из активных.`,
              })
            : confirmModal?.type === "purge"
              ? t("confirm_purge_service_full", {
                  defaultValue: `Удалить #R${confirmModal?.service?.id || ""} навсегда? Действие нельзя отменить.`,
                })
              : t("confirm_restore_service", {
                  defaultValue: `Восстановить #R${confirmModal?.service?.id || ""} в черновики?`,
                })
        }
        confirmLabel={
          confirmModal?.type === "delete"
            ? t("delete", { defaultValue: "Удалить" })
            : confirmModal?.type === "purge"
              ? t("service_action.purge", { defaultValue: "Удалить навсегда" })
              : t("restore_service", { defaultValue: "Восстановить" })
        }
        cancelLabel={t("actions.cancel", { defaultValue: "Отмена" })}
        onClose={() => {
          if (!confirmBusy) setConfirmModal(null);
        }}
        onConfirm={handleConfirmModalConfirm}
      />
    </div></ProviderCorrectionContext.Provider>
  );
}
