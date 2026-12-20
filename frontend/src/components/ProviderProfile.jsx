//frontend/src/components/ProviderProfile.jsx
  
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import axios from "axios";
import { apiPut } from "../api";
import { LockKeyhole } from "lucide-react";
import ProviderProfileWizard from "./ProviderProfileWizard";
import ServiceGeographyPicker from "./ServiceGeographyPicker";
import { profileProgress } from "../utils/supplierExperience";
import { Link, useLocation, useNavigate } from "react-router-dom";
import useProviderTelegramLink from "../hooks/useProviderTelegramLink";
import { useTranslation } from "react-i18next";
import AsyncCreatableSelect from "react-select/async-creatable";
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CarFront,
  CheckCircle2,
  Circle,
  Compass,
  Eye,
  FileText,
  Globe2,
  LayoutDashboard,
  Mail,
  MapPin,
  Plus,
  MessageCircle,
  Pencil,
  Save,
  ShieldCheck,
  Star,
  Upload,
  Trash2,
  UserRound,
  X,
  Phone,
} from "lucide-react";

import ProviderLanguages from "./ProviderLanguages";
import ProviderCompleteness from "./ProviderCompleteness";
import ProviderReviews from "./ProviderReviews";
import VehicleModelInput from "./VehicleModelInput";
import { tSuccess, tError, tInfo, tWarn } from "../shared/toast";
import { getProviderTrust } from "../utils/providerTrust";

/** ================= Helpers ================= */

function normalizeLocationList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item || "").trim()).filter(Boolean);
  }

  const raw = String(value || "").trim();
  if (!raw) return [];

  const pgArrayMatch = raw.match(/^\{(.+)\}$/);
  if (pgArrayMatch) {
    return pgArrayMatch[1]
      .split(",")
      .map((item) => item.replace(/^"|"$/g, "").trim())
      .filter(Boolean);
  }

  return [raw];
}

function cityKey(value) {
  return String(value || "").trim().toLocaleLowerCase();
}

function uniqueCityOptions(cities, selected = []) {
  const seen = new Set(selected.map((item) => cityKey(item?.value)));

  return (Array.isArray(cities) ? cities : []).reduce((options, city) => {
    const name = String(city?.name || "").trim();
    const key = cityKey(name);
    if (!key || seen.has(key)) return options;

    seen.add(key);
    options.push({ value: name, label: name });
    return options;
  }, []);
}

// data: → blob: (для сертификата)
function dataUrlToBlobUrl(dataUrl) {
  try {
    if (!dataUrl || typeof dataUrl !== "string" || !dataUrl.startsWith("data:"))
      return null;
    const [head, b64] = dataUrl.split(",");
    const mime =
      (head.match(/^data:(.*?);base64$/) || [])[1] || "application/octet-stream";
    const bin = atob(b64);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const blob = new Blob([u8], { type: mime });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

// resize для фото авто (и можно использовать ещё где-то)
function resizeImageFile(
  file,
  targetW = 1600,
  targetH = 1000,
  quality = 0.86,
  mime = "image/jpeg"
) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (!String(file.type || "").startsWith("image/")) {
        reject(new Error("Not an image"));
        return;
      }
      const img = new Image();
      img.onload = () => {
        const srcW = img.width,
          srcH = img.height;
        const targetAR = targetW / targetH;
        const srcAR = srcW / srcH;

        let sx, sy, sw, sh;
        if (srcAR > targetAR) {
          sh = srcH;
          sw = sh * targetAR;
          sx = Math.max(0, (srcW - sw) / 2);
          sy = 0;
        } else {
          sw = srcW;
          sh = sw / targetAR;
          sx = 0;
          sy = Math.max(0, (srcH - sh) / 2);
        }

        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d");
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL(mime, quality));
      };
      img.onerror = () => reject(new Error("Failed to load image"));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

// Универсально достаём текст ошибки из разных форматов
const extractApiErrorText = (err) => {
  const d = err?.response?.data;
  if (!d) return "";
  if (typeof d === "string") return d;

  const msgs = [];
  if (d.message) msgs.push(String(d.message));
  if (typeof d.error === "string") msgs.push(d.error);

  if (Array.isArray(d.errors)) {
    msgs.push(
      ...d.errors
        .map((e) =>
          e?.message ||
          e?.msg ||
          e?.error ||
          (e?.field
            ? `${e.field}: ${e?.reason || e?.error || "invalid"}`
            : "")
        )
        .filter(Boolean)
    );
  }

  if (Array.isArray(d?.error?.details)) {
    msgs.push(
      ...d.error.details.map(
        (x) =>
          x?.message ||
          `${x?.path?.join?.(".")}: ${x?.message || ""}`
      )
    );
  }
  if (Array.isArray(d.details)) {
    msgs.push(...d.details.map((x) => x?.message || String(x)));
  }
  return msgs.filter(Boolean).join("\n");
};

// RU/UZ/EN приоритет: i18n → navigator → en
const makePickGeoLang = (i18n) => () => {
  const allowed = ["ru", "uz", "en"];
  const fromI18n = (i18n?.language || "").slice(0, 2).toLowerCase();
  if (allowed.includes(fromI18n)) return fromI18n;
  const nav =
    typeof navigator !== "undefined"
      ? (navigator.languages || [navigator.language])
      : [];
  const langs = nav
    .filter(Boolean)
    .map((l) => String(l).slice(0, 2).toLowerCase());
  return langs.find((l) => allowed.includes(l)) || "en";
};

/** Debounced + cancellable loader for AsyncSelect/AsyncCreatableSelect */
function useDebouncedLoader(asyncFn, delay = 400) {
  const timerRef = useRef(null);
  const ctrlRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (ctrlRef.current) ctrlRef.current.abort();
    };
  }, []);

  return useCallback(
    (inputValue) =>
      new Promise((resolve, reject) => {
        const text = (inputValue || "").trim();

        if (text.length < 2) {
          if (timerRef.current) clearTimeout(timerRef.current);
          if (ctrlRef.current) ctrlRef.current.abort();
          resolve([]);
          return;
        }

        if (timerRef.current) clearTimeout(timerRef.current);
        if (ctrlRef.current) ctrlRef.current.abort();

        const controller = new AbortController();
        ctrlRef.current = controller;

        timerRef.current = setTimeout(async () => {
          try {
            const out = await asyncFn(text, controller.signal);
            resolve(out);
          } catch (e) {
            if (
              e?.name === "AbortError" ||
              e?.code === "ERR_CANCELED" ||
              e?.message === "canceled"
            ) {
              resolve([]);
              return;
            }
            reject(e);
          }
        }, delay);
      }),
    [asyncFn, delay]
  );
}

