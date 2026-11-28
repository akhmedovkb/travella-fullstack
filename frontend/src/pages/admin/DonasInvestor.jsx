// frontend/src/pages/admin/DonasInvestor.jsx
import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../../api";

/**
 * Investor view:
 * - reads settings + months snapshot (already calculated on server)
 * - computes derived metrics: GP, EBITDA/NetOp, cashFlow, DSCR, runway
 * - supports public share token generation
 */

function toNum(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
}

function fmt(n) {
  const v = Math.round(toNum(n));
  return v.toLocaleString("ru-RU");
}

function ymStr(x) {
  const s = String(x || "");
  if (!s) return "";
  if (/^\d{4}-\d{2}/.test(s)) return s.slice(0, 7);
  return s;
}

function clamp(n, a, b) {
  const x = toNum(n);
  return Math.min(b, Math.max(a, x));
}

function calcRow(m) {
  const revenue = toNum(m.revenue);
  const cogs = toNum(m.cogs);
  const opex = toNum(m.opex);
  const capex = toNum(m.capex);
  const loan = toNum(m.loan_paid);
  const cashEnd = toNum(m.cash_end);

  const gross = revenue - cogs;
  // EBITDA (упрощённо для Dona’s Dosas): Revenue - COGS - OPEX
  // (в этой модели это то же самое, что NetOp)
  const ebitda = gross - opex;
  const netOp = ebitda;
  const cashFlow = netOp - loan - capex;

  return {
    revenue,
    cogs,
    opex,
    capex,
    loan,
    cashEnd,
    gross,
    ebitda,
    netOp,
    cashFlow,
  };
}

function computeDerived(months, settings) {
  const currency = String(settings?.currency || "UZS").toUpperCase();
  const cashStart = toNum(settings?.cash_start);
  const reserveTarget = Math.max(0, toNum(settings?.reserve_target_months));

  const rows = (Array.isArray(months) ? months : []).map((m) => ({ ...m }));

  // Attach calculations (DSCR, runway, etc.)
  for (const r of rows) {
    const c = calcRow(r);

    // DSCR: EBITDA / LoanPayment (if loan_paid==0, fallback to settings.loan_payment_month)
    const denom = c.loan > 0 ? c.loan : 0;
    const dscr = denom > 0 ? c.netOp / denom : null;
    
    // burn = opex + loan (только реальный loan из Months)
    const burn = Math.max(0, c.opex + c.loan);
    const runway = burn > 0 ? c.cashEnd / burn : null;
    
    r._calc = {
      ...c,
      dscr,
      runway,
      denom,
      currency,
      cashStart,
      reserveTarget,
    };
  }

  // Alerts (simple)
  const alerts = [];
  const last = rows[rows.length - 1];

  if (last) {
    const { cashEnd, dscr, runway } = last._calc || {};

    if (toNum(cashEnd) <= 0) {
      alerts.push({
        title: "Деньги закончились",
        text: "Денежный остаток не положительный — нужен план действий.",
      });
    }

    if (runway != null && reserveTarget > 0 && runway < reserveTarget) {
      alerts.push({
        title: "Запас денег ниже цели",
        text: `Запас денег: ${runway.toFixed(1)} мес.; цель: ${reserveTarget} мес.`,
      });
    }

    if (dscr != null && dscr < 1) {
      alerts.push({
        title: "Прибыль не покрывает выплату по кредиту",
        text: `Покрытие кредита: ${dscr.toFixed(2)}. Операционная прибыль не покрывает выплату по кредиту.`,
      });
    }
  }

  return { rows, alerts, currency };
}

function Kpi({ title, value, sub, right }) {
  return (
    <div className="rounded-2xl border bg-white px-4 py-3 shadow-sm flex flex-col items-stretch gap-3">
      <div>
        <div className="text-xs text-gray-500">{title}</div>
        <div className="text-xl font-semibold">{value}</div>
        {sub ? <div className="mt-1 text-xs text-gray-500">{sub}</div> : null}
      </div>
      {right ? <div className="min-w-0 w-full">{right}</div> : null}
    </div>
  );
}

