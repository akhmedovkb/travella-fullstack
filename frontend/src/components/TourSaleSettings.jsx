import {agentNet} from '../utils/tourRetail.mjs';
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Programme } from './TourCheckout';

const field = 'mt-1 block w-full rounded-lg border border-gray-300 p-2 font-normal';
const money = (n) => Number(n).toLocaleString('ru-RU');

export function SaleSettings({ f, set, tr, project }) {
  const retail = project?.publication_snapshot?.price;
  const autoNet=project?.commission_pct!=null&&retail?agentNet(retail,Number(project.commission_pct),project.currency):null;
  return (
    <fieldset className="grid gap-4 rounded-xl bg-slate-50 p-4 text-sm font-semibold sm:grid-cols-2">
      <legend>{tr('Тарифы и набор группы', 'Pricing and group size')}</legend>
      <label>{tr('Доплата за перелёт на человека','Flight supplement per traveler')} · {project?.currency}<input type="number" step="0.01" min="0" className={field} placeholder="0" value={f.air_extra??''} onChange={e=>set('air_extra',e.target.value)}/></label>
      <div className="space-y-2">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={!!f.pair_only}
            onChange={(e) => set('pair_only', e.target.checked)}
          />
          {tr('Продажа только парами', 'Sell in pairs only')}
        </label>
        {f.pair_only && (
          <p>
            {Number(f.capacity) % 2
              ? tr('Укажите чётное число мест', 'Enter an even capacity')
              : tr('Всего пар', 'Couple capacity') + ' · ' + Number(f.capacity) / 2}
          </p>
        )}
      </div>
      <label>
        {tr('Минимум оплаченных мест для гарантии', 'Minimum paid places to guarantee departure')}
        <input
          className={field}
          type="number"
          step={f.pair_only ? 2 : 1}
          min="0"
          max={f.capacity}
          value={f.minimum_pax ?? 0}
          onChange={(e) => set('minimum_pax', e.target.value)}
        />
        <small>
          {tr('0 — без порога. Предоплата учитывается.', '0 disables the threshold. Deposits count.')}
        </small>
      </label>
      <label>
        {tr('NET агента за человека', 'Agent NET per person')} · {project?.currency}
        <input
          type="number"
          step="0.01"
          min="0.01"
          max={retail}
          placeholder={retail || tr('По розничной цене', 'Same as retail')}
          className={field}
          readOnly={autoNet!=null}
          value={autoNet??f.agent_price??''}
          onChange={(e) => set('agent_price', e.target.value)}
        />
        {retail > 0 && (
          <small>
            {tr('Розница', 'Retail')} {money(retail)} · {tr('Комиссия', 'Commission')}{' '}
            {money(retail - (autoNet??(f.agent_price || retail)))}
          </small>
        )}
      </label>
      <label>
        {tr('Первый платёж, %', 'First payment, %')}
        <input
          type="number"
          min="1"
          max="100"
          required
          className={field}
          value={f.deposit_pct ?? 100}
          onChange={(e) => set('deposit_pct', e.target.value)}
        />
      </label>
      {Number(f.deposit_pct ?? 100) < 100 && (
        <label>
          {tr('Срок доплаты после закрытия продаж', 'Balance deadline after sales close')}
          <input
            type="date"
            className={field}
            min={f.sales_until}
            max={f.start_date}
            required
            value={f.balance_due || ''}
            onChange={(e) => set('balance_due', e.target.value)}
          />
        </label>
      )}
      <label>
        {tr('Видео для страницы тура', 'Video for the tour page')}
        <input
          className={field}
          placeholder="https://…"
          type="url"
          pattern="https://.+"
          value={f.video_url || ''}
          onChange={(e) => set('video_url', e.target.value)}
        />
      </label>
    </fieldset>
  );
}

export function PaymentSummary({ b, tr }) {
  const [open, setOpen] = useState(false);
  const notices = (b.events || []).filter((e) => e.event.startsWith('notice:'));
  return (
    <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-sm">
      {b.guaranteed_at && !['cancelled', 'expired', 'refunded'].includes(b.status) && (
        <strong className="block text-emerald-700">{tr('Выезд гарантирован', 'Guaranteed departure')}</strong>
      )}
      {b.snapshot.commission_uzs > 0 && (
        <p>
          {tr('Комиссия', 'Commission')} · {money(b.snapshot.commission_uzs)} UZS
        </p>
      )}
      {Number(b.paid_uzs) > 0 && (
        <p>
          {tr('Получено', 'Received')} · {money(b.paid_uzs)} UZS
        </p>
      )}
      {['requested', 'awaiting_payment', 'payment_review'].includes(b.status) && (
        <p className="font-bold">
          {b.status === 'payment_review'
            ? tr('На проверке', 'Under review')
            : tr('Ближайший платёж', 'Next payment')}{' '}
          · {money(b.due_uzs)} UZS
        </p>
      )}
      {b.snapshot.balance_due &&
        Number(b.paid_uzs) === 0 &&
        ['requested', 'awaiting_payment', 'payment_review'].includes(b.status) && (
          <p>
            {tr('Остаток до', 'Balance due by')} {b.snapshot.balance_due} · {money(b.total_uzs - b.due_uzs)}{' '}
            UZS
          </p>
        )}
      {notices.slice(-2).map((e) => (
        <p key={e.event} className="text-slate-700">
          {e.details.message}
        </p>
      ))}
      {b.status === 'paid' && (
        <button
          type="button"
          className="rounded-xl bg-slate-950 px-4 py-3 font-semibold text-white"
          onClick={() => setOpen(true)}
        >
          {tr('Ваучер и программа', 'Voucher and itinerary')}
        </button>
      )}
      {open &&
        b.status === 'paid' &&
        createPortal(
          <div
            className="tour-voucher fixed inset-0 z-[5000] overflow-auto bg-white p-5 text-slate-950"
            role="dialog"
            aria-modal="true"
          >
            <style>
              {
                '@media print{body > *:not(.tour-voucher){display:none!important}body,html,.tour-voucher{position:static!important;overflow:visible!important;height:auto!important}.tour-voucher article{break-inside:avoid}}'
              }
            </style>
            <div className="mx-auto max-w-3xl space-y-4">
              <div className="flex justify-between print:hidden">
                <button onClick={() => setOpen(false)}>{tr('Закрыть', 'Close')}</button>
                <button className="rounded-lg border p-2" onClick={() => window.print()}>
                  {tr('Печать / сохранить PDF', 'Print / save PDF')}
                </button>
              </div>
              <strong>TRAVELLA · {tr('Ваучер', 'Voucher')}</strong>
              <h1 className="text-3xl font-bold">{b.snapshot.title}</h1>
              <p className="break-all">№ {b.id}</p>
              <p>
                {b.organizer_name} · {b.snapshot.start_date} · {tr('Оплачено', 'Paid')}
              </p>
              <p>{b.supplier_reference}</p>
              <ol>
                {b.travelers.map((name, i) => (
                  <li key={i}>
                    {i + 1}. {name}
                  </li>
                ))}
              </ol>
              <Programme snapshot={b.snapshot} />
              <p className="whitespace-pre-line">{b.snapshot.terms}</p>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
