import {donasLabel} from '../../utils/donasLabels';
// frontend/src/pages/admin/DonasDosasFinanceMonths.jsx

import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost, apiPut, getAuthHeaders } from "../../api";

function getApiBase() {
  const env =
    (import.meta?.env?.VITE_API_BASE_URL || import.meta?.env?.VITE_API_URL || "").trim();
  const runtime =
    (typeof window !== "undefined" && window.frontend && window.frontend.API_BASE) || "";
  return (env || runtime).replace(/\/+$/, "");
}
function buildUrl(path) {
  const base = getApiBase();
  const p = path.startsWith("/") ? path : `/${path}`;
  const baseNoSlash = String(base || "").replace(/\/+$/, "");
  if (baseNoSlash.endsWith("/api") && p.startsWith("/api/")) {
    return `${baseNoSlash}${p.slice(4)}`;
  }
  return `${baseNoSlash}${p}`;
}
async function downloadCsv(path, filename) {
  const res = await fetch(buildUrl(path), {
    method: "GET",
    headers: { ...getAuthHeaders(), Accept: "text/csv" },
    credentials: "include",
  });
  if (!res.ok) {
    let msg = res.statusText || `HTTP ${res.status}`;
    try {
      const t = await res.text();
      msg = t || msg;
    } catch {}
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename || "export.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function toNum(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
}
function money(n) {
  return Math.round(toNum(n)).toLocaleString("ru-RU");
}

/**
 * ✅ FIX: robust YM extractor
 * - supports: "YYYY-MM", "YYYY-MM-DD", ISO strings, Date objects, timestamps
 * - never throws; returns "" only if truly невозможно определить
 */
function ymFromDateLike(x) {
  if (!x && x !== 0) return "";

  // Date object (local getters)
  if (x instanceof Date && !Number.isNaN(x.getTime())) {
    const y = x.getFullYear();
    const m = String(x.getMonth() + 1).padStart(2, "0");
    return `${y}-${m}`;
  }

  // timestamp number (local getters)
  if (typeof x === "number" && Number.isFinite(x)) {
    const d = new Date(x);
    if (!Number.isNaN(d.getTime())) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      return `${y}-${m}`;
    }
  }

  const s = String(x || "").trim();
  if (!s) return "";

  // already YM
  if (/^\d{4}-\d{2}$/.test(s)) return s;

  // ✅ if it contains time (ISO datetime) → parse, don't slice
  if (s.includes("T")) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      return `${y}-${m}`;
    }
  }

  // date-only YYYY-MM-DD → safe slice
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.slice(0, 7);

  // fallback parse
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    return `${y}-${m}`;
  }

  return "";
}

function isLocked(notes) {
  return String(notes || "").toLowerCase().includes("#locked");
}
function emptyDraft(ym) {
  return {
    month: ym,
    // ⚠️ revenue/cogs в Months теперь read-only (из Sales)
    revenue: 0,
    cogs: 0,

    opex: 0,
    capex: 0,
    loan_paid: 0,
    cash_end: 0,
    notes: "",
    _diff: null,
  };
}
function diffBadgeClass(v) {
  const n = toNum(v);
  if (n > 0) return "bg-red-50 text-red-700 border-red-200";
  if (n < 0) return "bg-green-50 text-green-700 border-green-200";
  return "bg-gray-50 text-gray-700 border-gray-200";
}

