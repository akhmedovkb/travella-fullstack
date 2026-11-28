import {donasLabel} from '../../utils/donasLabels';
// frontend/src/pages/admin/DonasDosasFinanceSales.jsx
import { useEffect, useMemo, useState } from "react";
import { apiDelete, apiGet, apiPost, apiPut } from "../../api";

function toNum(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
}
function money(n) {
  return Math.round(toNum(n)).toLocaleString("ru-RU");
}
function pct(n) {
  const v = toNum(n);
  return (Math.round(v * 100) / 100).toLocaleString("ru-RU");
}
function isYm(s) {
  return /^\d{4}-\d{2}$/.test(String(s || ""));
}
function ymFromDateLike(x) {
  const s = String(x || "");
  if (!s) return "";
  if (/^\d{4}-\d{2}/.test(s)) return s.slice(0, 7);
  if (/^\d{4}-\d{2}$/.test(s)) return s;
  return "";
}
function todayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function currentYm() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

// ✅ normalize anything to YYYY-MM-DD (NO timezone)
function normalizeDateToIso(x) {
  const s = String(x || "").trim();
  if (!s) return "";

  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s.slice(0, 10);

  if (/^\d{2}\.\d{2}\.\d{4}$/.test(s)) {
    const [dd, mm, yyyy] = s.split(".");
    return `${yyyy}-${mm}-${dd}`;
  }

  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) {
    const [dd, mm, yyyy] = s.split("/");
    return `${yyyy}-${mm}-${dd}`;
  }

  if (/^\d{4}\/\d{2}\/\d{2}$/.test(s)) {
    const [yyyy, mm, dd] = s.split("/");
    return `${yyyy}-${mm}-${dd}`;
  }

  if (/^\d{4}\.\d{2}\.\d{2}$/.test(s)) {
    const [yyyy, mm, dd] = s.split(".");
    return `${yyyy}-${mm}-${dd}`;
  }

  return "";
}