const makeAsyncSelectI18n = (t) => ({
  noOptionsMessage: ({ inputValue }) => {
    const s = (inputValue || "").trim();
    if (s.length < 2) {
      return t("select.type_more", {
        defaultValue: "Введите минимум 2 символа",
      });
    }
    return t("select.no_options", {
      defaultValue: "Ничего не найдено",
    });
  },
  loadingMessage: () =>
    t("select.loading", { defaultValue: "Загрузка…" }),
});


function providerTypeLabel(type, t = (k, o) => o?.defaultValue || k) {
  const key = String(type || "").trim().toLowerCase();
  const map = {
    agent: t("provider_type.agent", { defaultValue: "Турагент" }),
    tour_agent: t("provider_type.agent", { defaultValue: "Турагент" }),
    guide: t("provider_type.guide", { defaultValue: "Гид" }),
    transport: t("provider_type.transport", { defaultValue: "Транспорт" }),
    hotel: t("provider_type.hotel", { defaultValue: "Отель" }),
    restaurant: t("restaurant"), activity: t("activity_provider"), media: t("media_provider"),
    event: t("provider_type.event", { defaultValue: "Мероприятия" }),
  };
  return map[key] || (key ? key : t("not_specified", { defaultValue: "Не указан" }));
}

function providerProfileLabels(type, t) {
  const key = String(type || "provider").trim().toLowerCase();
  const label = (name) => t(`provider_profile_ui.fields.${key}.${name}`, {
    defaultValue: t(`provider_profile_ui.fields.common.${name}`),
  });
  return {
    contactsTitle: label("contacts_title"), contactsSubtitle: label("contacts_subtitle"),
    photoLabel: label("photo_label"), detailsTitle: label("details_title"),
    detailsSubtitle: label("details_subtitle"), nameLabel: label("name_label"),
    locationLabel: label("location_label"), locationHint: label("location_hint"),
    locationPlaceholder: label("location_placeholder"), addressLabel: label("address_label"),
    telegramLabel: label("telegram_label"),
  };
}

function normalizeTelegramUsername(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (raw.startsWith("https://t.me/")) return `@${raw.replace("https://t.me/", "").replace(/^@/, "")}`;
  if (raw.startsWith("http://t.me/")) return `@${raw.replace("http://t.me/", "").replace(/^@/, "")}`;
  return raw.startsWith("@") ? raw : `@${raw}`;
}

function ProfileCard({ title, subtitle, children, action }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-black text-slate-950">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-xs font-semibold leading-5 text-slate-500">{subtitle}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function ProfilePasswordCard() {
  const { t } = useTranslation();
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);

  const changeProviderPassword = async (event) => {
    event.preventDefault();
    const disclosure = event.currentTarget.closest('details');
    if (!oldPassword) {
      tWarn(t("enter_current_password"));
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      tWarn(t("password_too_short"));
      return;
    }
    try {
      setPasswordBusy(true);
      await apiPut("/api/providers/password", { oldPassword, newPassword }, "provider");
      setOldPassword("");
      setNewPassword("");
      disclosure.open = false;
      tSuccess(t("password_changed"));
    } catch (error) {
      tError(error?.message || t("password_error"));
    } finally {
      setPasswordBusy(false);
    }
  };

  return (
    <details className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <summary className="cursor-pointer rounded text-sm font-bold text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FF5722]">
        {t("change_password")}
      </summary>
      <p className="mt-2 text-sm text-slate-600">{t("provider_profile_ui.password_panel_subtitle")}</p>
      <form onSubmit={changeProviderPassword} className="grid gap-3 pt-3">
        <label className="grid gap-1.5 text-xs font-bold text-slate-700">
          {t("current_password")}
          <input type="password" autoComplete="current-password" value={oldPassword} onChange={(event) => setOldPassword(event.target.value)} className="h-10 w-full min-w-0 rounded-lg border border-slate-300 px-3 text-sm outline-none transition focus:border-orange-500 focus:ring-4 focus:ring-orange-100" />
        </label>
        <label className="grid gap-1.5 text-xs font-bold text-slate-700">
          {t("new_password")}
          <input type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder={t("provider_profile_ui.password_minimum_hint")} className="h-10 w-full min-w-0 rounded-lg border border-slate-300 px-3 text-sm outline-none transition focus:border-orange-500 focus:ring-4 focus:ring-orange-100" />
        </label>
        <button type="submit" disabled={passwordBusy} className="mt-1 inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-slate-950 px-4 text-sm font-black text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60">
          <LockKeyhole aria-hidden="true" className="h-4 w-4" />
          {passwordBusy ? t("saving", { defaultValue: "Сохранение..." }) : t("change")}
        </button>
      </form>
    </details>
  );
}

function ProfileInfoBox({ label, icon: Icon, hint, children }) {
  return (
    <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <div className="mb-1 flex items-center gap-1.5 text-[11px] font-black uppercase text-slate-400">
        {Icon ? <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" strokeWidth={2} /> : null}
        <span>{label}</span>
      </div>
      {hint ? <div className="mb-2 text-xs font-semibold text-slate-400">{hint}</div> : null}
      <div className="min-w-0 break-words text-sm font-bold leading-5 text-slate-800">{children}</div>
    </div>
  );
}

function TrustPill({ ok, children }) {
  const Icon = ok ? CheckCircle2 : Circle;
  return (
    <span className={[
      "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-black ring-1",
      ok ? "bg-emerald-50 text-emerald-700 ring-emerald-100" : "bg-amber-50 text-amber-700 ring-amber-100",
    ].join(" ")}><Icon aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2.25} />{children}</span>
  );
}

/** ================= Component ================= */

