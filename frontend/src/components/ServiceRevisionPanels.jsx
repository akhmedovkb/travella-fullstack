import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiGet, apiPost } from "../api";
import { ChangesList } from "./ModerationReview";
import { moderationChanges } from "../utils/moderationReview";

const button = "min-h-11 rounded-xl border border-[#FFAD7A] bg-white px-4 py-2 font-bold text-[#792A15] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#792A15] disabled:opacity-50";
const primary = button + " !border-[#FF5722] !bg-[#FF5722] !text-[#21140E]";

export function ProviderServiceRevision({ serviceId, refreshKey, onRestore }) {
  const { t } = useTranslation();
  const [revision, setRevision] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const path = `/api/providers/services/${serviceId}/revision`;
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    apiGet(path, "provider", { signal: controller.signal })
      .then(data => setRevision(data.revision))
      .catch(e => { if (e.name !== "AbortError") setError(e.message); });
    return () => controller.abort();
  }, [path, refreshKey]);
  async function act(action) {
    setBusy(true);
    setError("");
    try {
      const data = await apiPost(`${path}/${revision.id}/${action}`, {}, "provider");
      setRevision(current => ({ ...current, ...data.revision }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="mb-4 rounded-2xl border border-[#FFAD7A] bg-[#FFEAD2] p-4 text-sm text-[#612819]">
    <p className="font-bold">{t("service_revision.keep_public")}</p>
    {revision && <p role="status" className="mt-2">{t(`service_revision.${revision.status}`)}</p>}
    {revision?.reason && <p className="mt-1 break-words">{revision.reason}</p>}
    {error && <p role="alert" className="mt-2 break-words text-red-800">{error}</p>}
    {revision && <div className="mt-2 flex flex-wrap gap-2">
      {revision.status === "draft" && <button type="button" className={primary} disabled={busy} onClick={() => act("submit")}>{t("service_revision.send")}</button>}
      {["draft", "pending"].includes(revision.status) && <button type="button" className={button} disabled={busy} onClick={() => act("withdraw")}>{t("service_revision.withdraw")}</button>}
      {["draft", "rejected"].includes(revision.status) && revision.proposed_content && <button type="button" className={button} disabled={busy} onClick={() => onRestore(revision.proposed_content)}>{t("service_revision.load")}</button>}
    </div>}
  </section>;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const safePhoto = value => typeof value === "string" && (/^https:\/\//i.test(value) || /^\/(?!\/)/.test(value) || /^data:image\/(jpeg|png|webp);base64,/i.test(value));
const photos = (data, proof) => (proof ? data.details?.proofImages || data.details?.proof_images : data.images) || [];

function RevisionPhotos({ before, after, proof, t }) {
  const older = photos(before, proof);
  const newer = photos(after, proof);
  if (!Array.isArray(older) || !Array.isArray(newer) || same(older, newer)) return null;
  return <section className="mt-3">
    <h4 className="font-bold">{t(proof ? "service_revision.proof" : "service_revision.photos")}</h4>
    <div className="grid gap-2 sm:grid-cols-2">{[[older, "before"], [newer, "after"]].map(([items, side]) => (
      <div className="min-w-0 rounded-xl bg-[#F1F1F1] p-2" key={side}>
        <p className="font-bold">{t(`service_revision.${side}`)}</p>
        <div className="flex flex-wrap gap-2">{items.filter(safePhoto).map((src, i) => <a key={i} href={src.startsWith("data:") ? undefined : src} target="_blank" rel="noreferrer"><img className="h-24 w-24 rounded-lg object-contain" alt={t(proof ? "service_revision.proof" : "service_revision.photos") + " " + (i + 1)} src={src}/></a>)}</div>
      </div>
    ))}</div>
  </section>;
}

export function AdminServiceRevisions() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState([]);
  const [next, setNext] = useState(null);
  const [item, setItem] = useState(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const root = "/api/admin/service-revisions";
  const load = useCallback(async (before) => {
    try {
      const data = await apiGet(root + (before ? `?before=${before}` : ""), "admin");
      setRows(old => before ? [...old, ...data.items] : data.items);
      setNext(data.nextBefore);
    } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { if (open) load(); }, [open, load]);
  async function inspect(id) {
    setBusy(true);
    setError("");
    setReason("");
    setMessage("");
    try { setItem(await apiGet(`${root}/${id}`, "admin")); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function decide(action) {
    setBusy(true);
    setError("");
    try {
      await apiPost(`${root}/${item.id}/${action}`, { reason }, "admin");
      setMessage(t(`service_revision.${action === "approve" ? "approved" : "rejected"}`));
      setItem(null);
      await load();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  const before = item?.base_content;
  const after = item?.proposed_content;
  const changes = item ? moderationChanges(
    { form:before, details:before.details, images:before.images },
    { form:after, details:after.details, images:after.images },
  ) : [];
  if (item) {
    for (const key of ["title", "description", "price", "vehicle_model", "availability"]) {
      if (!same(before[key], after[key])) changes.unshift({
        label: t(`service_revision.field_${key}`),
        before: Array.isArray(before[key]) ? JSON.stringify(before[key]) : before[key] ?? "—",
        after: Array.isArray(after[key]) ? JSON.stringify(after[key]) : after[key] ?? "—",
      });
    }
  }

  return <section className="mb-4 min-w-0 rounded-2xl border border-[#FFAD7A] bg-white p-4">
    <button type="button" className={button} aria-expanded={open} onClick={() => setOpen(!open)}>{t("service_revision.queue")}</button>
    {open && <div className="mt-3 grid gap-3">
      {error && <p role="alert" className="break-words text-red-800">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!rows.length && !error && <p>{t("service_revision.empty")}</p>}
      {rows.map(row => <button key={row.id} type="button" disabled={busy} className={button + " min-w-0 break-words text-left"} onClick={() => inspect(row.id)}>
        #{row.service_id} · {row.title} · {row.provider_name || row.provider_id}
      </button>)}
      {next && <button type="button" className={button} onClick={() => load(next)}>{t("service_revision.more")}</button>}
      {item && <div className="min-w-0 break-words rounded-xl border border-[#FFEAD2] p-3">
        <h3 className="font-bold">#{item.service_id} · {t("service_revision.compare")}</h3>
        <ChangesList changes={changes}/>
        <RevisionPhotos before={before} after={after} t={t}/>
        <RevisionPhotos before={before} after={after} t={t} proof/>
        <label className="mt-3 block text-sm font-bold">{t("service_revision.reason")}
          <textarea className="mt-1 block w-full rounded-lg border p-2" maxLength={1000} value={reason} onChange={e => setReason(e.target.value)}/>
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={primary} disabled={busy || item.status !== "pending"} onClick={() => decide("approve")}>{t("service_revision.approve")}</button>
          <button type="button" className={button} disabled={busy || !reason.trim() || item.status !== "pending"} onClick={() => decide("reject")}>{t("service_revision.reject")}</button>
        </div>
      </div>}
    </div>}
  </section>;
}