export default function DonasDosasFinanceSales() {
  const [rows, setRows] = useState([]);

  // month = то, что реально идёт в API (?month=YYYY-MM) или "" для All
  const [month, setMonth] = useState(() => currentYm());

  // monthInput = значение для input type="month" (НЕ может быть пустым корректно),
  // поэтому держим отдельно, чтобы "All" не ломал контрол.
  const [monthInput, setMonthInput] = useState(() => currentYm());

  const [menuItems, setMenuItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");

  const [editingId, setEditingId] = useState(null);

  const [draft, setDraft] = useState({
    sold_at: todayIso(), // string YYYY-MM-DD
    menu_item_id: "",
    qty: 1,
    unit_price: 0,
    channel: "cash",
    notes: "",
  });

  async function loadMenuItems() {
    try {
      const r = await apiGet("/api/admin/donas/menu-items");
      const arr = Array.isArray(r) ? r : Array.isArray(r?.items) ? r.items : [];
      setMenuItems(
        arr.map((x) => ({
          id: x.id,
          name: x.name,
          sell_price: x.sell_price ?? x.sellPrice ?? x.price ?? 0,
          price: x.price ?? 0,
        }))
      );
    } catch {
      setMenuItems([]);
    }
  }

  async function loadSales() {
    if (month && !isYm(month)) {
      setErr("Укажите месяц в формате ГГГГ-ММ, например 2026-11.");
      return;
    }
    setLoading(true);
    setErr("");
    try {
      const q = month ? `?month=${encodeURIComponent(month)}` : "";
      const r = await apiGet(`/api/admin/donas/sales${q}`);
      setRows(Array.isArray(r) ? r : []);
    } catch (e) {
      setErr(e?.data?.error || e?.message || "Не удалось загрузить продажи");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadMenuItems();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    loadSales();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  const sorted = useMemo(() => {
    const a = Array.isArray(rows) ? rows.slice() : [];
    a.sort((x, y) => String(y.sold_at || "").localeCompare(String(x.sold_at || "")));
    return a;
  }, [rows]);

  const totals = useMemo(() => {
    const t = { revenue: 0, cogs: 0, profit: 0 };
    for (const r of rows || []) {
      t.revenue += toNum(r.revenue_total);
      t.cogs += toNum(r.cogs_total);
      t.profit += toNum(r.profit_total);
    }
    const margin = t.revenue === 0 ? 0 : (t.profit / t.revenue) * 100;
    return { ...t, margin };
  }, [rows]);

  const menuById = useMemo(() => {
    const m = new Map();
    for (const it of menuItems || []) m.set(Number(it.id), it);
    return m;
  }, [menuItems]);

  const menuNameById = useMemo(() => {
    const m = new Map();
    for (const it of menuItems || []) m.set(Number(it.id), it.name);
    return m;
  }, [menuItems]);

  const selectedMenuItem = useMemo(() => {
    const id = Number(draft.menu_item_id);
    if (!id) return null;
    return menuById.get(id) || null;
  }, [draft.menu_item_id, menuById]);

  const selectedMenuPrice = useMemo(() => {
    if (!selectedMenuItem) return 0;
    const sp = toNum(selectedMenuItem.sell_price);
    const p = toNum(selectedMenuItem.price);
    return sp > 0 ? sp : p > 0 ? p : 0;
  }, [selectedMenuItem]);

  function resetDraft() {
    setEditingId(null);
    setDraft({
      sold_at: todayIso(),
      menu_item_id: "",
      qty: 1,
      unit_price: 0,
      channel: "cash",
      notes: "",
    });
  }

  function startEdit(r) {
    setErr("");
    setOk("");
    setEditingId(r.id);

    setDraft({
      sold_at: normalizeDateToIso(r.sold_at) || String(r.sold_at || "").slice(0, 10) || todayIso(),
      menu_item_id: r.menu_item_id ?? "",
      qty: r.qty ?? 1,
      unit_price: r.unit_price ?? 0,
      channel: r.channel || "cash",
      notes: r.notes || "",
    });
  }

  function onChangeMenuItem(val) {
    setDraft((d) => {
      const next = { ...d, menu_item_id: val };
      const it = menuById.get(Number(val));
      if (!it) return next;

      const autoPrice = toNum(it.sell_price) || toNum(it.price) || 0;

      if (toNum(d.unit_price) <= 0 || !editingId) {
        next.unit_price = autoPrice;
      }
      return next;
    });
  }

  function resetToMenuPrice() {
    if (!selectedMenuItem) return;
    const autoPrice = selectedMenuPrice;
    setDraft((d) => ({ ...d, unit_price: autoPrice }));
  }

  async function save() {
    const sold_at = normalizeDateToIso(draft.sold_at);
    if (!sold_at) return setErr("Укажите корректную дату продажи, например 2026-02-08.");

    const menu_item_id = Number(draft.menu_item_id);
    const qty = toNum(draft.qty);
    const unit_price = toNum(draft.unit_price);
    const channel = String(draft.channel || "cash").trim() || "cash";
    const notes = draft.notes == null ? null : String(draft.notes);

    if (!Number.isFinite(menu_item_id) || menu_item_id <= 0) return setErr("Выберите блюдо.");
    if (qty <= 0) return setErr("Количество должно быть больше нуля.");

    try {
      setSaving(true);
      setErr("");

      if (editingId) {
        await apiPut(`/api/admin/donas/sales/${editingId}`, {
          sold_at,
          menu_item_id,
          qty,
          unit_price,
          channel,
          notes,
        });
        setOk("Сохранено ✅");
      } else {
        await apiPost(`/api/admin/donas/sales`, {
          sold_at,
          menu_item_id,
          qty,
          unit_price,
          channel,
          notes,
        });
        setOk("Добавлено ✅");
      }

      setTimeout(() => setOk(""), 1500);
      resetDraft();
      await loadSales();
    } catch (e) {
      setErr(e?.data?.error || e?.message || "Не удалось сохранить продажу");
    } finally {
      setSaving(false);
    }
  }

async function remove(id) {
  if (!id) return;
  if (!confirm("Удалить продажу?")) return;

  try {
    setSaving(true);
    setErr("");

    await apiDelete(`/api/admin/donas/sales/${id}`);

    // ✅ сразу убираем из таблицы (оптимистично)
    setRows((prev) => (Array.isArray(prev) ? prev.filter((x) => x.id !== id) : prev));

    setOk("Удалено ✅");
    setTimeout(() => setOk(""), 1500);

    if (editingId === id) resetDraft();

    // ✅ обновить с сервера можно, но НЕ блокировать UI
    loadSales(); // без await
  } catch (e) {
    setErr(e?.data?.error || e?.message || "Не удалось удалить продажу");
  } finally {
    setSaving(false);
  }
}


  async function recalcCogsMonth() {
    if (!month || !isYm(month)) {
      setErr("Выберите месяц в формате ГГГГ-ММ для пересчёта себестоимости.");
      return;
    }
    if (!confirm(`Пересчитать себестоимость за ${month}? Это обновит себестоимость, прибыль и маржу продаж выбранного месяца.`)) return;

    try {
      setSaving(true);
      setErr("");
      const r = await apiPost(
        `/api/admin/donas/sales/recalc-cogs?month=${encodeURIComponent(month)}`,
        {}
      );
      const updated = r?.updated ?? r?.data?.updated ?? 0;
      setOk(`Себестоимость пересчитана ✅ Продаж обновлено: ${updated}`);
      setTimeout(() => setOk(""), 2000);
      await loadSales();
    } catch (e) {
      setErr(e?.data?.error || e?.message || "Не удалось пересчитать себестоимость");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-6xl mx-auto space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Dona’s Dosas — Продажи</h1>
          <p className="text-sm text-gray-600">
            Продажи по датам. Выручка, себестоимость, прибыль и маржа рассчитываются автоматически. В закрытом месяце правки ограничены.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            className="px-3 py-2 rounded-lg border bg-white hover:bg-gray-50 disabled:opacity-50"
            onClick={recalcCogsMonth}
            disabled={loading || saving}
          >
            Пересчитать себестоимость за месяц
          </button>

          <button
            type="button"
            className="px-3 py-2 rounded-lg border bg-white hover:bg-gray-50"
            onClick={loadSales}
            disabled={loading || saving}
          >
            Обновить
          </button>
        </div>
      </div>

      {(err || ok) && (
        <div className="space-y-2">
          {err && <div className="p-3 rounded-xl bg-red-50 text-red-700 border border-red-200">{err}</div>}
          {ok && <div className="p-3 rounded-xl bg-green-50 text-green-700 border border-green-200">{ok}</div>}
        </div>
      )}

      <div className="border rounded-2xl bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-end gap-3">
            <label className="text-xs text-gray-600">
              <div className="mb-1">Месяц</div>
              <input
                type="month"
                className="border rounded-lg px-3 py-2 bg-white"
                value={monthInput}
                onChange={(e) => {
                  const v = e.target.value; // YYYY-MM
                  setMonthInput(v);
                  setMonth(v);
                }}
                disabled={saving}
              />
            </label>

            <button
              type="button"
              className={`px-3 py-2 rounded-lg border transition
                ${month === ""
                  ? "bg-black text-white border-black"
                  : "bg-white hover:bg-gray-50"
                }`}
              onClick={() => {
                if (month === "") {
                  // выключаем All → возвращаемся к выбранному monthInput
                  setMonth(monthInput || currentYm());
                } else {
                  // включаем All
                  setMonth("");
                }
              }}
              disabled={saving}
            >
              Все
            </button>

          </div>

          <div className="text-sm text-gray-700 flex flex-wrap gap-4">
            <div>
              <span className="text-gray-500">Выручка:</span> <b>{money(totals.revenue)}</b>
            </div>
            <div>
              <span className="text-gray-500">Себестоимость:</span> <b>{money(totals.cogs)}</b>
            </div>
            <div>
              <span className="text-gray-500">Прибыль:</span> <b>{money(totals.profit)}</b>
            </div>
            <div>
              <span className="text-gray-500">Маржа:</span> <b>{pct(totals.margin)}%</b>
            </div>
          </div>
        </div>

        <div className="border rounded-2xl p-4 bg-white space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-sm font-semibold">{editingId ? `Редактировать продажу №${editingId}` : "Добавить продажу"}</div>
              <div className="text-xs text-gray-500">
                Выберите дату продажи в календаре.
              </div>
            </div>

            {editingId && (
              <button
                type="button"
                className="px-3 py-2 rounded-lg border bg-white hover:bg-gray-50"
                onClick={resetDraft}
                disabled={saving}
              >
                Отменить правки
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            <label className="text-xs text-gray-600 md:col-span-1">
              <div className="mb-1">Дата продажи</div>
              <input
                type="date"
                className="w-full border rounded-lg px-3 py-2 bg-white"
                value={normalizeDateToIso(draft.sold_at) || todayIso()}
                onChange={(e) => setDraft((d) => ({ ...d, sold_at: e.target.value }))}
                disabled={saving}
              />
            </label>

            <div className="md:col-span-2">
              <label className="text-xs text-gray-600 block">
                <div className="mb-1">Блюдо</div>
                <select aria-label="Блюдо"
                  className="w-full border rounded-lg px-3 py-2 bg-white"
                  value={draft.menu_item_id}
                  onChange={(e) => onChangeMenuItem(e.target.value)}
                  disabled={saving}
                >
                  <option value="">— выберите —</option>
                  {(menuItems || []).map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="mt-1 flex items-center justify-between gap-2">
                <div className="text-[11px] text-gray-500">
                  Цена в меню:{" "}
                  <span className="font-semibold text-gray-700">
                    {selectedMenuItem ? (selectedMenuPrice > 0 ? money(selectedMenuPrice) : "—") : "—"}
                  </span>
                </div>

                <button
                  type="button"
                  className="text-[11px] px-2 py-1 rounded-md border bg-white hover:bg-gray-50 disabled:opacity-50"
                  onClick={resetToMenuPrice}
                  disabled={saving || !selectedMenuItem || selectedMenuPrice <= 0}
                >
                  Вернуть цену из меню
                </button>
              </div>
            </div>

            <label className="text-xs text-gray-600">
              <div className="mb-1">Количество</div>
              <input
                className="w-full border rounded-lg px-3 py-2 bg-white"
                value={draft.qty}
                onChange={(e) => setDraft((d) => ({ ...d, qty: e.target.value }))}
                inputMode="numeric"
                disabled={saving}
              />
            </label>

            <label className="text-xs text-gray-600">
              <div className="mb-1">Цена за единицу</div>
              <input
                className="w-full border rounded-lg px-3 py-2 bg-white"
                value={draft.unit_price}
                onChange={(e) => setDraft((d) => ({ ...d, unit_price: e.target.value }))}
                inputMode="numeric"
                disabled={saving}
              />
            </label>

            <label className="text-xs text-gray-600">
              <div className="mb-1">Способ оплаты</div>
              <select aria-label="Способ оплаты"
                className="w-full border rounded-lg px-3 py-2 bg-white"
                value={draft.channel}
                onChange={(e) => setDraft((d) => ({ ...d, channel: e.target.value }))}
                disabled={saving}
              >
                <option value="cash">Наличные</option>
                <option value="card">Карта</option>
                <option value="delivery">Доставка</option>
                <option value="online">Онлайн</option>
              </select>
            </label>

            <label className="text-xs text-gray-600 col-span-2 md:col-span-6">
              <div className="mb-1">Примечание</div>
              <input
                className="w-full border rounded-lg px-3 py-2 bg-white"
                value={draft.notes || ""}
                onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))}
                disabled={saving}
              />
            </label>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              className="px-4 py-2 rounded-lg bg-black text-white hover:bg-gray-900 disabled:opacity-50"
              onClick={save}
              disabled={saving}
            >
              {saving ? "Сохранение…" : editingId ? "Сохранить" : "Добавить"}
            </button>
          </div>
        </div>

        <div className="overflow-auto border rounded-xl">
          <table role="table" data-mobile-cards="true" className="min-w-[1200px] w-full text-sm">
            <thead role="rowgroup" className="bg-gray-50 text-gray-600">
              <tr role="row">
                <th role="columnheader" scope="col" className="text-left px-3 py-2">Дата продажи</th>
                <th role="columnheader" scope="col" className="text-left px-3 py-2">Позиция</th>
                <th role="columnheader" scope="col" className="text-right px-3 py-2">Количество</th>
                <th role="columnheader" scope="col" className="text-right px-3 py-2">Единица</th>
                <th role="columnheader" scope="col" className="text-right px-3 py-2">Выручка</th>
                <th role="columnheader" scope="col" className="text-right px-3 py-2">Себестоимость</th>
                <th role="columnheader" scope="col" className="text-right px-3 py-2">Прибыль</th>
                <th role="columnheader" scope="col" className="text-right px-3 py-2">Маржа, %</th>
                <th role="columnheader" scope="col" className="text-left px-3 py-2">Способ оплаты</th>
                <th role="columnheader" scope="col" className="text-left px-3 py-2">Примечание</th>
                <th role="columnheader" scope="col" className="text-right px-3 py-2">Действия</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {sorted.map((r) => {
                const sold = normalizeDateToIso(r.sold_at) || String(r.sold_at || "").slice(0, 10);
                const name =
                  r.menu_item_name || menuNameById.get(Number(r.menu_item_id)) || `#${r.menu_item_id}`;
                const ym = ymFromDateLike(r.sold_at);

                return (
                  <tr role="row" key={r.id} className="border-t hover:bg-gray-50">
                    <td role="cell" data-label="Дата продажи" className="px-3 py-2 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span>{sold}</span>
                        {ym && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full border bg-white">{ym}</span>
                        )}
                      </div>
                    </td>

                    <td role="cell" data-label="Позиция" className="px-3 py-2 font-medium">{name}</td>
                    <td role="cell" data-label="Количество" className="px-3 py-2 text-right">{toNum(r.qty)}</td>
                    <td role="cell" data-label="Цена за единицу" className="px-3 py-2 text-right">{money(r.unit_price)}</td>
                    <td role="cell" data-label="Выручка" className="px-3 py-2 text-right">{money(r.revenue_total)}</td>
                    <td role="cell" data-label="Себестоимость" className="px-3 py-2 text-right">{money(r.cogs_total)}</td>
                    <td role="cell" data-label="Прибыль" className="px-3 py-2 text-right font-semibold">{money(r.profit_total)}</td>
                    <td role="cell" data-label="Маржа, %" className="px-3 py-2 text-right">{pct(r.margin_pct)}%</td>
                    <td role="cell" data-label="Способ оплаты" className="px-3 py-2">{donasLabel(r.channel || "-")}</td>
                    <td role="cell" data-label="Примечание" className="px-3 py-2 text-xs text-gray-600 max-w-[260px] truncate">{String(r.notes || "")}</td>

                    <td role="cell" data-label="Действия" className="px-3 py-2 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          className="px-3 py-1.5 rounded-lg border bg-white hover:bg-gray-50"
                          onClick={() => startEdit(r)}
                          disabled={saving}
                        >
                          Редактировать
                        </button>
                        <button
                          type="button"
                          className="px-3 py-1.5 rounded-lg border bg-white hover:bg-gray-50"
                          onClick={() => remove(r.id)}
                          disabled={saving}
                        >
                          Удалить
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {loading && (
                <tr role="row">
                  <td role="cell" colSpan={11} className="px-3 py-6 text-center text-gray-500">
                    Загрузка…
                  </td>
                </tr>
              )}

              {!loading && !sorted.length && (
                <tr role="row">
                  <td role="cell" colSpan={11} className="px-3 py-6 text-center text-gray-400">
                    Нет продаж
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="text-[11px] text-gray-400">
          Если изменились рецептура или себестоимость, пересчитайте себестоимость за месяц, чтобы обновить прибыль, маржу и месячные итоги.
        </div>
      </div>
    </div>
  );
}
