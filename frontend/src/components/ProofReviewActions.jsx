import {mc} from "./moderationText";
import React from 'react';

export default function ProofReviewActions({ status = 'pending', savedStatus = 'pending', disabled = false, onChange }) {
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" disabled={disabled || status === 'approved'} aria-pressed={status === 'approved'} onClick={() => onChange('approved')} className={`rounded-lg border px-3 py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5722] disabled:cursor-default ${status === 'approved' ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-emerald-200 bg-white text-emerald-700'}`}>{status === 'approved' ? mc("✅ Подтверждено") : mc("Подтвердить")}</button>
      <button type="button" disabled={disabled || status === 'rejected'} aria-pressed={status === 'rejected'} onClick={() => onChange('rejected')} className={`rounded-lg border px-3 py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5722] disabled:cursor-default ${status === 'rejected' ? 'border-rose-600 bg-rose-600 text-white' : 'border-rose-200 bg-white text-rose-700'}`}>{status === 'rejected' ? mc("❌ Отклонено") : mc("Отклонить")}</button>
      {status !== 'pending' && <button type="button" disabled={disabled} onClick={() => onChange('pending')} className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5722]">{mc("Сбросить")}</button>}
    </div>
    {status !== savedStatus && <p role="status" className="text-sm font-semibold text-amber-800">{mc("💾 Сохраните изменения, чтобы применить решение.")}</p>}
  </div>;
}