const ProviderProfile = () => {
  const { t, i18n } = useTranslation();

  const token =
    (typeof localStorage !== "undefined" &&
      localStorage.getItem("token")) ||
    "";
  const API_BASE = import.meta.env.VITE_API_BASE_URL;

  const api = useMemo(() => {
    const instance = axios.create({ baseURL: API_BASE });
    instance.interceptors.request.use((cfg) => {
      const tok = localStorage.getItem("token");
      if (tok) cfg.headers.Authorization = `Bearer ${tok}`;
      return cfg;
    });
    return instance;
  }, [API_BASE]);

  const routeLocation = useLocation();
  const navigate = useNavigate();
  const [activeSection, setActiveSection] = useState(routeLocation.state?.completeServiceProfile ? "profile" : "overview");

  // якоря для ProviderCompleteness
  const idMap = useRef({
    languages: "anchor-languages",
    transport: "anchor-transport",
    certificate: "anchor-certificate",
    logo: "anchor-logo",
    telegram: "anchor-telegram",
    contacts: "anchor-profile-left",
    location: "anchor-profile-left",
    details: "anchor-profile-left",
    activity: "anchor-profile-left",
    fallback: "anchor-profile-left",
  }).current;

  const scrollToProfilePart = useCallback(
    (key) => {
      const targetSection = key === "transport" ? "fleet" : key === "certificate" ? "documents" : "profile";
      setActiveSection(targetSection);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          const id = idMap[key] || idMap.fallback;
          const el = document.getElementById(id);
          if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
        });
      });
    },
    [idMap]
  );

  const pickGeoLang = useMemo(
    () => makePickGeoLang(i18n),
    [i18n]
  );

  const ASYNC_I18N = useMemo(
    () => makeAsyncSelectI18n(t),
    [t]
  );
  const ASYNC_MENU_PORTAL = {
    menuPortalTarget:
      typeof document !== "undefined" ? document.body : null,
    styles: {
      menuPortal: (base) => ({ ...base, zIndex: 9999 }),
    },
  };

  // ---------- СТЕЙТ ПРОФИЛЯ ----------
  const [profile, setProfile] = useState({});
  const [isEditing, setIsEditing] = useState(Boolean(routeLocation.state?.completeServiceProfile));

  const [newPhoto, setNewPhoto] = useState(null);
  const [newCertificate, setNewCertificate] = useState(null);
  const [newAddress, setNewAddress] = useState("");
  const [regions, setRegions] = useState([]); // [{value,label}, ...] EN
  const [newSocial, setNewSocial] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [stats, setStats] = useState(null);
  const [wizardLanguages,setWizardLanguages]=useState([]);
  const [savingProfile,setSavingProfile]=useState(false);

  const langRef = useRef(null);

  // автопарк
  const emptyCar = useMemo(
    () => ({ model: "", seats: "", images: [], is_active: true }),
    []
  );
  const [carFleet, setCarFleet] = useState([]);
  const addCar = () =>
    setCarFleet((v) => [...v, { ...emptyCar }]);
  const startFleetEditing = () => {
    setIsEditing(true);
    setCarFleet((current) => current.length ? current : [{ ...emptyCar }]);
  };
  const removeCar = (idx) =>
    setCarFleet((v) => v.filter((_, i) => i !== idx));
  const updateCar = (idx, patch) =>
    setCarFleet((v) =>
      v.map((c, i) => (i === idx ? { ...c, ...patch } : c))
    );
  const updateCarImage = (idx, imgs) =>
    updateCar(idx, { images: imgs });
  const removeCarImage = (carIdx, imageIdx) =>
    setCarFleet((fleet) => fleet.map((car, idx) => (
      idx === carIdx
        ? { ...car, images: (car.images || []).filter((_, currentIdx) => currentIdx !== imageIdx) }
        : car
    )));

  // providerId для отзывов
  const providerIdRaw =
    profile?.id ??
    (typeof localStorage !== "undefined"
      ? localStorage.getItem("provider_id") ||
        localStorage.getItem("id")
      : null);
  const providerId =
    providerIdRaw != null ? Number(providerIdRaw) : null;
  const hasProviderId =
    Number.isFinite(providerId) && providerId > 0;

  // Telegram deep-link
  const botUser = import.meta.env.VITE_TG_BOT_USERNAME || "";
  const isTgLinked = Boolean(
    profile?.telegram_chat_id || profile?.tg_chat_id
  );
  const tgDeepLink = useProviderTelegramLink({
    botUser,
    enabled: hasProviderId && !isTgLinked,
  });

  // ---------- ЗАГРУЗКА ГОРОДОВ ДЛЯ РЕГИОНОВ ----------
  const loadCitiesRaw = useCallback(
    async (inputValue, signal) => {
      if (!inputValue) return [];
      try {
        const { data } = await axios.get(
          "https://secure.geonames.org/searchJSON",
          {
            params: {
              name_startsWith: inputValue,
              q: inputValue,
              featureClass: "P",
              maxRows: 10,
              fuzzy: 0.9,
              style: "FULL",
              username: import.meta.env.VITE_GEONAMES_USERNAME,
              lang: pickGeoLang(),
            },
            signal,
          }
        );
        return uniqueCityOptions(data.geonames, regions);
      } catch (error) {
        if (error?.code === "ERR_CANCELED") return [];
        console.error("Ошибка загрузки городов:", error);
        return [];
      }
    },
    [pickGeoLang, regions]
  );

  const loadCities = useDebouncedLoader(loadCitiesRaw, 400);

  // ---------- ЗАГРУЗКА ПРОФИЛЯ + СТАТЫ ----------
  useEffect(() => {
    const c1 = new AbortController();
    const c2 = new AbortController();

    // профиль
    api
      .get(`/api/providers/profile`, { signal: c1.signal })
      .then((res) => {
        const p = res.data || {};
        setProfile(p);

        const loc = normalizeLocationList(p.location);
        setRegions(loc.map((c) => ({ value: c, label: c })));
        setNewSocial(p.social || "");
        setNewPhone(p.phone || "");
        setNewName(p.name || "");
        setNewEmail(p.email || "");
        setWizardLanguages(Array.isArray(p.languages)?p.languages:[]);
        setNewAddress(p.address || "");
        setCarFleet(Array.isArray(p.car_fleet) ? p.car_fleet : []);
      })
      .catch((err) => {
        if (err?.code === "ERR_CANCELED") return;
        console.error("Ошибка загрузки профиля", err);
        tError(
          t("profile_load_error") ||
            "Не удалось загрузить профиль"
        );
      });

    // статистика
    api
      .get(`/api/providers/stats`, { signal: c2.signal })
      .then((res) => setStats(res.data || {}))
      .catch((err) => {
        if (err?.code === "ERR_CANCELED") return;
        setStats({});
      });

    return () => {
      c1.abort();
      c2.abort();
    };
  }, [api, t]);

  // сохраняем provider_id в localStorage
  useEffect(() => {
    if (profile?.id && typeof localStorage !== "undefined") {
      localStorage.setItem("provider_id", String(profile.id));
    }
  }, [profile?.id]);

  // сертификат: поддержка data: → blob:
  const certObjectUrl = useMemo(() => {
    const src = profile?.certificate || newCertificate || "";
    return src && src.startsWith("data:")
      ? dataUrlToBlobUrl(src)
      : src || null;
  }, [profile?.certificate, newCertificate]);

  useEffect(() => {
    return () => {
      if (
        certObjectUrl &&
        typeof certObjectUrl === "string" &&
        certObjectUrl.startsWith("blob:")
      ) {
        URL.revokeObjectURL(certObjectUrl);
      }
    };
  }, [certObjectUrl]);

  // ---------- HANDLERS ПРОФИЛЯ ----------

  const handlePhotoChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => setNewPhoto(reader.result);
    reader.readAsDataURL(file);
  };

  const handleCertificateChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => setNewCertificate(reader.result);
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = () => {
    const updated = {};
    if (newName !== profile.name) updated.name = newName.trim();
    if (!profile.email && newEmail.trim()) updated.email = newEmail.trim();

    // location как массив строк
    const nextLocations = [
      ...new Map(
        regions
          .map((r) => String(r?.value || "").trim())
          .filter(Boolean)
          .map((name) => [cityKey(name), name])
      ).values(),
    ];
    const sameLocations =
      Array.isArray(profile.location) &&
      profile.location.length === nextLocations.length &&
      profile.location.every(
        (x, i) => x === nextLocations[i]
      );
    if (!sameLocations) updated.location = nextLocations;

    if (newSocial !== profile.social) updated.social = newSocial;
    if (newPhone !== profile.phone) updated.phone = newPhone;
    if (newAddress !== profile.address)
      updated.address = newAddress;
    if (newPhoto) updated.photo = newPhoto;
    if (newCertificate) updated.certificate = newCertificate;

    updated.car_fleet = (carFleet || [])
      .map((c) => ({
        model: String(c.model || "").trim(),
        seats: Number.parseInt(c.seats, 10) || null,
        images: Array.isArray(c.images)
          ? c.images.slice(0, 10)
          : [],
        is_active: c.is_active !== false,
      }))
      .filter((c) => c.model && c.seats);

    // языки из ProviderLanguages
    try {
      const nextLangs = Array.isArray(
        langRef.current?.getValue()
      )
        ? langRef.current.getValue()
        : [];
      const prevLangs = Array.isArray(profile.languages)
        ? profile.languages
        : [];
      const sameLangs =
        nextLangs.length === prevLangs.length &&
        nextLangs.every((x, i) => x === prevLangs[i]);
      if (langRef.current?.isReady() && !sameLangs) {
        updated.languages = nextLangs;
      }
    } catch {
      /* ignore */
    }

    if (Object.keys(updated).length === 0) {
      tInfo(t("no_changes") || "Изменений нет");
      return;
    }

    setSavingProfile(true);
    api
      .put(`/api/providers/profile`, updated)
      .then((res) => {
        const p = res?.data?.provider;
        if (p) {
          setProfile(p);
          setRegions(
            Array.isArray(p.location)
              ? p.location.map((c) => ({
                  value: c,
                  label: c,
                }))
              : []
          );
          setCarFleet(
            Array.isArray(p.car_fleet)
              ? p.car_fleet
              : []
          );
        } else {
          setProfile((prev) => ({ ...prev, ...updated }));
        }
        setNewPhoto(null);
        setNewCertificate(null);
        setIsEditing(false);
        const saved = p || { ...profile, ...updated };
        if (routeLocation.state?.returnTo && profileProgress(saved).ready) {
          const target = routeLocation.state.returnTo;
          if (/^\/dashboard\/(services|hotels)(\/|\?|$)/.test(target)) window.setTimeout(() => navigate(target), 0);
        }
        tSuccess(
          t("profile_updated") || "Профиль обновлён"
        );
      })
      .catch((err) => {
        console.error("Ошибка обновления профиля", err);
        tError(
          extractApiErrorText(err) ||
            t("update_error") ||
            "Ошибка обновления профиля"
        );
      }).finally(()=>setSavingProfile(false));
  };

  const handleCancelEditing = () => {
    setIsEditing(false);
    setNewPhoto(null);
    setNewCertificate(null);
    setNewSocial(profile.social || "");
    setNewPhone(profile.phone || "");
    setNewName(profile.name || "");
    setNewEmail(profile.email || "");
    setNewAddress(profile.address || "");
    setRegions(normalizeLocationList(profile.location).map((city) => ({ value: city, label: city })));
    setCarFleet(Array.isArray(profile.car_fleet) ? profile.car_fleet : []);
  };

  // ---------- RENDER ----------

  const publicName = profile?.name || "Travella";
  const typeLabel = providerTypeLabel(profile?.type, t);
  const fieldLabels = providerProfileLabels(profile?.type, t);
  const locations = normalizeLocationList(profile.location);
  const canManageFleet = ["agent", "guide", "transport"].includes(profile.type);
  const locationsText = locations.join(", ");
  const heroPhoto = newPhoto || profile.photo || profile.logo || "https://placehold.co/160x160?text=Travella";
  const socialValue = profile.social || profile.telegram_username || profile.telegramUsername || "";
  const telegramDisplay = normalizeTelegramUsername(isEditing ? newSocial : socialValue);
  const isTgReady = Boolean(profile?.telegram_chat_id || profile?.tg_chat_id || telegramDisplay);
  const certStatus = Boolean(certObjectUrl);
  const trust = getProviderTrust(profile, stats);
  const requiredProfile = profileProgress(profile);
  const verifiedPartner = profile.is_verified === true || profile.verification_status === "approved";
  const requiresLanguages = ["guide", "transport", "agent", "tour_agent", "hotel", "restaurant", "activity", "media"].includes(
    String(profile?.type || "").toLowerCase()
  );
  const hasLanguages = Array.isArray(profile?.languages) && profile.languages.some(Boolean);
  const contactReady = Boolean(profile?.phone && (profile?.social || profile?.telegram_username || profile?.telegram_chat_id || profile?.tg_chat_id));
  const demandStats = {
    opens: Number(stats?.contact_unlocks || stats?.unlocks || stats?.contacts_opened || 0),
    hot: Number(stats?.hot_clients || stats?.requests_active || 0),
    requests: Number(stats?.requests_total || 0),
    bookings: Number(stats?.bookings_total || 0),
  };
  const publicPreviewUrl = hasProviderId ? `/profile/provider/${providerId}` : "/";

  return (
    <div className="mx-auto w-full max-w-7xl min-w-0 space-y-3 px-3 pb-5 sm:px-4 lg:px-0">
      <div id="anchor-profile-left" />

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="relative bg-slate-950 p-4 text-white">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <div className="relative shrink-0">
                <div id="anchor-logo" />
                <img src={heroPhoto} className="h-16 w-16 rounded-lg border border-white/20 object-cover" alt="Provider logo" />
                <span className="absolute -bottom-2 -right-2 rounded-full bg-emerald-500 px-3 py-1 text-[11px] font-black uppercase tracking-wide text-white shadow-lg">
                  {t(verifiedPartner ? "supplier_ux.verified" : "supplier_ux.profile")}
                </span>
              </div>

              <div className="min-w-0">
                <div className="inline-flex rounded-full bg-white/10 px-3 py-1 text-[11px] font-black uppercase tracking-[0.16em] text-orange-100 ring-1 ring-white/10">
                  {t(verifiedPartner ? "supplier_ux.verified_partner" : "supplier_ux.provider_account")}
                </div>
                <h1 className="mt-1 truncate text-2xl font-black">{publicName}</h1>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-white/85">
                  <span className="rounded-full bg-white/10 px-3 py-1 ring-1 ring-white/10">{typeLabel}</span>
                  {locations.length ? <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 ring-1 ring-white/10"><MapPin aria-hidden="true" className="h-3.5 w-3.5" />{locations.slice(0, 3).join(", ")}{locations.length > 3 ? ` +${locations.length - 3}` : ""}</span> : null}
                  <span className={contactReady ? "inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-emerald-100 ring-1 ring-emerald-300/20" : "inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-amber-100 ring-1 ring-amber-300/20"}>
                    {contactReady ? <><CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />{t("provider_profile_ui.contacts_ready")}</> : <><AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />{t("provider_profile_ui.check_contacts")}</>}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex min-w-[280px] items-center gap-4 rounded-lg bg-white/10 p-3 ring-1 ring-white/10">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <div className="text-xs font-black uppercase tracking-[0.16em] text-white/55">{t("supplier_ux.profile_readiness")}</div>
                  <div className="text-2xl font-black">{requiredProfile.completed}/{requiredProfile.total}</div>
                </div>
                <div className="text-right text-xs font-bold text-white/65">{t(requiredProfile.ready ? "supplier_ux.ready" : "supplier_ux.incomplete")}</div>
              </div>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/15">
                <div className="h-full rounded-full bg-orange-400 transition-all" style={{ width: `${requiredProfile.completed / requiredProfile.total * 100}%` }} />
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            {!isEditing && (
              <button type="button" onClick={() => {setIsEditing(true);setActiveSection("profile");}} className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-black text-slate-950 transition hover:bg-orange-50"><Pencil aria-hidden="true" className="h-4 w-4" />{t("edit", { defaultValue: "Редактировать" })}</button>
            )}
            <a href={publicPreviewUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg bg-white/10 px-4 py-2 text-sm font-black text-white ring-1 ring-white/15 transition hover:bg-white/15"><Eye aria-hidden="true" className="h-4 w-4" />{t("provider_profile_ui.view_as_client")}</a>
            <a href="/dashboard/finance" className="inline-flex items-center gap-2 rounded-lg bg-white/10 px-4 py-2 text-sm font-black text-white ring-1 ring-white/15 transition hover:bg-white/15"><BarChart3 aria-hidden="true" className="h-4 w-4" />{t("provider_profile_ui.demand_and_clients")}</a>
          </div>
        </div>
      </section>

      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
        <nav className="flex min-w-0 flex-1 gap-1 overflow-x-auto" aria-label={t("provider_profile_ui.profile_sections")}>
          {[
            ["overview", t("provider_profile_ui.tabs.overview"), LayoutDashboard],
            ["profile", t("provider_profile_ui.tabs.profile"), UserRound],
            ...(canManageFleet ? [["fleet", t("provider_profile_ui.tabs.fleet"), CarFront]] : []),
            ["documents", t("provider_profile_ui.tabs.documents"), FileText],
            ["reviews", t("provider_profile_ui.tabs.reviews"), Star],
          ].map(([key, label, Icon]) => (
            <button key={key} type="button" onClick={() => setActiveSection(key)} className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-bold transition sm:px-4 ${activeSection === key ? "bg-slate-950 text-white" : "text-slate-600 hover:bg-slate-100"}`} aria-current={activeSection === key ? "page" : undefined}>
              <Icon aria-hidden="true" className="h-4 w-4" strokeWidth={2} />{label}
            </button>
          ))}
        </nav>
        {isEditing && (
          <div className="flex shrink-0 items-center gap-1.5 border-l border-slate-200 pl-2">
            <button type="button" onClick={handleCancelEditing} className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-bold text-slate-600 transition hover:bg-slate-100 hover:text-slate-950">
              <X aria-hidden="true" className="h-4 w-4" />
              <span className="hidden sm:inline">{t("cancel", { defaultValue: "Отмена" })}</span>
            </button>
            <button type="button" onClick={handleSaveProfile} className="inline-flex h-9 items-center gap-2 rounded-lg bg-orange-500 px-3 text-sm font-black text-white transition hover:bg-orange-600">
              <Save aria-hidden="true" className="h-4 w-4" />
              <span className="hidden sm:inline">{t("save", { defaultValue: "Сохранить" })}</span>
            </button>
          </div>
        )}
      </div>

      {routeLocation.state?.completeServiceProfile && <section className="rounded-xl border border-orange-200 bg-orange-50 p-4">
        <h2 className="font-black">{t('service_profile_gate.title')}</h2>
        <p className="mt-2 text-sm">{t('service_profile_gate.hint')}</p>
        {!isEditing && <Link className="mt-3 inline-flex font-bold text-orange-700" to={/^\/dashboard\/(services|hotels)(\/|$)/.test(routeLocation.state?.returnTo||'') ? routeLocation.state.returnTo : '/dashboard/services/tourbuilder'}>{t('service_profile_gate.continue')}</Link>}
      </section>}
      {requiresLanguages && !hasLanguages && (
        <section className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <h2 className="text-sm font-black">{t("provider_profile_ui.languages_required_title")}</h2>
              <p className="mt-0.5 text-sm font-semibold text-amber-800">{t("provider_profile_ui.languages_required_hint")}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setIsEditing(true);
              scrollToProfilePart("languages");
            }}
            className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg bg-amber-600 px-4 text-sm font-black text-white transition hover:bg-amber-700"
          >
            {t("provider_profile_ui.add_languages")}
          </button>
        </section>
      )}

      {isEditing && <div hidden={activeSection !== 'profile'}><ProviderProfileWizard
        value={{name:newName,email:newEmail,emailLocked:!!profile.email,phone:newPhone,address:newAddress,social:newSocial,location:regions.map(row=>row.value),languages:wizardLanguages}}
        onChange={(key,value)=>({name:setNewName,email:setNewEmail,phone:setNewPhone,address:setNewAddress,social:setNewSocial}[key]?.(value))}
        geography={<ServiceGeographyPicker value={regions} onChange={setRegions}/>}
        languages={<ProviderLanguages ref={langRef} token={token} editing onChange={setWizardLanguages}/>}
        photo={<label>{fieldLabels.photoLabel} · {t('supplier_ux.optional')}<input type="file" accept="image/*" onChange={handlePhotoChange}/>{newPhoto&&<span>{t('file_chosen')}</span>}</label>}
        onSave={handleSaveProfile} saving={savingProfile}/></div>}
      <div className={`grid grid-cols-1 gap-3 ${activeSection === "overview" ? "xl:grid-cols-[1.1fr_0.9fr]" : activeSection === "profile" ? "xl:grid-cols-[minmax(0,2fr)_minmax(280px,0.7fr)]" : ""}`}>
        <main className="space-y-3">
          <div className={activeSection === "overview" ? "" : "hidden"}>
          <ProfileCard title={t("provider_profile_ui.client_view_title")} subtitle={t("provider_profile_ui.client_view_subtitle")}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <ProfileInfoBox label={t("phone")} icon={Phone}>{profile.phone || t("not_specified", { defaultValue: "Не указан" })}</ProfileInfoBox>
              <ProfileInfoBox label="Telegram" icon={MessageCircle}>{telegramDisplay || t("not_specified", { defaultValue: "Не указан" })}</ProfileInfoBox>
              <ProfileInfoBox label={t("provider_profile_ui.status")} icon={ShieldCheck}>{trust.score >= 85 ? t("provider_profile_ui.high_trust") : t("provider_profile_ui.can_improve")}</ProfileInfoBox>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <TrustPill ok={certStatus}>{t("certificate")}</TrustPill>
              <TrustPill ok={isTgReady}>Telegram</TrustPill>
              <TrustPill ok={!!profile.phone}>{t("phone")}</TrustPill>
              <TrustPill ok={locations.length > 0}>{t("provider_profile_ui.geography")}</TrustPill>
            </div>
          </ProfileCard>
          </div>

          <div className={activeSection === "profile" && !isEditing ? "grid gap-3 lg:grid-cols-2" : "hidden"}>
          <ProfileCard title={fieldLabels.contactsTitle} subtitle={fieldLabels.contactsSubtitle}>
            {isEditing && (
              <div className="mb-5 rounded-2xl border border-orange-100 bg-orange-50 p-4">
                <div className="text-sm font-black text-orange-900">{fieldLabels.photoLabel}</div>
                <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-xl bg-orange-500 px-4 py-2 text-sm font-black text-white transition hover:bg-orange-600">
                  <Upload aria-hidden="true" className="h-4 w-4" />{t("choose_files", { defaultValue: "Выбрать файл" })}
                  <input type="file" accept="image/*" onChange={handlePhotoChange} className="hidden" />
                </label>
                <div className="mt-2 text-xs font-semibold text-orange-800/80">{newPhoto ? t("file_chosen", { defaultValue: "Файл выбран" }) : t("no_files_selected", { defaultValue: "Файл не выбран" })}</div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <ProfileInfoBox label={t("phone", { defaultValue: "Телефон" })} icon={Phone}>
                {isEditing ? <input type="tel" placeholder={t("phone")} value={newPhone} onChange={(e) => setNewPhone(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-orange-400 focus:ring-4 focus:ring-orange-100" /> : <span>{profile.phone || t("not_specified", { defaultValue: "Не указан" })}</span>}
              </ProfileInfoBox>
              <ProfileInfoBox label={t("email", { defaultValue: "Email" })} icon={Mail}>{isEditing && !profile.email ? <input type="email" value={newEmail} onChange={event => setNewEmail(event.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /> : <span className="block min-w-0 break-all [overflow-wrap:anywhere]">{profile.email || t("not_specified", { defaultValue: "Не указан" })}</span>}</ProfileInfoBox>
            </div>

            <div className="mt-4">
              <ProfileInfoBox label={fieldLabels.addressLabel} icon={MapPin}>
                {isEditing ? <input type="text" placeholder={fieldLabels.addressLabel} value={newAddress} onChange={(e) => setNewAddress(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-orange-400 focus:ring-4 focus:ring-orange-100" /> : <span>{profile.address || t("not_specified", { defaultValue: "Не указан" })}</span>}
              </ProfileInfoBox>
            </div>

            {profile.address && !isEditing && <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-slate-50"><iframe title="provider-map" width="100%" height="140" frameBorder="0" scrolling="no" marginHeight="0" marginWidth="0" className="block" src={`https://www.google.com/maps?q=${encodeURIComponent(profile.address)}&output=embed`} /></div>}
          </ProfileCard>

          <ProfileCard title={fieldLabels.detailsTitle} subtitle={fieldLabels.detailsSubtitle}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <ProfileInfoBox label={fieldLabels.nameLabel} icon={Building2}>{isEditing ? <input type="text" value={newName} onChange={event => setNewName(event.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /> : <span>{profile.name || t("not_specified", { defaultValue: "Не указан" })}</span>}</ProfileInfoBox>
              <ProfileInfoBox label={t("type", { defaultValue: "Тип поставщика" })} icon={Compass}><span>{typeLabel}</span></ProfileInfoBox>
            </div>

            <div className="mt-4">
              <ProfileInfoBox label={fieldLabels.locationLabel} icon={Globe2} hint={fieldLabels.locationHint}>
                {isEditing ? (
                  <AsyncCreatableSelect isMulti cacheOptions defaultOptions {...ASYNC_MENU_PORTAL} loadOptions={loadCities} noOptionsMessage={ASYNC_I18N.noOptionsMessage} loadingMessage={ASYNC_I18N.loadingMessage} placeholder={fieldLabels.locationPlaceholder} value={regions} onChange={(vals) => setRegions(vals || [])} />
                ) : locations.length ? (
                  <div className="flex flex-wrap gap-2">{locations.map((loc) => <span key={loc} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-black text-slate-700 ring-1 ring-slate-200"><MapPin aria-hidden="true" className="h-3.5 w-3.5 text-slate-400" />{loc}</span>)}</div>
                ) : <span>{t("not_specified", { defaultValue: "Не указан" })}</span>}
              </ProfileInfoBox>
            </div>

            <div className="mt-4" id="anchor-telegram">
              <ProfileInfoBox label={fieldLabels.telegramLabel} icon={MessageCircle}>
                {isEditing ? <input value={newSocial} onChange={(e) => setNewSocial(normalizeTelegramUsername(e.target.value))} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-orange-400 focus:ring-4 focus:ring-orange-100" placeholder="@username или ссылка" /> : <span>{telegramDisplay || t("not_specified", { defaultValue: "Не указан" })}</span>}
              </ProfileInfoBox>
              {!isTgReady && tgDeepLink ? <div className="mt-3 rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-950"><div className="font-black">Уведомления в Telegram</div><p className="mt-1 font-medium text-blue-900/80">Свяжите Telegram и получайте уведомления о заявках, открытиях контактов и бронированиях.</p><a href={tgDeepLink} target="_blank" rel="noreferrer" className="mt-3 inline-flex rounded-xl bg-blue-600 px-4 py-2 text-sm font-black text-white transition hover:bg-blue-700">Подключить Telegram</a></div> : null}
            </div>
          </ProfileCard>
          </div>

          {activeSection === "fleet" && canManageFleet && (
            <ProfileCard
              title={t("car_fleet", { defaultValue: "Автопарк" })}
              subtitle={t("provider_profile_ui.fleet_subtitle")}
              action={!isEditing ? <button type="button" onClick={startFleetEditing} className="inline-flex items-center gap-2 rounded-lg bg-orange-500 px-3 py-2 text-sm font-black text-white hover:bg-orange-600"><Plus aria-hidden="true" className="h-4 w-4" />{t("provider_profile_ui.add_transport")}</button> : null}
            >
              <div id="anchor-transport" />
              {isEditing ? (
                <div className="space-y-3">
                  {carFleet.map((car, idx) => (
                    <div key={idx} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><VehicleModelInput className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-orange-400 focus:ring-4 focus:ring-orange-100" placeholder={t("provider_profile_ui.vehicle_model_placeholder")} value={car.model} onChange={(model) => updateCar(idx, { model })} onModelSelect={({ model, seats }) => updateCar(idx, { model, ...(seats ? { seats } : {}) })} /><input className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-orange-400 focus:ring-4 focus:ring-orange-100" type="number" min={1} placeholder={t("provider_profile_ui.seats_placeholder")} value={car.seats} onChange={(e) => updateCar(idx, { seats: e.target.value })} /></div>
                      <div className="mt-3 flex flex-wrap items-center gap-3"><label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-orange-500 px-3 py-2 text-sm font-black text-white transition hover:bg-orange-600"><Upload aria-hidden="true" className="h-4 w-4" />{t("choose_files", { defaultValue: "Выбрать файлы" })}<input type="file" accept="image/*" multiple className="hidden" onChange={async (e) => { const files = Array.from(e.target.files || []); const out = []; for (const f of files.slice(0, 10)) { try { out.push(await resizeImageFile(f, 1200, 800, 0.85, "image/jpeg")); } catch {} } updateCarImage(idx, [...(car.images || []), ...out].slice(0, 10)); e.target.value = ""; }} /></label><label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700"><input type="checkbox" checked={car.is_active !== false} onChange={(e) => updateCar(idx, { is_active: e.target.checked })} /><span>{t("is_active", { defaultValue: "Активно" })}</span></label><button type="button" onClick={() => removeCar(idx)} className="ml-auto inline-flex items-center gap-1.5 text-sm font-black text-red-600"><Trash2 aria-hidden="true" className="h-4 w-4" />{t("delete", { defaultValue: "Удалить" })}</button></div>
                      {!!car.images?.length && (
                        <div className="mt-4 border-t border-slate-200 pt-3">
                          <div className="mb-2 text-xs font-black uppercase tracking-wide text-slate-500">
                            {t("provider_profile_ui.fleet_photos", { count: car.images.length, defaultValue: `Фотографии · ${car.images.length}/10` })}
                          </div>
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                            {car.images.map((image, imageIdx) => (
                              <div key={`${imageIdx}-${String(image).slice(-16)}`} className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-slate-200 bg-white">
                                <img src={image} alt={`${car.model || t("provider_profile_ui.vehicle", { defaultValue: "Автомобиль" })} ${imageIdx + 1}`} className="h-full w-full object-cover" />
                                {imageIdx === 0 && <span className="absolute bottom-1.5 left-1.5 rounded-md bg-slate-950/80 px-2 py-1 text-[10px] font-black uppercase text-white">{t("provider_profile_ui.cover_photo", { defaultValue: "Обложка" })}</span>}
                                <button type="button" onClick={() => removeCarImage(idx, imageIdx)} className="absolute right-1.5 top-1.5 inline-flex h-7 w-7 items-center justify-center rounded-lg bg-white/95 text-red-600 shadow-sm ring-1 ring-slate-200 transition hover:bg-red-50" aria-label={t("provider_profile_ui.remove_photo", { defaultValue: "Удалить фотографию" })} title={t("provider_profile_ui.remove_photo", { defaultValue: "Удалить фотографию" })}>
                                  <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                  <button type="button" onClick={addCar} className="inline-flex items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-4 py-2 text-sm font-black text-orange-700 hover:bg-orange-100"><Plus aria-hidden="true" className="h-4 w-4" />{t("provider_profile_ui.add_another_vehicle")}</button>
                </div>
              ) : (
                <div className="grid gap-3">{(Array.isArray(profile.car_fleet) ? profile.car_fleet : []).map((c, i) => <div key={i} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3">{c.images?.[0] ? <img src={c.images[0]} alt="" className="h-14 w-14 rounded-xl object-cover" /> : <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-white text-slate-400"><CarFront aria-hidden="true" className="h-6 w-6" /></div>}<div className="min-w-0"><div className="font-black text-slate-950">{c.model}</div><div className="text-sm font-semibold text-slate-500">{t("provider_profile_ui.seats_count", { count: c.seats })}</div></div></div>)}{!profile?.car_fleet?.length && <div className="rounded-2xl border border-dashed border-slate-200 p-5 text-center text-sm font-semibold text-slate-400">{t("provider_profile_ui.no_transport")}</div>}</div>
              )}
            </ProfileCard>
          )}
        </main>

        <aside className="space-y-3">
          <div className={activeSection === "overview" ? "space-y-3" : "hidden"}>
          <ProfileCard title={t("provider_profile_ui.crm.title")} subtitle={t("provider_profile_ui.crm.subtitle")}>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-orange-50 p-4 ring-1 ring-orange-100"><div className="text-2xl font-black text-slate-950">{demandStats.opens}</div><div className="mt-1 text-xs font-black uppercase tracking-[0.12em] text-orange-700">{t("provider_profile_ui.crm.opens")}</div></div>
              <div className="rounded-2xl bg-emerald-50 p-4 ring-1 ring-emerald-100"><div className="text-2xl font-black text-slate-950">{demandStats.hot}</div><div className="mt-1 text-xs font-black uppercase tracking-[0.12em] text-emerald-700">{t("provider_profile_ui.crm.hot")}</div></div>
              <div className="rounded-2xl bg-blue-50 p-4 ring-1 ring-blue-100"><div className="text-2xl font-black text-slate-950">{demandStats.requests}</div><div className="mt-1 text-xs font-black uppercase tracking-[0.12em] text-blue-700">{t("provider_profile_ui.crm.requests")}</div></div>
              <div className="rounded-2xl bg-violet-50 p-4 ring-1 ring-violet-100"><div className="text-2xl font-black text-slate-950">{demandStats.bookings}</div><div className="mt-1 text-xs font-black uppercase tracking-[0.12em] text-violet-700">{t("provider_profile_ui.crm.bookings")}</div></div>
            </div>
          </ProfileCard>

          <ProfilePasswordCard />

          <ProviderCompleteness profile={profile} stats={stats} trust={trust} onFix={key=>{setIsEditing(true);scrollToProfilePart(key);}} />
          </div>

          {!isEditing && activeSection === "profile" && ['guide', 'transport', 'agent', 'tour_agent', 'hotel', 'restaurant', 'activity', 'media'].includes(profile.type) && <ProfileCard title={t("service_profile_gate.fields.languages")} subtitle={t("service_profile_gate.hint")}><div id="anchor-languages" /><ProviderLanguages ref={langRef} token={token} editing={isEditing} /></ProfileCard>}

          {activeSection === "documents" && <ProfileCard title={t("certificate", { defaultValue: "Сертификаты и доверие" })} subtitle="Документы повышают доверие к профилю и услугам." action={<span className={certObjectUrl ? "rounded-full bg-emerald-50 px-3 py-1 text-xs font-black text-emerald-700 ring-1 ring-emerald-100" : "rounded-full bg-amber-50 px-3 py-1 text-xs font-black text-amber-700 ring-1 ring-amber-100"}>{certObjectUrl ? "Загружен" : "Нужен"}</span>}>
            <div id="anchor-certificate" />
            {isEditing ? <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-4"><label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-orange-500 px-4 py-2 text-sm font-black text-white transition hover:bg-orange-600"><Upload aria-hidden="true" className="h-4 w-4" />{t("choose_files", { defaultValue: "Выбрать файл" })}<input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={handleCertificateChange} className="hidden" /></label><div className="mt-3 text-sm font-semibold text-slate-500">{newCertificate ? <span className="inline-flex items-center gap-1.5"><FileText aria-hidden="true" className="h-4 w-4" />{t("file_chosen", { defaultValue: "Файл выбран" })}</span> : t("no_files_selected", { defaultValue: "Файл не выбран" })}</div>{newCertificate?.startsWith("data:image") ? <img src={newCertificate} alt="Certificate preview" className="mt-3 h-32 w-32 rounded-2xl border object-cover" /> : null}</div> : certObjectUrl ? <a href={certObjectUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-slate-950 px-4 py-2 text-sm font-black text-white transition hover:bg-slate-800"><Eye aria-hidden="true" className="h-4 w-4" />{t("view_certificate", { defaultValue: "Посмотреть сертификат" })}</a> : <div className="rounded-2xl border border-dashed border-slate-200 p-5 text-center text-sm font-semibold text-slate-400">{t("not_specified", { defaultValue: "Не указан" })}</div>}
          </ProfileCard>}

        </aside>
      </div>

      <div className={activeSection === "reviews" ? "rounded-xl border border-slate-200 bg-white p-4 shadow-sm" : "hidden"}><div className="min-w-0 max-w-full overflow-hidden break-words [text-wrap:pretty] [&_*]:min-w-0 [&_*]:break-words [&_time]:whitespace-nowrap [&_.review-date]:whitespace-nowrap [&_.rv-date]:whitespace-nowrap">{hasProviderId ? <ProviderReviews providerId={providerId} t={t} /> : null}</div></div>
    </div>
  );
};

export default ProviderProfile;
