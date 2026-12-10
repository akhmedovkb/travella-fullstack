import RequestListTools,{useRequestFilters,RequestEmpty} from './RequestListTools';
import RequestTelegramDelivery from './RequestTelegramDelivery';
// src/components/ProviderOutboxList.jsx

import React, { useEffect, useState } from "react";
import axios from "axios";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import ConfirmModal from "./ConfirmModal";

/* helpers */
function formatDate(ts) {
  if (!ts) return "—";
  try {
    const d = new Date(ts);
    return d.toLocaleDateString(undefined, {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return ts;
  }
}
function makeTgHref(v) {
  if (!v) return null;
  let s = String(v).trim();
  s = s.replace(/^@/, "").replace(/^https?:\/\/t\.me\//i, "").replace(/^t\.me\//i, "");
  return `https://t.me/${s}`;
}

export default function ProviderOutboxList({ showHeader = false }) {
  const { t } = useTranslation();

  const [items, setItems] = useState([]);
  const filters=useRequestFilters(items);
  const [loadError,setLoadError]=useState('');
  const [loading, setLoading] = useState(false);
  const [busyDel, setBusyDel] = useState({});
  const [editUI, setEditUI] = useState({ open: false }); // заглушка «Скоро будет»
  const [delUI, setDelUI] = useState({ open: false, id: null, sending: false });

  const token = localStorage.getItem("token");
  const API_BASE = import.meta.env.VITE_API_BASE_URL;
  const config = { headers: { Authorization: `Bearer ${token}` } };

  const load = async () => {
    try {
      setLoading(true);setLoadError('');
      const res = await axios.get(`${API_BASE}/api/requests/provider/outgoing`, config);
      setItems(Array.isArray(res.data?.items) ? res.data.items : []);
    } catch (e) {
      setLoadError(t('supplier_workspace_ui.load_error'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const askEdit = () => setEditUI({ open: true });

  const askDelete = (id) => setDelUI({ open: true, id, sending: false });

  const confirmDelete = async () => {
    if (!delUI.id) return;
    setDelUI((s) => ({ ...s, sending: true }));
    try {
      await axios.delete(`${API_BASE}/api/requests/${delUI.id}`, config);
      setItems((prev) => prev.filter((r) => r.id !== delUI.id));
    } catch (e) {
      console.error("delete request failed:", e?.response?.data || e?.message);
      alert(t("errors.action_failed", { defaultValue: "Не удалось выполнить действие" }));
    } finally {
      setDelUI({ open: false, id: null, sending: false });
    }
  };
  const closeDelete = () => setDelUI({ open: false, id: null, sending: false });

  const statusLabel = (v) => {
    const k = String(v || "new").toLowerCase();
    return (
      {
        new: t("status.new", { defaultValue: "new" }),
        processed: t("status.processed", { defaultValue: "processed" }),
        rejected: t("status.rejected", { defaultValue: "rejected" }),
        active: t("status.active", { defaultValue: "active" }),
      }[k] || v || "—"
    );
  };

  const total = items.length;

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <h3 className="text-2xl font-semibold">
            {t("provider.outbox.title", { defaultValue: "Исходящие запросы" })}
          </h3>
          <span className="ml-1 inline-flex items-center justify-center text-xs font-medium min-w-[20px] h-[20px] px-1 rounded-full bg-gray-100 text-gray-700">
            {total}
          </span>
        </div>
        <button
          onClick={load}
          className="sp-refresh-button"
          disabled={loading}
        >
          {t("common.refresh", { defaultValue: "Обновить" })}
        </button>
      </div>

      <RequestListTools items={items} filters={filters}/>{loadError&&<div role="alert" className="sp-load-error">{loadError}<button type="button" onClick={load}>{t('supplier_workspace_ui.retry')}</button></div>}
      {!loading&&!loadError&&items.length>0&&filters.filtered.length===0&&<RequestEmpty reset={filters.reset}/>}
      {loading && <div className="text-sm text-gray-500">{t("common.loading", { defaultValue: "Загрузка…" })}</div>}

      {!loading && !loadError && items.length === 0 && (
        <div className="text-sm text-gray-500">
          {t("provider.outbox.empty", { defaultValue: "Нет исходящих запросов" })}
        </div>
      )}

      <div className="sp-request-grid">
        {filters.filtered.map((r) => {
          // адресат (куда отправлено)
          const dst =
            r?.recipient || r?.to || r?.provider || r?.agency || r?.company || r?.client || {};
          const profileUrl = dst?.provider_id
            ? `/profile/provider/${dst.provider_id}`
            : dst?.id
            ? `/profile/provider/${dst.id}`
            : null;

          const phone = dst?.phone || r?.phone || null;
          const phoneHref = phone ? `tel:${String(phone).replace(/[^+\d]/g, "")}` : null;

          const tgRaw = dst?.telegram || dst?.social || r?.telegram || null;
          const tgHref = tgRaw ? makeTgHref(tgRaw) : null;
          const tgLabel = tgRaw
            ? "@" + String(tgRaw).trim().replace(/^@/, "").replace(/^https?:\/\/t\.me\//i, "").replace(/^t\.me\//i, "")
            : null;

          const serviceTitle =
            r?.service?.title || r?.service_title || r?.title || t("common.request", { defaultValue: "Запрос" });
          const created = r?.created_at ? formatDate(r.created_at) : "";

          const tkey = String(dst?.type || "").toLowerCase();
          const typeLabel =
            tkey === "client"
              ? t("roles.client", { defaultValue: "Клиент" })
              : ["agent", "guide", "transport", "hotel"].includes(tkey)
              ? t(`provider.types.${tkey}`, {
                  defaultValue: { agent: "Турагент", guide: "Гид", transport: "Транспорт", hotel: "Отель" }[tkey],
                })
              : dst?.type;

          return (
            <div key={r.id} className="sp-request-card">
              <div className="sp-request-identity"><span>#{r.id}</span><span>{created}</span></div>
              <div className="sp-request-title">{serviceTitle}</div>
              <RequestTelegramDelivery requestId={r.id} delivery={r.telegram_delivery} />

              {/* Кому */}
              <div className="mt-2 text-sm text-gray-700 min-w-0">
                <div className="flex items-center gap-2">
                  {profileUrl ? (
                    <Link to={profileUrl} className="underline hover:no-underline truncate block max-w-full">
                      {dst?.name || dst?.title || "—"}
                    </Link>
                  ) : (
                    <span className="truncate">{dst?.name || dst?.title || "—"}</span>
                  )}
                  {!!dst?.type && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-slate-50 border border-slate-200 text-slate-700">
                      {typeLabel}
                    </span>
                  )}
                </div>

                <div className="flex gap-4 mt-1">
                  {phoneHref ? (
                    <a className="hover:underline break-all" href={phoneHref}>
                      {phone}
                    </a>
                  ) : (
                    <span className="text-gray-400">—</span>
                  )}
                  {tgHref ? (
                    <a className="hover:underline break-all" href={tgHref} target="_blank" rel="noopener noreferrer">
                      {tgLabel}
                    </a>
                  ) : (
                    <span className="text-gray-400">—</span>
                  )}
                </div>
              </div>

              <div className="text-sm text-gray-500 mt-1">
                {t("common.status", { defaultValue: "Статус" })}: {statusLabel(r?.status)}
              </div>


              {!!r?.note && (
                <div className="text-sm text-gray-600 mt-2 whitespace-pre-wrap break-words">
                  {t("common.comment", { defaultValue: "Комментарий" })}: {r.note}
                </div>
              )}

              {/* действия */}
              <div className="mt-3 flex gap-2">

                <button
                  onClick={() => askDelete(r.id)}
                  disabled={!!busyDel[r.id]}
                  className="px-3 py-1.5 rounded border text-red-600 hover:bg-red-50 disabled:opacity-60"
                >
                  {t("delete", { defaultValue: "Удалить" })}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Заглушка «Править» — одна кнопка ОК */}
      <ConfirmModal
        open={editUI.open}
        title={t("provider.outbox.edit_soon_title", {
          defaultValue: "Подтвердите действие на travella.uz",
        })}
        message={t("provider.outbox.edit_soon_msg", {
          defaultValue: "Редактирование скоро будет",
        })}
        confirmLabel={t("ok", { defaultValue: "OK" })}
        hideCancel
        onClose={() => setEditUI({ open: false })}
      />

      {/* Удаление */}
      <ConfirmModal
        open={delUI.open}
        title={t("provider.outbox.confirm_delete_title", { defaultValue: "Удалить запрос?" })}
        message={t("provider.outbox.confirm_delete_msg", {
          defaultValue: "Удалить этот быстрый запрос без возможности восстановления?",
        })}
        confirmLabel={t("delete", { defaultValue: "Удалить" })}
        cancelLabel={t("cancel", { defaultValue: "Отмена" })}
        danger
        busy={delUI.sending}
        onConfirm={confirmDelete}
        onClose={closeDelete}
      />
    </div>
  );
}
