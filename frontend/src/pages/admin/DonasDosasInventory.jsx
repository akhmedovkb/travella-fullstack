import {donasLabel} from '../../utils/donasLabels';
import {useDonasBase} from '../../utils/donasNavigation';
// frontend/src/pages/admin/DonasDosasInventory.jsx
import { useEffect, useMemo, useState } from "react";
import { apiDelete, apiGet, apiPost, apiPut } from "../../api";
import { tError, tSuccess } from "../../shared/toast";

function toNum(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
}
function fmtQty(n) {
  const v = Math.round(toNum(n) * 1000) / 1000;
  return v.toLocaleString("ru-RU");
}
function fmtMoney(n) {
  const v = Math.round(toNum(n));
  return v.toLocaleString("ru-RU");
}
function todayISO() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}
function isISODate(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
}

const REASONS_OUT = [
  { value: "consume", label: "Списание (использовано/производство)" },
  { value: "waste", label: "Списание (порча/утиль)" },
  { value: "correction", label: "Корректировка" },
  { value: "other", label: "Другое" },
];

export default function DonasDosasInventory() {
  const inApp=useDonasBase().startsWith('/tikka/');
  const [tab, setTab] = useState("stock"); // stock | purchases | ledger

  // Stock
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState("");

  const [items, setItems] = useState([]);
  const [q, setQ] = useState("");
  const [onlyLow, setOnlyLow] = useState(false);

  // Create item
  const [newName, setNewName] = useState("");
  const [newUnit, setNewUnit] = useState("pcs");
  const [newMin, setNewMin] = useState("");
  const [newActive, setNewActive] = useState(true);
  const [creating, setCreating] = useState(false);

  // IN/OUT modal
  const [modalOpen, setModalOpen] = useState(false);
  const [mode, setMode] = useState("in"); // in|out
  const [activeItem, setActiveItem] = useState(null);

  const [mQty, setMQty] = useState("");
  const [mReasonOut, setMReasonOut] = useState("consume");
  const [mNote, setMNote] = useState("");
  const [mDate, setMDate] = useState(todayISO());

  // Для IN (закупка -> finance)
  const [mFinanceType, setMFinanceType] = useState("opex"); // opex|capex
  const [mVendor, setMVendor] = useState("");
  const [mUnitPrice, setMUnitPrice] = useState("");

  // Purchases tab
  const [pLoading, setPLoading] = useState(false);
  const [pError, setPError] = useState("");
  const [purchases, setPurchases] = useState([]);
  const [pOffset, setPOffset] = useState(0);
  const [pLimit] = useState(50);
  const [pHasMore, setPHasMore] = useState(true);

  // Purchase details modal
  const [pModalOpen, setPModalOpen] = useState(false);
  const [pActive, setPActive] = useState(null);
  const [pLines, setPLines] = useState([]);
  const [pBusy, setPBusy] = useState(false);

  // Ledger
  const [lLoading, setLLoading] = useState(false);
  const [lError, setLError] = useState("");
  const [ledger, setLedger] = useState([]);
  const [lItemId, setLItemId] = useState("");
  const [lOffset, setLOffset] = useState(0);
  const [lLimit] = useState(50);
  const [lHasMore, setLHasMore] = useState(true);

  async function loadLedgerPage(offset, { append, itemId } = {}) {
    setLLoading(true);
    setLError("");

    try {
      const qs = new URLSearchParams({
        limit: String(lLimit),
        offset: String(offset),
      });

      const effectiveItemId = itemId ?? lItemId;
      if (effectiveItemId) qs.append("item_id", effectiveItemId);

      const r = await apiGet(`/api/admin/donas/inventory/ledger?${qs.toString()}`, "admin");
      const arr = Array.isArray(r?.ledger) ? r.ledger : [];

      setLedger((prev) => (append ? prev.concat(arr) : arr));
      setLOffset(offset);
      setLHasMore(arr.length >= lLimit);
    } catch (e) {
      console.error(e);
      setLError("Не удалось загрузить движения склада");
      if (!append) setLedger([]);
      setLHasMore(false);
    } finally {
      setLLoading(false);
    }
  }

  async function loadStock() {
    setLoading(true);
    setError("");
    try {
      const r = await apiGet("/api/admin/donas/inventory/stock", "admin");
      const arr = Array.isArray(r?.stock) ? r.stock : [];
      setItems(arr);
    } catch (e) {
      console.error(e);
      setError("Не удалось загрузить остатки");
      setItems([]);
    } finally {
      setLoading(false);
    }
  }

  async function loadPurchasesPage(offset, { append } = { append: false }) {
    setPLoading(true);
    setPError("");
    try {
      const r = await apiGet(
        `/api/admin/donas/inventory/purchases?limit=${encodeURIComponent(pLimit)}&offset=${encodeURIComponent(
          offset
        )}`,
        "admin"
      );
      const arr = Array.isArray(r?.purchases) ? r.purchases : [];
      setPurchases((prev) => (append ? prev.concat(arr) : arr));
      setPOffset(offset);
      setPHasMore(arr.length >= pLimit);
    } catch (e) {
      console.error(e);
      setPError("Не удалось загрузить закупки");
      if (!append) setPurchases([]);
      setPHasMore(false);
    } finally {
      setPLoading(false);
    }
  }

  async function refreshTab(nextTab = tab) {
    if (nextTab === "stock") return loadStock();
    if (nextTab === "purchases") return loadPurchasesPage(0, { append: false });
    if (nextTab === "ledger") return loadLedgerPage(0, { append: false });
  }

  useEffect(() => {
    refreshTab("stock");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    const s = String(q || "").trim().toLowerCase();
    let arr = items.slice();

    if (s) arr = arr.filter((x) => String(x.name || "").toLowerCase().includes(s));
    if (onlyLow) arr = arr.filter((x) => toNum(x.on_hand) <= toNum(x.min_qty));

    arr.sort((a, b) => {
      const al = toNum(a.on_hand) <= toNum(a.min_qty) ? 0 : 1;
      const bl = toNum(b.on_hand) <= toNum(b.min_qty) ? 0 : 1;
      if (al !== bl) return al - bl;
      return String(a.name || "").localeCompare(String(b.name || ""));
    });

    return arr;
  }, [items, q, onlyLow]);

  function openAdjust(item, nextMode) {
    setActiveItem(item);
    setMode(nextMode);
    setMQty("");
    setMReasonOut("consume");
    setMNote("");
    setMDate(todayISO());
    setMFinanceType("opex");
    setMVendor("");
    setMUnitPrice("");
    setModalOpen(true);
  }

  function closeModal() {
    setModalOpen(false);
    setActiveItem(null);
  }

  async function createItem() {
    const name = String(newName || "").trim();
    if (!name) return tError("Укажи название");

    setCreating(true);
    try {
      await apiPost(
        "/api/admin/donas/inventory/items",
        {
          name,
          unit: String(newUnit || "").trim() || "pcs",
          min_qty: toNum(newMin),
          is_active: !!newActive,
        },
        "admin"
      );
      tSuccess("Позиция добавлена");
      setNewName("");
      setNewUnit("pcs");
      setNewMin("");
      setNewActive(true);
      await loadStock();
    } catch (e) {
      console.error(e);
      const msg = e?.response?.data?.error || e?.message || "Не удалось добавить позицию";
      tError(msg);
    } finally {
      setCreating(false);
    }
  }

  async function setItemActive(item, is_active) {
    setBusyId(item.id);
    try {
      const r = await apiPut(
        `/api/admin/donas/inventory/items/${item.id}`,
        { is_active: !!is_active },
        "admin"
      );
      const next = r?.item || { ...item, is_active: !!is_active };
      setItems((prev) => prev.map((x) => (String(x.id) === String(item.id) ? { ...x, ...next } : x)));
      tSuccess("Сохранено");
    } catch (e) {
      console.error(e);
      tError("Не удалось обновить");
    } finally {
      setBusyId(null);
    }
  }

  async function renameItem(item, name) {
    const nm = String(name || "").trim();
    if (!nm) return tError("Название не может быть пустым");

    setBusyId(item.id);
    try {
      const r = await apiPut(`/api/admin/donas/inventory/items/${item.id}`, { name: nm }, "admin");
      const next = r?.item || { ...item, name: nm };
      setItems((prev) => prev.map((x) => (String(x.id) === String(item.id) ? { ...x, ...next } : x)));
      tSuccess("Сохранено");
    } catch (e) {
      console.error(e);
      const msg = e?.response?.data?.error || e?.message || "Не удалось сохранить";
      tError(msg);
    } finally {
      setBusyId(null);
    }
  }

  async function deactivateItem(item) {
    if (!item) return;
    const ok = window.confirm(`Деактивировать позицию “${item.name}”? История останется.`);
    if (!ok) return;

    setBusyId(item.id);
    try {
      await apiDelete(`/api/admin/donas/inventory/items/${item.id}`, "admin");
      tSuccess("Деактивировано");
      await loadStock();
    } catch (e) {
      console.error(e);
      const msg = e?.response?.data?.error || e?.message || "Не удалось деактивировать";
      tError(msg);
    } finally {
      setBusyId(null);
    }
  }

  async function saveMinAndUnit(item, { min_qty, unit }) {
    setBusyId(item.id);
    try {
      const payload = {
        min_qty: toNum(min_qty),
        unit: String(unit || "").trim() || item.unit || "pcs",
      };
      const updated = await apiPut(`/api/admin/donas/inventory/items/${item.id}`, payload, "admin");
      const next = updated?.item || payload;
      setItems((prev) => prev.map((x) => (String(x.id) === String(item.id) ? { ...x, ...next } : x)));
      tSuccess("Сохранено");
    } catch (e) {
      console.error(e);
      tError("Не удалось сохранить");
    } finally {
      setBusyId(null);
    }
  }

  async function submitAdjust() {
    const item = activeItem;
    if (!item) return;

    const qty = toNum(mQty);
    if (!(qty > 0)) return tError("Укажи количество > 0");
    if (!isISODate(mDate)) return tError("Укажите дату в формате ГГГГ-ММ-ДД.");

    setBusyId(item.id);
    try {
      if (mode === "in") {
        await apiPost(
          "/api/admin/donas/inventory/purchases",
          {
            purchased_at: mDate,
            finance_type: mFinanceType,
            vendor: mVendor,
            notes: mNote,
            items: [{ item_id: item.id, qty, unit_price: toNum(mUnitPrice) }],
          },
          "admin"
        );
        tSuccess("Поступление учтено");
      } else {
        await apiPost(
          "/api/admin/donas/inventory/consume",
          { date: mDate, reason: mReasonOut, notes: mNote, items: [{ item_id: item.id, qty }] },
          "admin"
        );
        tSuccess("Списание учтено");
      }

      closeModal();

      await loadStock();
      if (tab === "purchases") await loadPurchasesPage(0, { append: false });
      if (tab === "ledger") await loadLedgerPage(0, { append: false });
    } catch (e) {
      console.error(e);
      const msg =
        e?.response?.data?.error ||
        e?.message ||
        (mode === "out" ? "Не удалось списать" : "Не удалось учесть поступление");
      tError(msg);
    } finally {
      setBusyId(null);
    }
  }

  async function openPurchase(p) {
    if (!p?.id) return;
    setPBusy(true);
    setPActive(null);
    setPLines([]);
    setPModalOpen(true);
    try {
      const r = await apiGet(`/api/admin/donas/inventory/purchases/${p.id}`, "admin");
      setPActive(r?.purchase || null);
      setPLines(Array.isArray(r?.items) ? r.items : []);
    } catch (e) {
      console.error(e);
      tError("Не удалось открыть закупку");
      setPModalOpen(false);
    } finally {
      setPBusy(false);
    }
  }

  function closePurchaseModal() {
    setPModalOpen(false);
    setPActive(null);
    setPLines([]);
  }

  function TabBtn({ id, label }) {
    const active = tab === id;
    return (
      <button
        type="button"
        onClick={() => {
          setTab(id);
          refreshTab(id);
        }}
        className={`px-3 py-2 rounded-xl border text-sm ${
          active ? "bg-black text-white border-black" : "bg-white hover:bg-gray-50 text-gray-800"
        }`}
      >
        {label}
      </button>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-4">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <div className="text-xs text-gray-500">Учёт Dona’s Dosas</div>
          <h1 className="text-2xl font-semibold">{inApp?'Склад':"Склад"}</h1>
          <div className="text-sm text-gray-600">
            Поступления, списания и текущие остатки.
          </div>
        </div>

        <div className="flex items-center gap-2">
          <TabBtn id="stock" label={inApp?'Остатки':"Остатки"} />
          <TabBtn id="purchases" label={inApp?'Закупки':"Закупки"} />
          <TabBtn id="ledger" label={inApp?'Движения':"Движения"} />
          <button
            type="button"
            onClick={() => refreshTab(tab)}
            className="px-3 py-2 rounded-xl border bg-white text-gray-800 hover:bg-gray-50"
            disabled={tab === "stock" ? loading : tab === "purchases" ? pLoading : lLoading}
          >
            {tab === "stock"
              ? loading
                ? "Обновляю…"
                : "Обновить"
              : tab === "purchases"
              ? pLoading
                ? "Обновляю…"
                : "Обновить"
              : lLoading
              ? "Обновляю…"
              : "Обновить"}
          </button>
        </div>
      </div>

      {tab === "stock" && (
        <>
          {/* Create item */}
          <div className="bg-white border rounded-2xl p-4">
            <div className="flex flex-col md:flex-row md:items-end gap-3">
              <div className="flex-1">
                <div className="text-xs text-gray-500 mb-1">Новая позиция</div>
                <input aria-label="Новая позиция"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Например: рисовая мука"
                  className="w-full px-3 py-2 rounded-xl border bg-white"
                />
              </div>

              <div>
                <div className="text-xs text-gray-500 mb-1">Ед.</div>
                <input aria-label="Ед."
                  value={newUnit}
                  onChange={(e) => setNewUnit(e.target.value)}
                  className="w-28 px-3 py-2 rounded-xl border bg-white"
                  placeholder="шт. / кг / л"
                />
              </div>

              <div>
                <div className="text-xs text-gray-500 mb-1">Мин.</div>
                <input aria-label="Минимальный остаток"
                  inputMode="decimal"
                  value={newMin}
                  onChange={(e) => setNewMin(e.target.value)}
                  className="w-28 px-3 py-2 rounded-xl border bg-white"
                  placeholder="0"
                />
              </div>

              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border bg-white text-sm">
                <input type="checkbox" checked={newActive} onChange={(e) => setNewActive(e.target.checked)} />{inApp?'Активно':"Активно"}</label>

              <button
                type="button"
                onClick={createItem}
                disabled={creating}
                className="px-4 py-2 rounded-xl bg-black text-white hover:bg-gray-900 disabled:opacity-60"
              >
                {creating ? "Добавляю…" : "Добавить"}
              </button>
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-col md:flex-row md:items-center gap-2">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Поиск: ингредиент…"
              className="w-full md:w-[420px] px-3 py-2 rounded-xl border bg-white"
            />
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border bg-white text-sm">
              <input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} />
              Только ниже минимума
            </label>

            <div className="text-sm text-gray-600 md:ml-auto">
              Позиции: <span className="font-semibold">{filtered.length}</span>
            </div>
          </div>

          {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700">{error}</div>}

          <div className="bg-white border rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table role="table" data-mobile-cards="true" className="min-w-full text-sm">
                <thead role="rowgroup" className="bg-gray-50 text-gray-700">
                  <tr role="row">
                    <th role="columnheader" scope="col" className="text-left p-3">Ингредиент</th>
                    <th role="columnheader" scope="col" className="text-left p-3">Ед.</th>
                    <th role="columnheader" scope="col" className="text-right p-3">Остаток</th>
                    <th role="columnheader" scope="col" className="text-right p-3">Мин.</th>
                    <th role="columnheader" scope="col" className="text-right p-3">Действия</th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {loading && (
                    <tr role="row">
                      <td role="cell" className="p-4 text-gray-500" colSpan={5}>
                        Загрузка…
                      </td>
                    </tr>
                  )}

                  {!loading && filtered.length === 0 && (
                    <tr role="row">
                      <td role="cell" className="p-4 text-gray-500" colSpan={5}>
                        Ничего не найдено
                      </td>
                    </tr>
                  )}

                  {!loading &&
                    filtered.map((it) => {
                      const name = it.name || `#${it.id}`;
                      const unit = it.unit || "pcs";
                      const qty = toNum(it.on_hand);
                      const min = toNum(it.min_qty);
                      const low = qty <= min;

                      return (
                        <Row
                          key={it.id}
                          item={it}
                          name={name}
                          unit={unit}
                          qty={qty}
                          min={min}
                          low={low}
                          busy={String(busyId) === String(it.id)}
                          onRename={(nm) => renameItem(it, nm)}
                          onToggleActive={(v) => setItemActive(it, v)}
                          onDeactivate={() => deactivateItem(it)}
                          onIn={() => openAdjust(it, "in")}
                          onOut={() => openAdjust(it, "out")}
                          onSaveMeta={saveMinAndUnit}
                        />
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>

          {/* IN/OUT Modal */}
          {modalOpen && activeItem && (
            <div aria-label="Операция со складом" aria-modal="true" role="dialog" data-business-dialog="true" className="fixed inset-0 z-50 flex items-center justify-center p-3">
              <div className="absolute inset-0 bg-black/40" onClick={closeModal} />
              <div data-dialog-panel="true" className="relative w-full max-w-lg bg-white rounded-2xl border shadow-xl overflow-hidden">
                <div data-dialog-head="true" className="p-4 border-b bg-gray-50">
                  <div className="text-xs text-gray-500">Склад</div>
                  <div className="text-lg font-semibold">
                    {mode === "in" ? "Поступление" : "Списание"} —{" "}
                    <span className="text-gray-800">{activeItem.name}</span>
                  </div>
                  <div className="text-sm text-gray-600">
                    Текущий остаток: <span className="font-semibold">{fmtQty(activeItem.on_hand)}</span>{" "}
                    {donasLabel(activeItem.unit)}
                  </div>
                </div>

                <div className="p-4 space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <div className="text-xs text-gray-500 mb-1">Дата</div>
                      <input aria-label="Дата"
                        type="date"
                        value={mDate}
                        onChange={(e) => setMDate(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border"
                      />
                    </div>

                    <div>
                      <div className="text-xs text-gray-500 mb-1">Количество</div>
                      <div className="flex gap-2">
                        <input
                          inputMode="decimal"
                          aria-label="Количество" value={mQty}
                          onChange={(e) => setMQty(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border"
                          placeholder="Напр. 2.5"
                        />
                        <div className="px-3 py-2 rounded-xl border bg-gray-50 text-gray-700 whitespace-nowrap">
                          {donasLabel(activeItem.unit || "ед.")}
                        </div>
                      </div>
                    </div>
                  </div>

                  {mode === "out" ? (
                    <div>
                      <div className="text-xs text-gray-500 mb-1">Причина</div>
                      <select aria-label="Причина"
                        value={mReasonOut}
                        onChange={(e) => setMReasonOut(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border bg-white"
                      >
                        {REASONS_OUT.map((r) => (
                          <option key={r.value} value={r.value}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <div className="text-xs text-gray-500 mb-1">Вид расходов</div>
                        <select aria-label="Вид расходов"
                          value={mFinanceType}
                          onChange={(e) => setMFinanceType(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border bg-white"
                        >
                          <option value="opex">Текущие расходы</option>
                          <option value="capex">Капитальные расходы</option>
                        </select>
                      </div>
                      <div>
                        <div className="text-xs text-gray-500 mb-1">Цена за ед. (опц.)</div>
                        <input aria-label="Цена за ед. (опц.)"
                          inputMode="decimal"
                          value={mUnitPrice}
                          onChange={(e) => setMUnitPrice(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border"
                          placeholder="0"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <div className="text-xs text-gray-500 mb-1">Поставщик (опц.)</div>
                        <input aria-label="Поставщик (опц.)"
                          value={mVendor}
                          onChange={(e) => setMVendor(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border"
                          placeholder="Например: название поставщика"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="text-xs text-gray-500 mb-1">Комментарий (опционально)</div>
                    <textarea aria-label="Комментарий (опционально)"
                      value={mNote}
                      onChange={(e) => setMNote(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border"
                      rows={3}
                      placeholder={mode === "in" ? "Напр: чек №…" : "Напр: списание по смене…"}
                    />
                  </div>
                </div>

                <div data-dialog-actions="true" className="p-4 border-t flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="px-4 py-2 rounded-xl border bg-white hover:bg-gray-50"
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    onClick={submitAdjust}
                    className={`px-4 py-2 rounded-xl text-white ${
                      mode === "in" ? "bg-emerald-600 hover:bg-emerald-700" : "bg-rose-600 hover:bg-rose-700"
                    }`}
                    disabled={!!busyId}
                  >
                    Сохранить
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {tab === "purchases" && (
        <>
          {pError && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700">{pError}</div>}

          <div className="bg-white border rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table role="table" data-mobile-cards="true" className="min-w-full text-sm">
                <thead role="rowgroup" className="bg-gray-50 text-gray-700">
                  <tr role="row">
                    <th role="columnheader" scope="col" className="text-left p-3">Дата</th>
                    <th role="columnheader" scope="col" className="text-left p-3">Поставщик</th>
                    <th role="columnheader" scope="col" className="text-left p-3">Тип</th>
                    <th role="columnheader" scope="col" className="text-right p-3">Позиций</th>
                    <th role="columnheader" scope="col" className="text-right p-3">Итого</th>
                    <th role="columnheader" scope="col" className="text-left p-3">Примечание</th>
                    <th role="columnheader" scope="col" className="text-right p-3">Действия</th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {pLoading && purchases.length === 0 && (
                    <tr role="row">
                      <td role="cell" className="p-4 text-gray-500" colSpan={7}>
                        Загрузка…
                      </td>
                    </tr>
                  )}

                  {!pLoading && purchases.length === 0 && (
                    <tr role="row">
                      <td role="cell" className="p-4 text-gray-500" colSpan={7}>
                        Закупок пока нет
                      </td>
                    </tr>
                  )}

                  {purchases.map((p) => (
                    <tr role="row" key={p.id} className="border-t">
                      <td role="cell" data-label="Дата" className="p-3 whitespace-nowrap">{String(p.purchased_at || "").slice(0, 10)}</td>
                      <td role="cell" data-label="Поставщик" className="p-3">{p.vendor || <span className="text-gray-400">—</span>}</td>
                      <td role="cell" data-label="Тип" className="p-3">
                        <span
                          className={`px-2 py-1 rounded-lg text-xs border ${
                            String(p.finance_type || "").toLowerCase() === "capex"
                              ? "bg-blue-50 border-blue-200 text-blue-700"
                              : "bg-emerald-50 border-emerald-200 text-emerald-700"
                          }`}
                        >
                          {donasLabel((p.finance_type || "opex").toUpperCase())}
                        </span>
                      </td>
                      <td role="cell" data-label="Позиций" className="p-3 text-right">{p.lines}</td>
                      <td role="cell" data-label="Итого" className="p-3 text-right font-semibold">{fmtMoney(p.total_sum)}</td>
                      <td role="cell" data-label="Примечание" className="p-3 max-w-[320px]">
                        <div className="truncate">{p.notes || <span className="text-gray-400">—</span>}</div>
                      </td>
                      <td role="cell" data-label="Действия" className="p-3 text-right">
                        <button
                          type="button"
                          onClick={() => openPurchase(p)}
                          className="px-3 py-1.5 rounded-lg border bg-white hover:bg-gray-50"
                        >
                          Подробнее
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="p-3 border-t flex items-center justify-between">
              <div className="text-sm text-gray-600">
                Показано: <span className="font-semibold">{purchases.length}</span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={pLoading || pOffset === 0}
                  onClick={() => loadPurchasesPage(0, { append: false })}
                  className="px-3 py-2 rounded-xl border bg-white hover:bg-gray-50 disabled:opacity-60"
                >
                  В начало
                </button>
                <button
                  type="button"
                  disabled={pLoading || !pHasMore}
                  onClick={() => loadPurchasesPage(pOffset + pLimit, { append: true })}
                  className="px-3 py-2 rounded-xl border bg-white hover:bg-gray-50 disabled:opacity-60"
                >
                  {pLoading ? "Загрузка…" : pHasMore ? "Показать ещё" : "Конец"}
                </button>
              </div>
            </div>
          </div>

          {/* Purchase details modal */}
          {pModalOpen && (
            <div aria-label="Операция со складом" aria-modal="true" role="dialog" data-business-dialog="true" className="fixed inset-0 z-50 flex items-center justify-center p-3">
              <div className="absolute inset-0 bg-black/40" onClick={closePurchaseModal} />
              <div data-dialog-panel="true" className="relative w-full max-w-3xl bg-white rounded-2xl border shadow-xl overflow-hidden">
                <div data-dialog-head="true" className="p-4 border-b bg-gray-50 flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs text-gray-500">Состав закупки</div>
                    <div className="text-lg font-semibold">
                      {pActive?.id ? (
                        <>
                          #{pActive.id} • {String(pActive.purchased_at || "").slice(0, 10)} •{" "}
                          {(pActive.finance_type || "opex").toUpperCase()}
                        </>
                      ) : (
                        "Загрузка…"
                      )}
                    </div>
                    <div className="text-sm text-gray-600">
                      Поставщик: <span className="font-semibold">{pActive?.vendor || "—"}</span>
                      {pActive?.notes ? (
                        <>
                          {" "}
                          • Примечание: <span className="font-semibold">{pActive.notes}</span>
                        </>
                      ) : null}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={closePurchaseModal}
                    className="px-3 py-2 rounded-xl border bg-white hover:bg-gray-50"
                  >
                    Закрыть
                  </button>
                </div>

                <div className="p-4">
                  {pBusy && <div className="p-3 rounded-xl bg-gray-50 border text-gray-600">Загрузка…</div>}

                  {!pBusy && (
                    <div className="bg-white border rounded-2xl overflow-hidden">
                      <div className="overflow-x-auto">
                        <table role="table" data-mobile-cards="true" className="min-w-full text-sm">
                          <thead role="rowgroup" className="bg-gray-50 text-gray-700">
                            <tr role="row">
                              <th role="columnheader" scope="col" className="text-left p-3">Позиция</th>
                              <th role="columnheader" scope="col" className="text-left p-3">Единица</th>
                              <th role="columnheader" scope="col" className="text-right p-3">Количество</th>
                              <th role="columnheader" scope="col" className="text-right p-3">Цена за единицу</th>
                              <th role="columnheader" scope="col" className="text-right p-3">Итого</th>
                            </tr>
                          </thead>
                          <tbody role="rowgroup">
                            {pLines.length === 0 && (
                              <tr role="row">
                                <td role="cell" className="p-4 text-gray-500" colSpan={5}>
                                  Нет строк
                                </td>
                              </tr>
                            )}

                            {pLines.map((ln) => (
                              <tr role="row" key={ln.id} className="border-t">
                                <td role="cell" data-label="Позиция" className="p-3">{ln.name || `#${ln.item_id}`}</td>
                                <td role="cell" data-label="Единица" className="p-3">{donasLabel(ln.unit || "—")}</td>
                                <td role="cell" data-label="Количество" className="p-3 text-right">{fmtQty(ln.qty)}</td>
                                <td role="cell" data-label="Цена за единицу" className="p-3 text-right">{fmtMoney(ln.unit_price)}</td>
                                <td role="cell" data-label="Итого" className="p-3 text-right font-semibold">{fmtMoney(ln.total)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {tab === "ledger" && (
        <>
          <div className="flex items-center gap-3 mb-3">
            <select
              value={lItemId}
              onChange={(e) => {
                const v = e.target.value;
                setLItemId(v);
                loadLedgerPage(0, { append: false, itemId: v });
              }}
              className="px-3 py-2 rounded-xl border bg-white"
            >
              <option value="">Все позиции</option>
              {items.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.name}
                </option>
              ))}
            </select>

            <div className="text-sm text-gray-600">
              Клик по строке откроет закупку (если есть).
            </div>
          </div>

          {lError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700">{lError}</div>
          )}

          <div className="bg-white border rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table role="table" data-mobile-cards="true" className="min-w-full text-sm">
                <thead role="rowgroup" className="bg-gray-50 text-gray-700">
                  <tr role="row">
                    <th role="columnheader" scope="col" className="p-3 text-left">Дата</th>
                    <th role="columnheader" scope="col" className="p-3 text-left">Позиция</th>
                    <th role="columnheader" scope="col" className="p-3 text-left">Тип</th>
                    <th role="columnheader" scope="col" className="p-3 text-right">Количество</th>
                    <th role="columnheader" scope="col" className="p-3 text-left">Причина</th>
                    <th role="columnheader" scope="col" className="p-3 text-left">Примечание</th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {lLoading && ledger.length === 0 && (
                    <tr role="row">
                      <td role="cell" colSpan={6} className="p-4 text-gray-500">
                        Загрузка…
                      </td>
                    </tr>
                  )}

                  {!lLoading && ledger.length === 0 && (
                    <tr role="row">
                      <td role="cell" colSpan={6} className="p-4 text-gray-500">
                        Нет операций
                      </td>
                    </tr>
                  )}

                  {ledger.map((row) => {
                    const isIn = row.direction === "in";
                    const purchaseId = row.purchase_id ?? row.purchaseId ?? null;
                    const clickable = !!purchaseId;

                    return (
                      <tr role="row"
                        key={row.id}
                        className={`border-t ${clickable ? "cursor-pointer hover:bg-gray-50" : ""}`}
                        title={clickable ? `Открыть закупку #${purchaseId}` : ""}
                        onClick={() => {
                          if (!purchaseId) return;
                          openPurchase({ id: purchaseId });
                        }}
                      >
                        <td role="cell" data-label="Дата" className="p-3">{String(row.created_at || "").slice(0, 10)}</td>

                        <td role="cell" data-label="Позиция" className="p-3">
                          <div className="flex items-center gap-2">
                            <span>{row.item_name || row.item_id}</span>
                            {clickable && (
                              <span className="px-2 py-0.5 rounded-lg text-xs border bg-indigo-50 border-indigo-200 text-indigo-700">
                                Закупка №{purchaseId}
                              </span>
                            )}
                          </div>
                        </td>

                        <td role="cell" data-label="Тип" className="p-3">
                          <span
                            className={`px-2 py-1 rounded-lg text-xs border ${
                              isIn
                                ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                                : "bg-rose-50 border-rose-200 text-rose-700"
                            }`}
                          >
                            {isIn ? "Поступление" : "Списание"}
                          </span>
                        </td>

                        <td role="cell" data-label="Количество" className="p-3 text-right font-semibold">
                          {isIn ? "+" : "-"}
                          {fmtQty(row.qty)}
                        </td>

                        <td role="cell" data-label="Причина" className="p-3">{donasLabel(row.reason || "—")}</td>

                        <td role="cell" data-label="Примечание" className="p-3 max-w-[300px]">
                          <div className="truncate">{row.notes || "—"}</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="p-3 border-t flex justify-end gap-2">
              <button
                disabled={!lHasMore || lLoading}
                onClick={() => loadLedgerPage(lOffset + lLimit, { append: true })}
                className="px-3 py-2 rounded-xl border bg-white hover:bg-gray-50 disabled:opacity-60"
              >
                {lLoading ? "Загрузка…" : "Показать ещё"}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Row({
  item,
  name,
  unit,
  qty,
  min,
  low,
  busy,
  onRename,
  onToggleActive,
  onDeactivate,
  onIn,
  onOut,
  onSaveMeta,
}) {
  const inApp=useDonasBase().startsWith('/tikka/');
  const [editName, setEditName] = useState(String(name || ""));
  const [editMin, setEditMin] = useState(String(item.min_qty ?? ""));
  const [editUnit, setEditUnit] = useState(String(item.unit ?? "pcs"));

  useEffect(() => {
    setEditName(String(item.name || ""));
    setEditMin(String(item.min_qty ?? ""));
    setEditUnit(String(item.unit ?? "pcs"));
  }, [item?.id, item?.name, item?.min_qty, item?.unit]);

  const isActive = item?.is_active !== false;

  return (
    <tr role="row" className={low ? "bg-rose-50/50" : ""}>
      <td role="cell" data-label="Название" className="p-3">
        <div className="flex flex-col gap-2">
          <input aria-label="Название"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            className="w-full px-2 py-1 rounded-lg border bg-white text-gray-900 font-semibold"
          />
          <div className="flex items-center gap-2 text-xs text-gray-600">
            <label className="inline-flex items-center gap-2 px-2 py-1 rounded-lg border bg-white">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => onToggleActive?.(e.target.checked)}
                disabled={busy}
              />{inApp?'Активно':"Активно"}</label>

            <button
              type="button"
              onClick={() => onRename?.(editName)}
              disabled={busy}
              className="px-2 py-1 rounded-lg border bg-white hover:bg-gray-50 disabled:opacity-60"
            >{inApp?'Сохранить название':"Сохранить название"}</button>

            <button
              type="button"
              onClick={onDeactivate}
              disabled={busy}
              className="px-2 py-1 rounded-lg border bg-white hover:bg-gray-50 text-rose-700 disabled:opacity-60"
            >{inApp?'Отключить':"Отключить"}</button>
          </div>
        </div>
      </td>

      <td role="cell" data-label="Единица" className="p-3">
        <input aria-label="Единица"
          value={editUnit}
          onChange={(e) => setEditUnit(e.target.value)}
          className="w-24 px-2 py-1 rounded-lg border bg-white text-gray-800"
          placeholder="Например: шт., кг или л"
          disabled={busy}
        />
      </td>

      <td role="cell" data-label="Остаток" className="p-3 text-right">
        <span className={low ? "font-bold text-rose-700" : "font-semibold text-gray-900"}>
          {fmtQty(qty)}
        </span>{" "}
        <span className="text-gray-500">{donasLabel(unit)}</span>
      </td>

      <td role="cell" data-label="Минимальный остаток" className="p-3 text-right">
        <input aria-label="Минимальный остаток"
          inputMode="decimal"
          value={editMin}
          onChange={(e) => setEditMin(e.target.value)}
          className="w-24 px-2 py-1 rounded-lg border bg-white text-right"
          placeholder="0"
          disabled={busy}
        />
      </td>

      <td role="cell" data-label="Действия" className="p-3">
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onIn}
            disabled={busy || !isActive}
            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60"
            title={!isActive ? "Позиция отключена" : ""}
          >{inApp?'Поступление':"Поступление"}</button>
          <button
            type="button"
            onClick={onOut}
            disabled={busy || !isActive}
            className="px-3 py-1.5 rounded-lg bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-60"
            title={!isActive ? "Позиция отключена" : ""}
          >{inApp?'Списание':"Списание"}</button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onSaveMeta?.(item, { min_qty: editMin, unit: editUnit })}
            className="px-3 py-1.5 rounded-lg border bg-white hover:bg-gray-50 disabled:opacity-60"
          >{inApp?'Сохранить параметры':"Сохранить параметры"}</button>
        </div>
      </td>
    </tr>
  );
}
