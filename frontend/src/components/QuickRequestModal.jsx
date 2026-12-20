// frontend/src/components/QuickRequestModal.jsx
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

export default function QuickRequestModal({ open, onClose, onSubmit, serviceTitle, busy:externalBusy = false }) {
  const { t } = useTranslation();
  const titleId = useId();
  const noteId = useId();
  const noteRef = useRef(null);
  const boxRef = useRef(null);
  const submitting=useRef(false);
  const [sending,setSending]=useState(false);
  const [error,setError]=useState(null);
  const busy=externalBusy||sending;

  const tt = (k, def) => {
    const v = t(k);
    return v === k ? def : v;
  };

  useEffect(() => {
    if (open) {
      setError(null);
      // Небольшая задержка, чтобы портал успел смонтироваться
      const id = setTimeout(() => noteRef.current?.focus(), 40);
      return () => clearTimeout(id);
    }
  }, [open]);

  if (!open) return null;

  const handleKeyDown = (e) => {
    if (e.key === "Escape" && !busy) {
      e.stopPropagation();
      onClose?.();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      if (busy) return;
      handleSubmit();
    }
  };

  const handleSubmit = async () => {
    if (busy||submitting.current) return;
    submitting.current=true;setSending(true);
    setError(null);
    try {
      const result = await onSubmit?.(noteRef.current?.value?.trim() || undefined);
      if (result?.error) setError(result.error);
    } finally { submitting.current = false; setSending(false); }

  };

  const handleBackdropClick = () => {
    if (!busy) onClose?.();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      onKeyDown={handleKeyDown}
      aria-modal="true"
      role="dialog"
      aria-labelledby={titleId}
    >
      {/* backdrop */}
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={handleBackdropClick}
      />

      {/* modal */}
      <div
        ref={boxRef}
        className="relative mx-3 max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl border bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="mb-2 text-xl font-bold">
          {tt("public_resale.request_title", "Запрос поставщику")}
        </h2>

        {serviceTitle&&<p className="mb-3 text-sm text-gray-500">{serviceTitle}</p>}
        <label className="block text-sm text-gray-600 mb-1" htmlFor={noteId}>
          {tt("common.note_optional", "Request note (optional):")}
        </label>

        <textarea
          id={noteId}
          ref={noteRef}
          rows={4}
          maxLength={2000}
          className="w-full resize-none rounded-xl border px-3 py-2 outline-none focus:ring-2 focus:ring-orange-500 disabled:opacity-60"
          placeholder={tt("common.comment", "Comment")}
          disabled={busy}
        />

        {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="px-3 py-2 rounded-xl border hover:bg-gray-50 disabled:opacity-60"
          >
            {tt("actions.cancel", "Cancel")}
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={busy}
            className="px-3 py-2 rounded-xl min-h-11 bg-[#ff5722] text-[#21140e] hover:bg-[#ffad7a] font-bold disabled:opacity-60"
            aria-busy={busy ? "true" : "false"}
          >
            {busy ? tt("common.sending", "Отправка...") : tt("public_resale.send_request", "Отправить запрос")}
          </button>
        </div>

      </div>
    </div>,
    document.body
  );
}
