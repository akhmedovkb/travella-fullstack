import {Link} from 'react-router-dom';
import {useDonasBase} from '../../utils/donasNavigation';
// frontend/src/pages/admin/DonasDosasFinanceOverview.jsx
import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPut } from "../../api";

function toNum(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
}
function fmt(n) {
  const v = Math.round(toNum(n));
  return v.toLocaleString("ru-RU");
}
function ymFromDateLike(x) {
  const s = String(x || "");
  if (!s) return "";
  if (/^\d{4}-\d{2}/.test(s)) return s.slice(0, 7);
  return s;
}

export default function DonasDosasFinanceOverview() {
  const base=useDonasBase();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [settings, setSettings] = useState(null);
  const [months, setMonths] = useState([]);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const ts = Date.now();
      const s = await apiGet("/api/admin/donas/finance/settings", "admin");
      setSettings(s || null);

      const m = await apiGet(`/api/admin/donas/finance/months?ts=${Date.now()}`, "admin");
      const arr = Array.isArray(m) ? m : Array.isArray(m?.months) ? m.months : [];
      setMonths(arr);
    } catch (e) {
      console.error("[FinanceOverview] load error:", e);
      setError(e?.message || "Не удалось загрузить данные");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currency = String(settings?.currency || "UZS").toUpperCase();

  const cashStartComputed = useMemo(() => {
    const owner = toNum(settings?.owner_capital);
    const bank = toNum(settings?.bank_loan);
    // если оба 0, но в базе уже есть cash_start — показываем его (не ломаем старые данные)
    const legacy = toNum(settings?.cash_start);
    return owner || bank ? owner + bank : legacy;
  }, [settings]);

  const lastRows = useMemo(() => {
    const arr = Array.isArray(months) ? [...months] : [];
    arr.sort((a, b) => String(a.month).localeCompare(String(b.month)));
    return arr.slice(Math.max(0, arr.length - 6));
  }, [months]);

async function saveSettings() {
  setSaving(true);
  setError("");
  try {
    const payload = {
      currency: (settings?.currency || "UZS").toUpperCase(),
      owner_capital: toNum(settings?.owner_capital),
      bank_loan: toNum(settings?.bank_loan),
      reserve_target_months: toNum(settings?.reserve_target_months || 0),
    };

    const r = await apiPut("/api/admin/donas/finance/settings", payload, "admin");
    setSettings(r || null);

    await load(); // этого достаточно
  } catch (e) {
    console.error("[FinanceOverview] saveSettings error:", e);
    setError(e?.message || "Не удалось сохранить изменения");
  } finally {
    setSaving(false);
  }
}

  return (
    <div className="space-y-6">
      {error ? (
        <div className="rounded-2xl border bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      ) : null}

      <div>
        <div className="text-sm text-gray-500">Управление</div>
        <div className="text-2xl font-bold">Dona’s Dosas — Финансы</div>
        <div className="text-sm text-gray-500">
          Итоги по месяцам и прогнозы на основе начального остатка денег.
        </div>
      </div>

      {/* Settings */}
      <div className="rounded-2xl border bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-lg font-semibold">Настройки</div>
            <div className="text-sm text-gray-500">
              Начальный остаток — собственные вложения плюс полученный кредит. Он используется для расчёта остатка денег и запаса средств.
            </div>
          </div>
          <button
            className="rounded-full bg-black px-4 py-2 text-sm text-white disabled:opacity-50"
            onClick={saveSettings}
            disabled={saving || loading}
          >
            {saving ? "Сохранение…" : "Сохранить"}
          </button>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <div>
            <div className="text-xs text-gray-500">Валюта</div>
            <input aria-label="Валюта"
              className="mt-1 w-full rounded-xl border px-3 py-2"
              value={settings?.currency || "UZS"}
              onChange={(e) => setSettings((s) => ({ ...(s || {}), currency: e.target.value }))}
            />
          </div>

          <div>
            <div className="text-xs text-gray-500">Начальный остаток денег</div>
            <input aria-label="Начальный остаток денег"
              className="mt-1 w-full rounded-xl border px-3 py-2 bg-gray-50"
              value={cashStartComputed}
              disabled
            />
          </div>

          <div>
            <div className="text-xs text-gray-500">Собственные вложения</div>
            <input aria-label="Собственные вложения"
              className="mt-1 w-full rounded-xl border px-3 py-2"
              value={settings?.owner_capital ?? 0}
              onChange={(e) => setSettings((s) => ({ ...(s || {}), owner_capital: e.target.value }))}
            />
          </div>

          <div>
            <div className="text-xs text-gray-500">Полученный кредит</div>
            <input aria-label="Полученный кредит"
              className="mt-1 w-full rounded-xl border px-3 py-2"
              value={settings?.bank_loan ?? 0}
              onChange={(e) => setSettings((s) => ({ ...(s || {}), bank_loan: e.target.value }))}
            />
          </div>
        </div>
      </div>

      {/* Months preview */}
      <div className="rounded-2xl border bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-lg font-semibold">Месяцы</div>
            <div className="text-sm text-gray-500">
              Валюта: {currency}. Чтобы закрыть месяц, разрешить правки, посмотреть историю или изменить выплату по кредиту и примечание, откройте «Месяцы».
            </div>
          </div>
          <Link
            to={`${base}/finance/months`}
            className="rounded-full border px-4 py-2 text-sm hover:bg-gray-50"
          >
            Открыть месяцы →
          </Link>
        </div>

        <div className="mt-4 overflow-auto">
          <table role="table" data-mobile-cards="true" className="min-w-[900px] w-full text-sm">
            <thead role="rowgroup">
              <tr role="row" className="text-left text-gray-500">
                <th role="columnheader" scope="col" className="py-2 pr-4">Месяц</th>
                <th role="columnheader" scope="col" className="py-2 pr-4">Выручка</th>
                <th role="columnheader" scope="col" className="py-2 pr-4">Себестоимость</th>
                <th role="columnheader" scope="col" className="py-2 pr-4">Текущие расходы</th>
                <th role="columnheader" scope="col" className="py-2 pr-4">Капитальные расходы</th>
                <th role="columnheader" scope="col" className="py-2 pr-4">Выплаты по кредиту</th>
                <th role="columnheader" scope="col" className="py-2 pr-4">Денежный поток</th>
                <th role="columnheader" scope="col" className="py-2 pr-4">Остаток на конец месяца</th>
                <th role="columnheader" scope="col" className="py-2 pr-4">Примечание</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {lastRows.map((m) => {
                const month = ymFromDateLike(m.month) || String(m.month || "");
                return (
                  <tr role="row" key={month} className="border-t">
                    <td role="cell" data-label="Месяц" className="py-2 pr-4">{month}</td>
                    <td role="cell" data-label="Выручка" className="py-2 pr-4">{fmt(m.revenue)}</td>
                    <td role="cell" data-label="Себестоимость" className="py-2 pr-4">{fmt(m.cogs)}</td>
                    <td role="cell" data-label="Текущие расходы" className="py-2 pr-4">{fmt(m.opex)}</td>
                    <td role="cell" data-label="Капитальные расходы" className="py-2 pr-4">{fmt(m.capex)}</td>
                    <td role="cell" data-label="Выплаты по кредиту" className="py-2 pr-4">{fmt(m.loan_paid)}</td>
                    <td role="cell" data-label="Денежный поток" className="py-2 pr-4">
                      {fmt(toNum(m.revenue) - toNum(m.cogs) - toNum(m.opex) - toNum(m.capex) - toNum(m.loan_paid))}
                    </td>
                    <td role="cell" data-label="Остаток денег" className="py-2 pr-4 font-semibold">{fmt(m.cash_end)}</td>
                    <td role="cell" data-label="Примечание" className="py-2 pr-4">{String(m.notes || "")}</td>
                  </tr>
                );
              })}
              {!lastRows.length && (
                <tr role="row">
                  <td role="cell" className="py-4 text-gray-500" colSpan={9}>
                    {loading ? "Загрузка…" : "Данных пока нет"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-3 text-xs text-gray-400">
          Чтобы зафиксировать итоги, используйте кнопку «Закрыть месяц» во вкладке «Месяцы».
        </div>
      </div>
    </div>
  );
}