export default function DonasDosasFinanceMonths() {
  const [settings, setSettings] = useState(null);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");

  const [newMonth, setNewMonth] = useState(""); // YYYY-MM
  const [editYm, setEditYm] = useState("");
  const [draft, setDraft] = useState(emptyDraft(""));

  // preview state (оставляем как есть; backend может быть не реализован)
  const [previewScope, setPreviewScope] = useState("single"); // single | upto
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Audit state (оставляем как есть)
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditMode, setAuditMode] = useState("all"); // all | month
  const [auditItems, setAuditItems] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditErr, setAuditErr] = useState("");
  const [auditLimit, setAuditLimit] = useState(200);

  const [exporting, setExporting] = useState(false);

  async function load() {
    setLoading(true);
    setErr("");
    try {
      const s = await apiGet("/api/admin/donas/finance/settings");
      setSettings((s && (s.settings || s)) || null);

      const m = await apiGet("/api/admin/donas/finance/months");
      const arr = Array.isArray(m) ? m : Array.isArray(m?.months) ? m.months : [];
      setRows(arr);
    } catch (e) {
      setErr(e?.data?.error || e?.message || "Не удалось загрузить месяцы");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const currency = settings?.currency || "UZS";

  const sorted = useMemo(() => {
    const a = Array.isArray(rows) ? rows.slice() : [];
    // ✅ FIX: sort by normalized YM (not by raw month string/date)
    a.sort((x, y) => {
      const ax = ymFromDateLike(x?.month);
      const ay = ymFromDateLike(y?.month);
      return String(ax).localeCompare(String(ay));
    });
    return a;
  }, [rows]);

  async function syncFromPurchases() {
    try {
      setSaving(true);
      setErr("");
      await apiPost("/api/admin/donas/finance/months/sync", {});
      setOk("Итоги по месяцам обновлены ✅");
      setTimeout(() => setOk(""), 2000);
      await load();
    } catch (e) {
      setErr(e?.data?.error || e?.message || "Не удалось собрать итоги");
    } finally {
      setSaving(false);
    }
  }

  async function exportMonthsCsv() {
    try {
      setExporting(true);
      setErr("");
      const name = `donas_finance_months_${new Date().toISOString().slice(0, 10)}.csv`;
      await downloadCsv("/api/admin/donas/finance/months/export.csv", name);
      setOk("Таблица скачана ✅");
      setTimeout(() => setOk(""), 1500);
    } catch (e) {
      setErr(e?.message || "Не удалось скачать таблицу");
    } finally {
      setExporting(false);
    }
  }

  async function exportAuditCsv() {
    try {
      setExporting(true);
      setErr("");
      const q =
        auditMode === "month" && editYm
          ? `/api/admin/donas/finance/months/${encodeURIComponent(
              editYm
            )}/audit/export.csv?limit=${encodeURIComponent(auditLimit)}`
          : `/api/admin/donas/finance/audit/export.csv?limit=${encodeURIComponent(auditLimit)}`;
      const name = `donas_finance_audit_${new Date().toISOString().slice(0, 10)}.csv`;
      await downloadCsv(q, name);
      setOk("История скачана ✅");
      setTimeout(() => setOk(""), 1500);
    } catch (e) {
      setErr(e?.message || "Не удалось скачать историю");
    } finally {
      setExporting(false);
    }
  }

  async function loadAuditAll() {
    try {
      setAuditLoading(true);
      setAuditErr("");
      const r = await apiGet(
        `/api/admin/donas/finance/audit?limit=${encodeURIComponent(auditLimit)}`
      );
      // бэк в текущем контроллере возвращает array, не {items}
      setAuditItems(Array.isArray(r) ? r : Array.isArray(r?.items) ? r.items : []);
    } catch (e) {
      setAuditErr(e?.data?.error || e?.message || "Не удалось загрузить историю");
    } finally {
      setAuditLoading(false);
    }
  }

  async function loadAuditForMonth(ym) {
    try {
      setAuditLoading(true);
      setAuditErr("");
      const r = await apiGet(
        `/api/admin/donas/finance/months/${encodeURIComponent(
          ym
        )}/audit?limit=${encodeURIComponent(auditLimit)}`
      );
      setAuditItems(Array.isArray(r) ? r : Array.isArray(r?.items) ? r.items : []);
    } catch (e) {
      setAuditErr(e?.data?.error || e?.message || "Не удалось загрузить историю месяца");
    } finally {
      setAuditLoading(false);
    }
  }

  useEffect(() => {
    if (!auditOpen) return;
    if (auditMode === "month" && editYm) loadAuditForMonth(editYm);
    else loadAuditAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auditOpen, auditMode, editYm, auditLimit]);

  async function addMonth() {
    if (!newMonth || !/^\d{4}-\d{2}$/.test(newMonth)) {
      setErr("Введите месяц в формате ГГГГ-ММ, например 2026-11.");
      return;
    }
    try {
      setSaving(true);
      setErr("");

      // ✅ чисто: создаём месяц пустым; revenue/cogs будут auto из Sales
      await apiPut(`/api/admin/donas/finance/months/${newMonth}`, {
        loan_paid: 0,
        notes: "",
      });

      setNewMonth("");
      setOk("Месяц добавлен ✅");
      setTimeout(() => setOk(""), 2000);
      await load();
    } catch (e) {
      setErr(e?.data?.error || e?.message || "Не удалось добавить месяц");
    } finally {
      setSaving(false);
    }
  }

  function startEdit(r) {
    const ym = ymFromDateLike(r.month);
    setEditYm(ym);

    setDraft({
      month: ym, // ✅ FIX: store ym explicitly, not raw month
      // ✅ показываем в форме, но не даём редактировать
      revenue: toNum(r.revenue),
      cogs: toNum(r.cogs),
      opex: toNum(r.opex),
      capex: toNum(r.capex),
      loan_paid: toNum(r.loan_paid),
      cash_end: toNum(r.cash_end),
      notes: String(r.notes || ""),
      _diff: r._diff || null,
    });

    setPreview(null);
    setErr("");
    setOk("");
  }

  function stopEdit() {
    setEditYm("");
    setDraft(emptyDraft(""));
    setPreview(null);
    setPreviewScope("single");
  }

  async function saveDraft() {
    if (!editYm) return;

    // locked — read-only
    if (isLocked(draft.notes)) {
      setErr("Закрытый месяц доступен только для просмотра. Откройте его для правок или пересчитайте итоги.");
      return;
    }

    if (String(draft.notes || "").toLowerCase().includes("#locked")) {
      setErr("Чтобы закрыть месяц, используйте кнопку «Закрыть месяц», а не служебную отметку в примечании.");
      return;
    }

    try {
      setSaving(true);
      setErr("");

      // ✅ CLEAN: сохраняем только loan_paid + notes
      await apiPut(`/api/admin/donas/finance/months/${editYm}`, {
        loan_paid: toNum(draft.loan_paid),
        notes: String(draft.notes || ""),
      });

      setOk("Сохранено ✅");
      setTimeout(() => setOk(""), 1500);
      await load();
    } catch (e) {
      setErr(e?.data?.error || e?.message || "Не удалось сохранить месяц");
    } finally {
      setSaving(false);
    }
  }

  async function lockMonth() {
    if (!editYm) return;
    try {
      setSaving(true);
      setErr("");
      await apiPost(`/api/admin/donas/finance/months/${editYm}/lock`, {});
      setOk("Месяц закрыт, итоги зафиксированы ✅");
      setTimeout(() => setOk(""), 1500);
      await load();
      stopEdit();
    } catch (e) {
      setErr(e?.data?.error || e?.message || "Не удалось закрыть месяц");
    } finally {
      setSaving(false);
    }
  }

  async function lockUpTo() {
    if (!editYm) return;
    try {
      setSaving(true);
      setErr("");
      const r = await apiPost(`/api/admin/donas/finance/months/${editYm}/lock-up-to`, {});
      // ✅ бэк возвращает { locked: N }
      const cnt = r?.locked ?? r?.lockedCount ?? 0;
      setOk(`Месяцев закрыто ✅: ${cnt}`);
      setTimeout(() => setOk(""), 1500);
      await load();
      stopEdit();
    } catch (e) {
      setErr(e?.data?.error || e?.message || "Не удалось закрыть период");
    } finally {
      setSaving(false);
    }
  }

  async function unlockMonth() {
    if (!editYm) return;
    try {
      setSaving(true);
      setErr("");
      await apiPost(`/api/admin/donas/finance/months/${editYm}/unlock`, {});
      setOk("Месяц открыт для правок и автоматического обновления ✅");
      setTimeout(() => setOk(""), 1500);
      await load();
      stopEdit();
    } catch (e) {
      setErr(e?.data?.error || e?.message || "Не удалось открыть месяц для правок");
    } finally {
      setSaving(false);
    }
  }

  async function resnapshotMonth() {
    if (!editYm) return;
    try {
      setSaving(true);
      setErr("");
      await apiPost(`/api/admin/donas/finance/months/${editYm}/resnapshot`, {});
      setOk("Итоги пересчитаны по закупкам и продажам ✅");
      setTimeout(() => setOk(""), 1500);
      await load();
      stopEdit();
    } catch (e) {
      setErr(e?.data?.error || e?.message || "Не удалось пересчитать месяц");
    } finally {
      setSaving(false);
    }
  }

  // bulk re-snapshot (в UI оставляем; если backend нет — будет 404)
  async function resnapshotUpTo() {
    if (!editYm) return;
    try {
      setSaving(true);
      setErr("");
      const r = await apiPost(`/api/admin/donas/finance/months/${editYm}/resnapshot-up-to`, {});
      const cnt = r?.updatedCount ?? r?.updated ?? 0;
      setOk(`Закрытых месяцев пересчитано ✅: ${cnt}`);
      setTimeout(() => setOk(""), 1500);
      await load();
      stopEdit();
    } catch (e) {
      setErr(e?.data?.error || e?.message || "Не удалось пересчитать период");
    } finally {
      setSaving(false);
    }
  }

  async function loadLockPreview(scope) {
    if (!editYm) return;
    try {
      setPreviewLoading(true);
      setErr("");
      const r = await apiGet(
        `/api/admin/donas/finance/months/${editYm}/lock-preview?scope=${encodeURIComponent(scope)}`
      );
      setPreview(r || null);
    } catch (e) {
      setErr(e?.data?.error || e?.message || "Не удалось подготовить проверку закрытия");
    } finally {
      setPreviewLoading(false);
    }
  }

  async function loadResnapshotPreview() {
    if (!editYm) return;
    try {
      setPreviewLoading(true);
      setErr("");
      const r = await apiGet(
        `/api/admin/donas/finance/months/${editYm}/resnapshot-up-to-preview`
      );
      setPreview(r || null);
    } catch (e) {
      setErr(e?.data?.error || e?.message || "Не удалось подготовить проверку пересчёта");
    } finally {
      setPreviewLoading(false);
    }
  }

  const viewRows = useMemo(() => {
    return sorted
      .map((r, idx) => {
        const revenue = toNum(r.revenue);
        const cogs = toNum(r.cogs);
        const opex = toNum(r.opex);
        const capex = toNum(r.capex);
        const loan_paid = toNum(r.loan_paid);

        const gp = revenue - cogs;
        const netOp = gp - opex;
        const cf = netOp - loan_paid - capex;

        const ym = ymFromDateLike(r.month);

        return {
          ...r,
          _ym: ym,
          _idx: idx,
          _locked: isLocked(r.notes),
          _calc: { gp, netOp, cf },
        };
      })
      // ✅ Safety: drop rows where ym can't be determined (prevents empty keys)
      .filter((r) => !!r._ym);
  }, [sorted]);

  const draftLocked = isLocked(draft.notes);

  // ✅ tooltips for table headers (red rectangle #1)
  const TT = {
    revenue: "Выручка за месяц автоматически суммируется по продажам.",
    cogs: "Себестоимость проданного автоматически суммируется по продажам.",
    opex: "Текущие расходы автоматически суммируются по соответствующим закупкам.",
    capex: "Капитальные расходы автоматически суммируются по соответствующим закупкам.",
    loan: "Выплаты по кредиту за месяц вводятся вручную.",
    cf: "Денежный поток = выручка − себестоимость − текущие расходы − капитальные расходы − выплаты по кредиту.",
    cashEnd:
      "Остаток на конец месяца = остаток предыдущего месяца плюс денежный поток текущего.",
    diff:
      "Отклонения по текущим и капитальным расходам, если для них доступна проверка.",
    notes:
      "Примечание к месяцу. У закрытого месяца итоги зафиксированы, а правки и пересчёт ограничены.",
  };

  return (
    <div className="max-w-6xl mx-auto space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Dona’s Dosas — Месяцы</h1>
          <p className="text-sm text-gray-600">
            Итоги по месяцам и остаток денег (валюта: {currency})
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            className="px-3 py-2 rounded-lg border bg-white hover:bg-gray-50"
            onClick={syncFromPurchases}
            disabled={loading || saving}
            title="Создаёт и обновляет месяцы по продажам и закупкам, затем пересчитывает остатки денег."
          >
            Собрать итоги
          </button>

          <button
            type="button"
            className="px-3 py-2 rounded-lg border bg-white hover:bg-gray-50 disabled:opacity-50"
            onClick={exportMonthsCsv}
            disabled={loading || saving || exporting}
            title="Скачать таблицу месяцев: выручка, себестоимость, расходы, выплаты по кредиту, остаток денег и примечания."
          >
            {exporting ? "Подготовка файла…" : "Скачать CSV"}
          </button>

          <button
            type="button"
            className={[
              "px-3 py-2 rounded-lg border transition",
              auditOpen ? "bg-black text-white border-black" : "bg-white hover:bg-gray-50",
            ].join(" ")}
            onClick={() => setAuditOpen((v) => !v)}
            disabled={loading || saving}
            title="История правок, закрытия и открытия месяцев, пересчёта и обновления итогов."
          >
            История изменений
          </button>

          <button
            type="button"
            className="px-3 py-2 rounded-lg border bg-white hover:bg-gray-50"
            onClick={load}
            disabled={loading || saving}
            title="Перезагрузить данные месяцев."
          >
            Обновить
          </button>
        </div>
      </div>

      {(err || ok) && (
        <div className="space-y-2">
          {err && (
            <div className="p-3 rounded-xl bg-red-50 text-red-700 border border-red-200">
              {err}
            </div>
          )}
          {ok && (
            <div className="p-3 rounded-xl bg-green-50 text-green-700 border border-green-200">
              {ok}
            </div>
          )}
        </div>
      )}

      <div className="border rounded-2xl bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="text-sm text-gray-600">
            Автоматически: <b>Выручка и себестоимость</b> из продаж, <b>Текущие и капитальные расходы</b> из закупок. Закрытые месяцы сохраняют зафиксированные итоги.
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs text-gray-600">
              <div className="mb-1">Добавить месяц (ГГГГ-ММ)</div>
              <div className="flex items-center gap-2">
                <input
                  className="border rounded-lg px-3 py-2 bg-white"
                  value={newMonth}
                  onChange={(e) => setNewMonth(e.target.value)}
                  placeholder="2026-01"
                  disabled={saving}
                  title="Добавляет месяц. Выручка, себестоимость и расходы подставляются автоматически."
                />
                <button
                  type="button"
                  className="px-3 py-2 rounded-lg bg-black text-white hover:bg-gray-900 disabled:opacity-50"
                  onClick={addMonth}
                  disabled={saving}
                  title="Создать месяц. Затем можно собрать или пересчитать итоги по продажам и закупкам."
                >
                  Добавить
                </button>
              </div>
            </label>
          </div>
        </div>

        <div className="overflow-auto border rounded-xl">
          <table role="table" data-mobile-cards="true" className="min-w-[1100px] w-full text-sm">
            <thead role="rowgroup" className="bg-gray-50 text-gray-600">
              <tr role="row">
                <th role="columnheader" scope="col" className="text-left px-3 py-2" title="Месяц в формате ГГГГ-ММ">
                  Месяц
                </th>

                <th role="columnheader" scope="col" className="text-right px-3 py-2" title={TT.revenue}>
                  Выручка
                </th>
                <th role="columnheader" scope="col" className="text-right px-3 py-2" title={TT.cogs}>
                  Себестоимость
                </th>
                <th role="columnheader" scope="col" className="text-right px-3 py-2" title={TT.opex}>
                  Текущие расходы
                </th>
                <th role="columnheader" scope="col" className="text-right px-3 py-2" title={TT.capex}>
                  Капитальные расходы
                </th>
                <th role="columnheader" scope="col" className="text-right px-3 py-2" title={TT.loan}>
                  Выплаты по кредиту
                </th>
                <th role="columnheader" scope="col" className="text-right px-3 py-2" title={TT.cf}>
                  Денежный поток
                </th>
                <th role="columnheader" scope="col" className="text-right px-3 py-2" title={TT.cashEnd}>
                  Остаток на конец месяца
                </th>
                <th role="columnheader" scope="col" className="text-left px-3 py-2" title={TT.diff}>
                  Отклонения по расходам
                </th>
                <th role="columnheader" scope="col" className="text-left px-3 py-2" title={TT.notes}>
                  Примечание
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {viewRows.map((r) => {
                const ym = r._ym; // ✅ use normalized ym
                const locked = r._locked;

                const dO = toNum(r?._diff?.opex);
                const dC = toNum(r?._diff?.capex);

                return (
                  <tr role="row"
                    key={ym} // ✅ never empty now
                    className={[
                      "border-t hover:bg-gray-50 cursor-pointer",
                      locked ? "bg-gray-50/40" : "",
                    ].join(" ")}
                    onClick={() => startEdit(r)}
                    title="Открыть правки, закрытие месяца и пересчёт итогов."
                  >
                    <td role="cell" data-label="Месяц" className="px-3 py-2 font-medium">
                      <div className="flex items-center gap-2">
                        <span>{ym}</span><button type="button" className="tk-mobile-row-action" onClick={event=>{event.stopPropagation();startEdit(r);}}>Редактировать месяц</button>
                        {locked && (
                          <span
                            className="text-[10px] px-2 py-0.5 rounded-full border bg-white"
                            title="Месяц закрыт: итоги зафиксированы."
                          >
                            Закрыт
                          </span>
                        )}
                      </div>
                    </td>
                    <td role="cell" data-label="Выручка" className="px-3 py-2 text-right">{money(r.revenue)}</td>
                    <td role="cell" data-label="Себестоимость" className="px-3 py-2 text-right">{money(r.cogs)}</td>
                    <td role="cell" data-label="Текущие расходы" className="px-3 py-2 text-right">{money(r.opex)}</td>
                    <td role="cell" data-label="Капитальные расходы" className="px-3 py-2 text-right">{money(r.capex)}</td>
                    <td role="cell" data-label="Выплаты по кредиту" className="px-3 py-2 text-right">{money(r.loan_paid)}</td>
                    <td role="cell" data-label="Денежный поток" className="px-3 py-2 text-right">{money(r._calc?.cf)}</td>
                    <td role="cell" data-label="Остаток денег" className="px-3 py-2 text-right font-semibold">{money(r.cash_end)}</td>
                    <td role="cell" data-label="Отклонения по расходам" className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={[
                            "text-[11px] px-2 py-0.5 rounded-full border",
                            diffBadgeClass(dO),
                          ].join(" ")}
                          title="Проверка отклонений по текущим расходам."
                        >
                          Текущие {dO === 0 ? "0" : (dO > 0 ? "+" : "") + money(dO)}
                        </span>
                        <span
                          className={[
                            "text-[11px] px-2 py-0.5 rounded-full border",
                            diffBadgeClass(dC),
                          ].join(" ")}
                          title="Проверка отклонений по капитальным расходам."
                        >
                          Капитальные {dC === 0 ? "0" : (dC > 0 ? "+" : "") + money(dC)}
                        </span>
                      </div>
                    </td>
                    <td role="cell" data-label="Примечание" className="px-3 py-2 text-xs text-gray-600 max-w-[260px] truncate">
                      {String(r.notes || "")}
                    </td>
                  </tr>
                );
              })}

              {loading && (
                <tr role="row">
                  <td role="cell" colSpan={10} className="px-3 py-6 text-center text-gray-500">
                    Загрузка…
                  </td>
                </tr>
              )}

              {!loading && viewRows.length === 0 && (
                <tr role="row">
                  <td role="cell" colSpan={10} className="px-3 py-6 text-center text-gray-500">
                    Месяцев пока нет. Добавьте месяц или нажмите «Собрать итоги».
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* остальная часть файла без изменений */}

        {auditOpen && (
          <div className="border rounded-2xl bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold">История изменений</div>
                <div className="text-xs text-gray-500">
                  {auditMode === "month" && editYm ? `Месяц: ${editYm}` : "Все месяцы"}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  className="border rounded-lg px-2 py-2 text-sm bg-white"
                  value={auditMode}
                  onChange={(e) => setAuditMode(e.target.value)}
                  title="Показать историю всех месяцев или только выбранного."
                >
                  <option value="all">Все</option>
                  <option value="month" disabled={!editYm}>
                    Выбранный месяц
                  </option>
                </select>

                <input aria-label="Все или выбранный месяц"
                  className="border rounded-lg px-2 py-2 text-sm bg-white w-24"
                  value={auditLimit}
                  onChange={(e) =>
                    setAuditLimit(Math.min(500, Math.max(1, Number(e.target.value || 200))))
                  }
                  inputMode="numeric"
                  placeholder="Количество записей"
                  title="Количество записей истории, не более 500."
                />

                <button
                  type="button"
                  className="px-3 py-2 rounded-lg border bg-white hover:bg-gray-50"
                  onClick={() =>
                    auditMode === "month" && editYm ? loadAuditForMonth(editYm) : loadAuditAll()
                  }
                  disabled={auditLoading}
                  title="Обновить историю изменений."
                >
                  {auditLoading ? "Загрузка…" : "Обновить данные"}
                </button>

                <button
                  type="button"
                  className="px-3 py-2 rounded-lg border bg-white hover:bg-gray-50 disabled:opacity-50"
                  onClick={exportAuditCsv}
                  disabled={exporting}
                  title="Скачать историю изменений в CSV."
                >
                  Скачать историю (CSV)
                </button>
              </div>
            </div>

            {auditErr && (
              <div className="p-3 rounded-xl bg-red-50 text-red-700 border border-red-200">
                {auditErr}
              </div>
            )}

            <div className="overflow-auto border rounded-xl">
              <table role="table" data-mobile-cards="true" className="min-w-[900px] w-full text-sm">
                <thead role="rowgroup" className="bg-gray-50 text-gray-600">
                  <tr role="row">
                    <th role="columnheader" scope="col" className="text-left px-3 py-2">Время</th>
                    <th role="columnheader" scope="col" className="text-left px-3 py-2">Действие</th>
                    <th role="columnheader" scope="col" className="text-left px-3 py-2">Месяц</th>
                    <th role="columnheader" scope="col" className="text-left px-3 py-2">Автор</th>
                    <th role="columnheader" scope="col" className="text-left px-3 py-2">Изменения</th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {auditItems.map((it) => {
                    const actor = [it.actor_name, it.actor_email].filter(Boolean).join(" / ");
                    const diffKeys = Object.keys(it.diff || {});
                    return (
                      <tr role="row" key={it.id || `${it.month}-${it.updated_at}`} className="border-t">
                        <td role="cell" data-label="Время" className="px-3 py-2 whitespace-nowrap text-xs text-gray-500">
                          {String(it.created_at || it.updated_at || "")
                            .replace("T", " ")
                            .slice(0, 19)}
                        </td>
                        <td role="cell" data-label="Действия" className="px-3 py-2 font-medium">{donasLabel(it.action || "-")}</td>
                        <td role="cell" data-label="Месяц" className="px-3 py-2">{it.ym || it.month || ""}</td>
                        <td role="cell" data-label="Автор" className="px-3 py-2 text-xs text-gray-600">{actor || "-"}</td>
                        <td role="cell" data-label="Изменения" className="px-3 py-2 text-xs">
                          {diffKeys.length ? diffKeys.map(donasLabel).join(", ") : "-"}
                        </td>
                      </tr>
                    );
                  })}
                  {!auditItems.length && (
                    <tr role="row">
                      <td role="cell" colSpan={5} className="px-3 py-6 text-center text-gray-500">
                        Изменений пока нет.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {editYm && (
          <div className="border rounded-2xl p-4 space-y-4 bg-white">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">Редактирование месяца: {editYm}</div>
                <div className="text-xs text-gray-500">
                  {draftLocked
                    ? "Закрытый месяц нельзя изменить обычным сохранением. Откройте его для правок или пересчитайте итоги."
                    : "Можно изменить выплату по кредиту и примечание. Выручка и себестоимость берутся из продаж, расходы — из закупок."}
                </div>
              </div>

              {/* ✅ tooltips for action buttons (red rectangle #2) */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="px-3 py-2 rounded-lg border bg-white hover:bg-gray-50"
                  onClick={() => {
                    setPreviewScope("single");
                    loadLockPreview("single");
                  }}
                  disabled={saving || previewLoading}
                  title="Показывает результат закрытия месяца без изменения данных."
                >
                  {previewLoading && previewScope === "single" ? "Подготовка…" : "Проверить закрытие месяца"}
                </button>

                <button
                  type="button"
                  className="px-3 py-2 rounded-lg border bg-white hover:bg-gray-50"
                  onClick={() => {
                    setPreviewScope("upto");
                    loadLockPreview("upto");
                  }}
                  disabled={saving || previewLoading}
                  title="Показывает месяцы, которые будут закрыты до выбранного включительно. Данные не меняются."
                >
                  {previewLoading && previewScope === "upto" ? "Подготовка…" : "Проверить закрытие периода"}
                </button>

                <button
                  type="button"
                  className="px-3 py-2 rounded-lg border bg-white hover:bg-gray-50"
                  onClick={loadResnapshotPreview}
                  disabled={saving || previewLoading}
                  title="Показывает месяцы, которые будут пересчитаны по продажам и закупкам. Данные не меняются."
                >
                  {previewLoading ? "Подготовка…" : "Проверить пересчёт периода"}
                </button>

                <div className="w-px h-6 bg-gray-200 mx-1" />

                {draftLocked ? (
                  <>
                    <button
                      type="button"
                      className="px-3 py-2 rounded-lg border bg-white hover:bg-gray-50"
                      onClick={resnapshotMonth}
                      disabled={saving}
                      title="Пересчитывает итоги месяца по продажам и закупкам, затем обновляет последующие остатки денег."
                    >
                      Пересчитать итоги
                    </button>

                    <button
                      type="button"
                      className="px-3 py-2 rounded-lg border bg-white hover:bg-gray-50"
                      onClick={resnapshotUpTo}
                      disabled={saving}
                      title="Пересчитывает итоги всех месяцев до выбранного включительно."
                    >
                      Пересчитать до этого месяца
                      <div className="text-[11px] text-gray-400">Только для закрытого месяца</div>
                    </button>

                    <button
                      type="button"
                      className="px-3 py-2 rounded-lg border bg-white hover:bg-gray-50"
                      onClick={unlockMonth}
                      disabled={saving}
                      title="Разрешает правки и автоматическое обновление месяца. После этого можно изменить выплату по кредиту, примечание и пересчитать итоги."
                    >
                      Открыть для правок
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="px-3 py-2 rounded-lg border bg-white hover:bg-gray-50"
                      onClick={lockMonth}
                      disabled={saving}
                      title="Закрывает месяц и фиксирует его итоги. Автоматическое обновление закрытого месяца ограничено."
                    >
                      Закрыть месяц
                    </button>

                    <button
                      type="button"
                      className="px-3 py-2 rounded-lg border bg-white hover:bg-gray-50"
                      onClick={lockUpTo}
                      disabled={saving}
                      title="Закрывает все месяцы до выбранного включительно."
                    >
                      Закрыть до этого месяца
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <label className="text-xs text-gray-600" title={TT.revenue}>
                <div className="mb-1">Выручка (из продаж)</div>
                <input
                  className="w-full border rounded-lg px-3 py-2 bg-white"
                  value={draft.revenue}
                  disabled
                />
              </label>

              <label className="text-xs text-gray-600" title={TT.cogs}>
                <div className="mb-1">Себестоимость (из продаж)</div>
                <input className="w-full border rounded-lg px-3 py-2 bg-white" value={draft.cogs} disabled />
              </label>

              <label className="text-xs text-gray-600" title={TT.loan}>
                <div className="mb-1">Выплачено по кредиту</div>
                <input
                  className="w-full border rounded-lg px-3 py-2 bg-white"
                  value={draft.loan_paid}
                  onChange={(e) => setDraft((d) => ({ ...d, loan_paid: e.target.value }))}
                  disabled={saving || draftLocked}
                  inputMode="numeric"
                  placeholder={currency}
                />
              </label>

              <label className="text-xs text-gray-600" title={TT.opex}>
                <div className="mb-1">Текущие расходы (расчётные)</div>
                <input
                  className="w-full border rounded-lg px-3 py-2 bg-white"
                  value={draft.opex}
                  disabled
                />
              </label>

              <label className="text-xs text-gray-600" title={TT.capex}>
                <div className="mb-1">Капитальные расходы (расчётные)</div>
                <input
                  className="w-full border rounded-lg px-3 py-2 bg-white"
                  value={draft.capex}
                  disabled
                />
              </label>

              <label className="text-xs text-gray-600" title={TT.cashEnd}>
                <div className="mb-1">Остаток денег (расчётный)</div>
                <input
                  className="w-full border rounded-lg px-3 py-2 bg-white"
                  value={draft.cash_end}
                  disabled
                />
              </label>

              <label className="text-xs text-gray-600 col-span-2 md:col-span-3" title={TT.notes}>
                <div className="mb-1">Примечание</div>
                <input
                  className="w-full border rounded-lg px-3 py-2 bg-white"
                  value={draft.notes}
                  onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))}
                  disabled={saving || draftLocked}
                  placeholder="Примечание к месяцу"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                className="px-4 py-2 rounded-lg border bg-white hover:bg-gray-50"
                onClick={stopEdit}
                disabled={saving || previewLoading}
                title="Закрыть форму редактирования."
              >
                Отмена
              </button>

              <button
                type="button"
                className="px-4 py-2 rounded-lg bg-black text-white hover:bg-gray-900 disabled:opacity-50"
                onClick={saveDraft}
                disabled={saving || draftLocked}
                title={
                  draftLocked
                    ? "Месяц закрыт. Для сохранения откройте его для правок или пересчитайте итоги."
                    : "Сохранить выплату по кредиту и примечание. Автоматические итоги не меняются вручную."
                }
              >
                {saving ? "Сохраняю…" : "Сохранить"}
              </button>
            </div>
          </div>
        )}

        {/* preview вывод (если есть) оставляем как есть — у тебя ниже по файлу */}
        {preview && (
          <div className="mt-3 p-3 rounded-xl border bg-gray-50 text-sm text-gray-700">
            <div className="font-semibold mb-1">Предпросмотр</div>
            <pre className="text-xs whitespace-pre-wrap">{JSON.stringify(preview, null, 2)}</pre>
          </div>
        )}
      </div>
    </div>
  );
}
