// src/pages/ProviderFavorites.jsx
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiPost } from "../api";
import { apiProviderFavorites, apiToggleProviderFavorite } from "../api/providerFavorites";
import ServiceCard from "../components/ServiceCard";
import QuickRequestModal from "../components/QuickRequestModal";
import { tSuccess, tInfo, tError } from "../shared/toast";
import "./ProviderFavorites.css";

// роль здесь всегда провайдер
const __viewerRole = "provider";

export default function ProviderFavorites() {
  const { t } = useTranslation();

  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState([]);
  const [favIds, setFavIds] = useState(new Set()); // Set<string>
  const [now] = useState(Date.now());

  // quick request modal
  const [qrOpen, setQrOpen] = useState(false);
  const [qrServiceId, setQrServiceId] = useState(null);
  const [qrProviderId, setQrProviderId] = useState(null);
  const [qrServiceTitle, setQrServiceTitle] = useState("");

  const openQuickRequest = (serviceId, providerId, serviceTitle) => {
    setQrServiceId(serviceId);
    setQrProviderId(providerId || null);
    setQrServiceTitle(serviceTitle || "");
    setQrOpen(true);
  };

  const submitQuickRequest = async (note) => {
    try {
      await apiPost('/api/requests',{service_id:qrServiceId,note:note||undefined,source:'provider_favorites'},'provider');
      tSuccess(t('messages.request_sent',{defaultValue:'Запрос отправлен'}));
      window.dispatchEvent(new CustomEvent('request:created',{detail:{service_id:qrServiceId,title:qrServiceTitle}}));
      setQrOpen(false);setQrServiceId(null);setQrProviderId(null);setQrServiceTitle('');
    }catch(error){
      const code=error?.data?.error||error?.code;
      if(code==='request_already_sent'){tInfo(t('errors.request_already_sent',{defaultValue:'Вы уже отправляли этот запрос'}));return;}
      if(code==='self_request_forbidden'){tInfo(t('errors.self_request_forbidden',{defaultValue:'Нельзя отправить запрос самому себе'}));return;}
      if(error?.status===401||error?.status===403){tInfo(t('auth.login_required',{defaultValue:'Войдите, чтобы отправить запрос'}));return;}
      tError(t('errors.request_send',{defaultValue:'Не удалось отправить запрос. Попробуйте ещё раз'}));
    }
  };

  // load favorites
  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const list = await apiProviderFavorites();
        const arr = Array.isArray(list) ? list : [];
        setItems(arr);
        const ids = arr
          .map((x) => x?.service_id ?? x?.service?.id ?? x?.id)
          .filter(Boolean)
          .map(String);
        setFavIds(new Set(ids));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // toggle/remove
  const toggleFavorite = async (serviceId) => {
    const key = String(serviceId);
    const flipTo = !favIds.has(key); // оптимистично перевернём

    setFavIds((prev) => {
      const next = new Set(prev);
      if (flipTo) next.add(key);
      else next.delete(key);
      return next;
    });

    if (!flipTo) {
      // если сняли избранное — сразу убираем карточку из списка
      setItems((prev) => prev.filter((x) => String(x?.service_id ?? x?.service?.id ?? x?.id) !== key));
    }

    try {
      const res = await apiToggleProviderFavorite(serviceId);

      // если сервер сказал иначе — синхронизируем
      if (typeof res?.added === "boolean" && res.added !== flipTo) {
        setFavIds((prev) => {
          const next = new Set(prev);
          if (res.added) next.add(key);
          else next.delete(key);
          return next;
        });
        if (!res.added) {
          setItems((prev) => prev.filter((x) => String(x?.service_id ?? x?.service?.id ?? x?.id) !== key));
        }
      }

      // обновим бейдж в Header.jsx
      window.dispatchEvent(new Event("provider:favorites:changed"));

      (res?.added ? tSuccess : tInfo)(
        res?.added
          ? t("favorites.added_toast", { defaultValue: "Добавлено в избранное" })
          : t("favorites.removed_toast", { defaultValue: "Удалено из избранного" }),
        { autoClose: 1800, toastId: `fav-${serviceId}-${res?.added ? "add" : "rem"}` }
      );
    } catch {
      // откат при ошибке
      setFavIds((prev) => {
        const next = new Set(prev);
        if (flipTo) next.delete(key);
        else next.add(key);
        return next;
      });

      // универсальный ключ ошибки, чтобы не плодить разных
      tError(t("toast.favoriteError", { defaultValue: "Не удалось изменить избранное" }), { autoClose: 1800 });
    }
  };

  return (
    <div className="provider-favorites mx-auto min-w-0 max-w-7xl py-3 sm:p-4 md:p-6">
      <h2 className="text-xl font-semibold mb-4">
        {t("nav.favorites", { defaultValue: "Избранное" })}
      </h2>

      <div className="rounded-xl border bg-white p-2 shadow sm:p-6">
        {loading && <div className="text-gray-500">{t("common.loading", { defaultValue: "Загрузка…" })}</div>}

        {!loading && !items.length && (
          <div className="text-gray-500">{t("favorites.empty", { defaultValue: "Пусто" })}</div>
        )}

        {!loading && !!items.length && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {items.map((it) => {
              const id = String(it?.service_id ?? it?.service?.id ?? it?.id);
              return (
                <ServiceCard
                  key={id}
                  item={it}
                  viewerRole={__viewerRole}
                  favoriteIds={favIds}
                  onToggleFavorite={toggleFavorite}
                  onQuickRequest={openQuickRequest}
                  now={now}
                />
              );
            })}
          </div>
        )}
      </div>

      <QuickRequestModal serviceTitle={qrServiceTitle} open={qrOpen} onClose={() => setQrOpen(false)} onSubmit={submitQuickRequest} />
    </div>
  );
}
