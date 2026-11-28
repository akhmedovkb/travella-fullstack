import {donasLabel} from '../../utils/donasLabels';
// frontend/src/pages/admin/DonasCapex.jsx

import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost, apiDelete } from "../../api";

function toNum(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
}

function money(n) {
  return Math.round(toNum(n)).toLocaleString("ru-RU");
}

function monthRange(ym) {
  // ym: "YYYY-MM"
  const y = Number(String(ym).slice(0, 4));
  const m = Number(String(ym).slice(5, 7)); // 1..12
  const from = `${ym}-01`;
  // last day of month: day 0 of next month
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const to = `${ym}-${String(last).padStart(2, "0")}`;
  return { from, to };
}

const CATS = [
  "Equipment",
  "Truck/Vehicle",
  "Renovation",
  "Tools",
  "Furniture",
  "Electronics",
  "Branding/Signage",
  "License/Legal",
  "Other",
];

export default function DonasCapex() {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);

  // form
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Equipment");
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");

  async function load() {
    setLoading(true);
    try {
      const { from, to } = monthRange(month);

      // backend: from/to/type
      const r = await apiGet(
        `/api/admin/donas/purchases?from=${encodeURIComponent(from)}&to=${encodeURIComponent(
          to
        )}&type=capex`
      );

      // backend returns { rows: [...] }
      setItems(Array.isArray(r?.rows) ? r.rows : []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  const total = useMemo(() => {
    return items.reduce((s, x) => s + toNum(x.total), 0);
  }, [items]);

  async function add() {
    const a = toNum(amount);
    if (!title.trim() || !a) return;

    // CAPEX: investment → date = 1st day of selected month
    const date = `${month}-01`;

    await apiPost(
      "/api/admin/donas/purchases",
      {
        date,
        ingredient: title.trim(),
        qty: 1,
        price: a,
        type: "capex",
        category,
        notes: notes.trim() || null,
      },
      "admin"
    );

    setTitle("");
    setCategory("Equipment");
    setAmount("");
    setNotes("");

    await load();
  }

  async function del(id) {
    if (!id) return;
    if (!confirm("Удалить капитальный расход?")) return;

    // ✅ optimistic UI: remove row immediately
    const prev = items;
    setItems((p) => (Array.isArray(p) ? p.filter((x) => x.id !== id) : p));

    try {
      // ✅ FIX: "admin" must be 3rd arg (role), body must be null
      await apiDelete(`/api/admin/donas/purchases/${id}`, null, "admin");
      // ✅ optionally refresh without blocking UI
      load();
    } catch (e) {
      // rollback by reloading actual list
      setItems(prev);
      await load().catch(() => {});
      alert(e?.data?.error || e?.message || "Не удалось удалить");
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Donas — Капитальные расходы</h1>
          <div className="text-sm text-gray-500">Капитальные расходы (оборудование/активы)</div>
        </div>

        <div className="text-sm">
          Итого за месяц: <b>{money(total)}</b>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow p-4 space-y-4">
        <div className="flex gap-3 items-end">
          <div>
            <div className="text-xs text-gray-600 mb-1">Месяц</div>
            <input aria-label="Месяц"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="border rounded-xl px-3 py-2"
            />
          </div>

          {loading && <div className="text-sm text-gray-500">Загрузка…</div>}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-5 gap-2">
          <div className="md:col-span-2">
            <div className="text-xs text-gray-600 mb-1">Название</div>
            <input aria-label="Название"
              className="w-full border rounded-xl px-3 py-2"
              placeholder="Например: Гриль / Холодильник / Генератор"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div>
            <div className="text-xs text-gray-600 mb-1">Категория</div>
            <select aria-label="Категория"
              className="w-full border rounded-xl px-3 py-2"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {CATS.map((c) => (
                <option key={c} value={c}>
                  {donasLabel(c)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="text-xs text-gray-600 mb-1">Сумма</div>
            <input aria-label="Сумма"
              className="w-full border rounded-xl px-3 py-2"
              placeholder="UZS"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>

          <div className="flex items-end">
            <button
              className="w-full rounded-xl bg-black text-white px-4 py-2 hover:opacity-90"
              onClick={add}
              disabled={!title.trim() || !toNum(amount)}
            >
              Добавить
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1">
          <div className="text-xs text-gray-600 mb-1">Заметки (опционально)</div>
          <input aria-label="Заметки (опционально)"
            className="w-full border rounded-xl px-3 py-2"
            placeholder="Например: аванс / рассрочка / поставщик"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="border rounded-2xl overflow-hidden">
          <div className="px-4 py-3 bg-gray-50 text-sm font-medium flex items-center justify-between">
            <span>Капитальные расходы</span>
            <span className="text-gray-600">Итого: {money(total)}</span>
          </div>

          <div className="overflow-x-auto">
            <table role="table" data-mobile-cards="true" className="min-w-full text-sm">
              <thead role="rowgroup" className="text-gray-600 border-b">
                <tr role="row">
                  <th role="columnheader" scope="col" className="text-left py-2 px-4">Название</th>
                  <th role="columnheader" scope="col" className="text-left py-2 px-4">Категория</th>
                  <th role="columnheader" scope="col" className="text-left py-2 px-4">Заметки</th>
                  <th role="columnheader" scope="col" className="text-right py-2 px-4">Сумма</th>
                  <th role="columnheader" scope="col" className="py-2 px-4"></th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {items.map((x) => (
                  <tr role="row" key={x.id} className="border-b">
                    <td role="cell" data-label="Название" className="py-2 px-4">{x.ingredient || "—"}</td>
                    <td role="cell" data-label="Категория" className="py-2 px-4">{donasLabel(x.category || "—")}</td>
                    <td role="cell" data-label="Заметки" className="py-2 px-4 text-gray-600">{x.notes || "—"}</td>
                    <td role="cell" data-label="Сумма" className="py-2 px-4 text-right">{money(x.total)}</td>
                    <td role="cell" data-label="Действия" className="py-2 px-4 text-right">
                      <button className="text-red-600 hover:underline" onClick={() => del(x.id)}>
                        Удалить
                      </button>
                    </td>
                  </tr>
                ))}

                {items.length === 0 && !loading && (
                  <tr role="row">
                    <td role="cell" colSpan={5} className="py-6 px-4 text-gray-500">
                      Пока пусто
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 text-xs text-gray-500">
            Капитальные расходы учитываются по закупкам. Сумма равна количеству, умноженному на цену; здесь количество равно 1.
          </div>
        </div>
      </div>
    </div>
  );
}