export default function DonasInvestor() {
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const [error, setError] = useState("");

  const [settings, setSettings] = useState(null);
  const [months, setMonths] = useState([]);

  const [fromYm, setFromYm] = useState("2025-12");
  const [toYm, setToYm] = useState("2026-03");
  const [ttlHours, setTtlHours] = useState(168);
  const [publicLink, setPublicLink] = useState("");

  const shareToken =
    (typeof window !== "undefined" && window.location
      ? new URLSearchParams(window.location.search).get("t")
      : null) || null;

  const isPublic = !!shareToken;

  async function load() {
    setLoading(true);
    setError("");
    try {
      if (isPublic) {
        const r = await apiGet(
          `/api/public/donas/summary-range-token?t=${encodeURIComponent(shareToken)}`,
          false
        );

        setSettings(r?.settings || null);
        setMonths(Array.isArray(r?.months) ? r.months : []);
        return;
      }

      // admin mode
      const s = await apiGet("/api/admin/donas/finance/settings", "admin");
      setSettings(s || null);

      const ms = await apiGet("/api/admin/donas/finance/months", "admin");
      const arr = Array.isArray(ms) ? ms : Array.isArray(ms?.months) ? ms.months : [];
      setMonths(arr);
    } catch (e) {
      console.error("[DonasInvestor] load error:", e);
      setError(e?.message || "Не удалось загрузить данные для инвестора");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { rows, alerts, currency } = useMemo(
    () => computeDerived(months, settings),
    [months, settings]
  );

  const last = rows?.length ? rows[rows.length - 1] : null;

  // Auto-forecast runway (simple): based on avg cashFlow (last 3 months) or avg burn (opex+loan)
  const forecast = useMemo(() => {
    if (!rows?.length) return null;

    const last3 = rows.slice(Math.max(0, rows.length - 3));
    const avgCf =
      last3.reduce((acc, r) => acc + toNum(r._calc?.cashFlow), 0) /
      Math.max(1, last3.length);

    const avgBurn =
      last3.reduce((acc, r) => {
        const c = r._calc || {};
        return acc + Math.max(0, toNum(c.opex) + toNum(c.loan));
      }, 0) / Math.max(1, last3.length);

    const cashEnd = toNum(last?._calc?.cashEnd);

    const monthsToZero = avgCf < 0 ? cashEnd / Math.abs(avgCf) : null;

    const target = Math.max(0, toNum(settings?.reserve_target_months));
    const targetDrop = avgBurn > 0 ? (cashEnd - target * avgBurn) / avgBurn : null;

    // Build projection next 6 months: cash_end + avgCf
    const proj = [];
    let cur = cashEnd;
    for (let i = 1; i <= 6; i++) {
      cur = cur + avgCf;
      proj.push({ i, cash: cur, runway: avgBurn > 0 ? cur / avgBurn : null });
    }

    return {
      avgCf,
      avgBurn,
      monthsToZero,
      target,
      targetDrop,
      proj,
    };
  }, [rows, settings, last]);

async function generatePublicLink() {
  setBusy(true);
  try {
    const payload = {
      // backend ждёт ISO-даты, поэтому добавляем "-01"
      from: `${ymStr(fromYm)}-01`,
      to: `${ymStr(toYm)}-01`,
      ttl_hours: clamp(ttlHours, 1, 24 * 60), // до 60 дней (как в backend)
      slug: "donas-dosas",
    };

    // ✅ правильный endpoint в твоём backend
    const r = await apiPost("/api/admin/donas/share-token", payload, "admin");

    const token = r?.token || "";
    const base =
      (typeof window !== "undefined" && window.location ? window.location.origin : "") || "";

    // backend уже может вернуть готовую ссылку (url)
    const link = r?.url
      ? r.url
      : token
      ? `${base}/public/donas/investor?t=${encodeURIComponent(token)}`
      : "";

    setPublicLink(link);
  } catch (e) {
    console.error("[DonasInvestor] generate link error:", e);
    setError(e?.message || "Не удалось сгенерировать ссылку");
  } finally {
    setBusy(false);
  }
}

  return (
    <div className="space-y-6">
      {error ? (
        <div className="rounded-2xl border bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : null}

      <div>
        <div className="text-sm text-gray-500">{isPublic ? "Для инвестора" : "Управление"}</div>
        <div className="text-2xl font-bold">Dona’s Dosas — Для инвестора</div>
        <div className="text-sm text-gray-500">
          Остаток денег, покрытие кредита и запас средств по фактическим данным.
        </div>
      </div>

      {/* Alerts */}
      {alerts?.length ? (
        <div className="grid gap-3 md:grid-cols-2">
          {alerts.map((a, idx) => (
            <div key={idx} className="rounded-2xl border bg-red-50 px-4 py-3">
              <div className="font-semibold text-red-700">{a.title}</div>
              <div className="text-sm text-red-700">{a.text}</div>
            </div>
          ))}
        </div>
      ) : null}

      {/* KPIs */}
      <div className="grid gap-3 md:grid-cols-3">
        <Kpi
          title="Остаток денег за последний месяц"
          value={last ? `${fmt(last._calc.cashEnd)} ${currency}` : "—"}
          sub={
            last && last._calc.runway != null
              ? `Запас денег: ${last._calc.runway.toFixed(1)} мес.`
              : last
              ? "Запас денег: —"
              : ""
          }
          right={
            <div className="min-h-[44px] max-w-full rounded-lg border bg-white px-3 py-2 text-xs text-gray-600">
              Запас денег ≈ остаток ÷ (текущие расходы + выплаты по кредиту)
            </div>
          }
        />

        <Kpi
          title="Операционная прибыль за последний месяц"
          value={last ? `${fmt(last._calc.ebitda)} ${currency}` : "—"}
          sub={last ? `Покрытие кредита: ${last._calc.dscr == null ? "—" : last._calc.dscr.toFixed(2)}` : ""}
          right={
            <div className="min-h-[44px] max-w-full rounded-lg border bg-white px-3 py-2 text-xs text-gray-600">
              Операционная прибыль = выручка − себестоимость − текущие расходы.
            </div>
          }
        />

        <Kpi
          title="Средние показатели за 3 месяца"
          value={
            forecast
              ? `${fmt(forecast.avgCf)} ${currency} · Покрытие кредита ${(() => {
                  const ds = rows
                    .slice(Math.max(0, rows.length - 3))
                    .map((r) => r._calc?.dscr)
                    .filter((x) => x != null)
                    .sort((a, b) => a - b);
                  if (!ds.length) return "—";
                  const mid = Math.floor(ds.length / 2);
                  return ds.length % 2
                    ? ds[mid].toFixed(2)
                    : ((ds[mid - 1] + ds[mid]) / 2).toFixed(2);
                })()}`
              : "—"
          }
          sub={
            forecast && forecast.monthsToZero != null
              ? `Месяцев до исчерпания денег при оттоке: ${forecast.monthsToZero.toFixed(1)} мес.`
              : "До исчерпания денег при оттоке: —"
          }
          right={
            <div className="min-h-[44px] max-w-full rounded-lg border bg-white px-3 py-2 text-xs text-gray-600">
              Средние расходы и выплаты по кредиту: {forecast ? `${fmt(forecast.avgBurn)} ${currency}` : "—"}
            </div>
          }
        />
      </div>

      {/* Forecast table */}
      {forecast ? (
        <div className="rounded-2xl border bg-white p-5 shadow-sm">
          <div className="text-lg font-semibold">Прогноз запаса денег</div>
          <div className="text-sm text-gray-500">
            Прогноз на 6 месяцев при среднем денежном потоке за последние 3 месяца.
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <div className="rounded-2xl border bg-white px-4 py-3">
              <div className="text-xs text-gray-500">Средний денежный поток за месяц</div>
              <div className="text-xl font-semibold">
                {fmt(forecast.avgCf)} {currency}
              </div>
            </div>
            <div className="rounded-2xl border bg-white px-4 py-3">
              <div className="text-xs text-gray-500">Средние расходы и выплаты за месяц</div>
              <div className="text-xl font-semibold">
                {fmt(forecast.avgBurn)} {currency}
              </div>
            </div>
            <div className="rounded-2xl border bg-white px-4 py-3">
              <div className="text-xs text-gray-500">Месяцев до исчерпания денег при оттоке</div>
              <div className="text-xl font-semibold">
                {forecast.monthsToZero == null ? "—" : `${forecast.monthsToZero.toFixed(1)} мес.`}
              </div>
            </div>
          </div>

          <div className="mt-4 text-sm text-gray-500">
            Целевой запас денег: {forecast.target} мес. · до снижения ниже цели:{" "}
            {forecast.targetDrop == null ? "—" : `${forecast.targetDrop.toFixed(1)} мес.`}
          </div>

          <div className="mt-3 overflow-auto">
            <table role="table" data-mobile-cards="true" className="min-w-[720px] w-full text-sm">
              <thead role="rowgroup">
                <tr role="row" className="text-left text-gray-500">
                  <th role="columnheader" scope="col" className="py-2 pr-4">Через месяцев</th>
                  <th role="columnheader" scope="col" className="py-2 pr-4">Остаток на конец месяца</th>
                  <th role="columnheader" scope="col" className="py-2 pr-4">Запас денег, мес.</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {forecast.proj.map((p) => (
                  <tr role="row" key={p.i} className="border-t">
                    <td role="cell" data-label="Горизонт" className="py-2 pr-4">+{p.i}</td>
                    <td role="cell" data-label="Остаток денег" className="py-2 pr-4">
                      {fmt(p.cash)} {currency}
                    </td>
                    <td role="cell" data-label="Запас месяцев" className="py-2 pr-4">
                      {p.runway == null ? "—" : `${p.runway.toFixed(1)} мес.`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Public link */}
      {!isPublic ? (
        <div className="rounded-2xl border bg-white p-5 shadow-sm">
          <div className="text-lg font-semibold">Ссылка для инвестора</div>
          <div className="text-sm text-gray-500">
            Сгенерируй токен на диапазон месяцев. Ссылка будет работать без логина.
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-4">
            <div>
              <div className="text-xs text-gray-500">Начальный месяц (ГГГГ-ММ)</div>
              <input aria-label="Начальный месяц (ГГГГ-ММ)"
                className="mt-1 w-full rounded-xl border px-3 py-2"
                value={fromYm}
                onChange={(e) => setFromYm(e.target.value)}
              />
            </div>
            <div>
              <div className="text-xs text-gray-500">Конечный месяц (ГГГГ-ММ)</div>
              <input aria-label="Конечный месяц (ГГГГ-ММ)"
                className="mt-1 w-full rounded-xl border px-3 py-2"
                value={toYm}
                onChange={(e) => setToYm(e.target.value)}
              />
            </div>
            <div>
              <div className="text-xs text-gray-500">Срок действия ссылки, часов</div>
              <input aria-label="Срок действия ссылки, часов"
                className="mt-1 w-full rounded-xl border px-3 py-2"
                value={ttlHours}
                onChange={(e) => setTtlHours(e.target.value)}
              />
            </div>
            <div className="flex items-end">
              <button
                className="w-full rounded-xl bg-black px-4 py-2 text-white disabled:opacity-50"
                onClick={generatePublicLink}
                disabled={busy || loading}
              >
                {busy ? "Создание…" : "Создать ссылку"}
              </button>
            </div>
          </div>

          {publicLink ? (
            <div className="mt-4 rounded-xl border bg-gray-50 p-3">
              <div className="text-xs text-gray-500">Ссылка</div>
              <div className="break-all text-sm">{publicLink}</div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Months */}
      <div className="rounded-2xl border bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="text-lg font-semibold">Месяцы</div>
          <button
            className="rounded-xl border px-4 py-2 text-sm hover:bg-gray-50 disabled:opacity-50"
            onClick={load}
            disabled={loading}
          >
            Обновить данные
          </button>
        </div>

        <div className="mt-2 text-xs text-gray-500">
          Расчёты: валовая прибыль = выручка − себестоимость; операционная прибыль = валовая прибыль − текущие расходы; денежный поток = операционная прибыль − выплаты по кредиту − капитальные расходы. Покрытие кредита — отношение операционной прибыли к выплате. Запас денег — остаток, делённый на сумму текущих расходов и выплат.
        </div>

        <div className="mt-4 overflow-auto">
          <table role="table" data-mobile-cards="true" className="min-w-[1100px] w-full text-sm">
            <thead role="rowgroup">
              <tr role="row" className="text-left text-gray-500">
                <th role="columnheader" scope="col" className="py-2 pr-4">Месяц</th>
                <th role="columnheader" scope="col" className="py-2 pr-4">Выручка</th>
                <th role="columnheader" scope="col" className="py-2 pr-4">Себестоимость</th>
                <th role="columnheader" scope="col" className="py-2 pr-4">Текущие расходы</th>
                <th role="columnheader" scope="col" className="py-2 pr-4">Капитальные расходы</th>
                <th role="columnheader" scope="col" className="py-2 pr-4">Выплаты по кредиту</th>
                <th role="columnheader" scope="col" className="py-2 pr-4">Операционная прибыль</th>
                <th role="columnheader" scope="col" className="py-2 pr-4">Денежный поток</th>
                <th role="columnheader" scope="col" className="py-2 pr-4">Покрытие кредита</th>
                <th role="columnheader" scope="col" className="py-2 pr-4">Остаток на конец месяца</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {rows.map((m) => {
                const month = ymStr(m.month);
                const c = m._calc || {};
                return (
                  <tr role="row" key={month} className="border-t">
                    <td role="cell" data-label="Месяц" className="py-2 pr-4">{month}</td>
                    <td role="cell" data-label="Выручка" className="py-2 pr-4">
                      {fmt(c.revenue)} {currency}
                    </td>
                    <td role="cell" data-label="Себестоимость" className="py-2 pr-4">
                      {fmt(c.cogs)} {currency}
                    </td>
                    <td role="cell" data-label="Текущие расходы" className="py-2 pr-4">
                      {fmt(c.opex)} {currency}
                    </td>
                    <td role="cell" data-label="Капитальные расходы" className="py-2 pr-4">
                      {fmt(c.capex)} {currency}
                    </td>
                    <td role="cell" data-label="Выплаты по кредиту" className="py-2 pr-4">
                      {fmt(c.loan > 0 ? c.loan : c.loanPaymentDefault)} {currency}
                    </td>
                    <td role="cell" data-label="Операционная прибыль"
                      className={`py-2 pr-4 ${
                        toNum(c.ebitda) >= 0 ? "text-green-700" : "text-red-700"
                      }`}
                    >
                      {fmt(c.ebitda)} {currency}
                    </td>
                    <td role="cell" data-label="Денежный поток"
                      className={`py-2 pr-4 ${
                        toNum(c.cashFlow) >= 0 ? "text-green-700" : "text-red-700"
                      }`}
                    >
                      {fmt(c.cashFlow)} {currency}
                    </td>
                    <td role="cell" data-label="Покрытие кредита" className="py-2 pr-4">
                      {c.dscr == null ? "—" : c.dscr.toFixed(2)}
                    </td>
                    <td role="cell" data-label="Остаток денег" className="py-2 pr-4 font-semibold">
                      {fmt(c.cashEnd)} {currency}
                    </td>
                  </tr>
                );
              })}
              {!rows.length && (
                <tr role="row">
                  <td role="cell" className="py-4 text-gray-500" colSpan={10}>
                    {loading ? "Загрузка…" : "Месяцев пока нет"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-3 text-xs text-gray-400">
          Начальный остаток: {fmt(settings?.cash_start)} {currency} · целевой запас, мес.:{" "}
          {toNum(settings?.reserve_target_months)}
        </div>
      </div>
    </div>
  );
}
