import BookingTelegramJournal from '../components/BookingTelegramJournal';
import { SaleSettings, PaymentSummary } from '../components/TourSaleSettings';
import { authorTourText } from '../utils/authorTourText';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiGet, apiPost, apiPatch } from '../api';
const ROOT = '/api/author-tour-sales',
  field = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm',
  button = 'rounded-lg bg-[#FF5722] px-4 py-2 font-bold text-white disabled:opacity-50',
  secondary = 'rounded-lg border bg-white px-3 py-2 text-sm disabled:opacity-50';
const amount = (n) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 });
function Field({ label, children }) {
  const id = React.useId();
  return (
    <div className="text-sm font-semibold">
      <label htmlFor={id} className="mb-1 block">
        {label}
      </label>
      {React.Children.map(children, (child, index) =>
        React.isValidElement(child) && index === 0 ? React.cloneElement(child, { id }) : child,
      )}
    </div>
  );
}
export function DepartureForm({ projects, tr, busy, onCreate, projectId, initial = {} }) {
  const [f, setF] = useState({
    project_id: projectId || '',
    start_date: '',
    sales_until: '',
    capacity: projects[0]?.pax || 14,
    uzs_rate: '',
    terms: '',
    bank_details: '',
    ...initial,
    confirmed: false,
  });
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  return (
    <form
      className="space-y-4 rounded-xl bg-white p-5"
      onSubmit={(e) => {
        e.preventDefault();
        onCreate(f);
      }}
    >
      <h2 className="text-xl font-bold">{tr('Открыть продажи заезда', 'Open departure sales')}</h2>
      <p className="text-sm text-gray-600">
        {tr(
          'Сначала подготовьте и опубликуйте карточку проекта. Цена берётся из одобренной версии. Для новых цен создайте новый заезд.',
          'Publish the project card first. The approved price is fixed for this departure. Create a new departure for new prices.',
        )}
      </p>
      {!projectId && (
        <Field label={tr('Проект', 'Project')}>
          <select
            className={field}
            required
            value={f.project_id}
            onChange={(e) => set('project_id', e.target.value)}
          >
            <option value="">—</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} · {p.currency} · {p.pax}
              </option>
            ))}
          </select>
        </Field>
      )}
      {projectId && (
        <p className="text-sm text-gray-600">
          {tr(
            'Даты, состав услуг и условия подставлены из карточки. Изменяйте их только для другого заезда.',
            'Dates, inclusions and conditions come from the tour card. Change them only for a different departure.',
          )}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {[
          [
            'start_date',
            projectId ? tr('Начало заезда', 'Departure start') : tr('Дата начала', 'Start date'),
            'date',
          ],
          ['sales_until', tr('Принимать заявки до', 'Sales deadline'), 'date'],
          ['capacity', tr('Всего мест', 'Total places'), 'number'],
          [
            'uzs_rate',
            tr('UZS за 1 единицу валюты тура (для UZS — 1)', 'UZS per tour currency unit (UZS: 1)'),
            'number',
          ],
        ].map(([k, label, type]) => (
          <Field key={k} label={label}>
            <input
              className={field}
              type={type}
              min={
                type === 'number'
                  ? k === 'capacity'
                    ? '1'
                    : '0.000001'
                  : new Date().toISOString().slice(0, 10)
              }
              step={k === 'uzs_rate' ? '0.000001' : '1'}
              required
              value={f[k]}
              onChange={(e) => set(k, e.target.value)}
            />
          </Field>
        ))}
      </div>
      <SaleSettings {...{ f, set, tr }} project={projects.find((p) => p.id === f.project_id)} />
      <Field
        label={tr(
          'Условия: минимальная группа, размещение, питание, включено / не включено, отмена и возврат',
          'Conditions: minimum group, accommodation, meals, inclusions, cancellation and refunds',
        )}
      >
        <textarea
          className={field}
          rows={5}
          required
          minLength={20}
          value={f.terms}
          onChange={(e) => set('terms', e.target.value)}
        />
      </Field>
      <Field
        label={tr(
          'Банковские реквизиты для оплаты (получатель, счёт, банк, назначение)',
          'Bank transfer instructions (beneficiary, account, bank, payment purpose)',
        )}
      >
        <textarea
          className={field}
          rows={3}
          value={f.bank_details}
          onChange={(e) => set('bank_details', e.target.value)}
        />
      </Field>
      <label className="flex gap-2 text-sm">
        <input
          type="checkbox"
          required
          checked={f.confirmed}
          onChange={(e) => set('confirmed', e.target.checked)}
        />
        {tr(
          'Подтверждаю цену на эти даты, курс и возможность выполнения программы поставщиками.',
          'I confirm this departure price, exchange rate and supplier availability.',
        )}
      </label>
      <button className={button} disabled={busy}>
        {tr('Открыть продажи', 'Open sales')}
      </button>
    </form>
  );
}
export function BookingCard({ b, tr, busy, config, onAction, onPay }) {
  const [reference, setReference] = useState(''),
    [received, setReceived] = useState(false),
    [paidAmount, setPaidAmount] = useState('');
  const labels = {
    requested: tr('Ожидает подтверждения организатора', 'Awaiting organiser confirmation'),
    awaiting_payment: b.snapshot.rehearsal ? tr('Места подтверждены · тест', 'Places confirmed · test') : tr('Ожидает оплаты', 'Awaiting payment'),
    payment_review: tr('Перевод проверяется', 'Transfer under review'),
    paid: tr('Оплачено', 'Paid'),
    cancelled: tr('Отменено', 'Cancelled'),
    expired: tr('Срок истёк', 'Expired'),
    refund_requested: tr('Запрошен возврат', 'Refund requested'),
    refunded: tr('Возвращено', 'Refunded'),
    payment_cancelled: tr('Платёж отменён', 'Payment cancelled'),
  };
  const overdue =
    b.status === 'awaiting_payment' && Number(b.paid_uzs) > 0 && new Date(b.hold_until) <= new Date();
  const act = (action) => onAction(b, { action, reference, received, amount_uzs: paidAmount });
  return (
    <article data-booking={b.id} data-status={b.status} className="space-y-3 rounded-xl border bg-white p-5">
      {b.snapshot.rehearsal && <strong className="text-xs text-slate-600">{b.agent_id ? 'B2B' : 'B2C'} · {tr('Тестовое бронирование','Test reservation')}</strong>}
      <div className="flex flex-wrap justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">{b.snapshot.title}</h2>
          <p>
            {b.snapshot.start_date?.slice(0, 10)} · {b.pax} {tr('гостей', 'guests')} ·{' '}
            {b.is_owner ? b.agent_name : b.organizer_name}
          </p>
          <p className="break-all text-xs text-gray-500">{b.id}</p>
        </div>
        <div>
          <strong className="block text-xl">{amount(b.total_uzs)} UZS</strong>
          <span className="font-semibold text-[#FF5722]">{labels[b.status] || b.status}</span>
        </div>
      </div>
      {b.snapshot.rehearsal && b.snapshot.commission_uzs>0 && (
        <div className="rounded-lg bg-slate-50 p-3 text-sm">
          <p>{tr('Цена для туристов','Retail total')} · {amount(b.snapshot.retail_uzs*b.pax)} UZS</p>
          <p>{tr('Комиссия агента','Agent commission')} · {amount(b.snapshot.commission_uzs)} UZS</p>
          <p className="font-semibold">{tr('Организатору','Due to organizer')} · {amount(b.total_uzs)} UZS</p>
        </div>
      )}
      {!b.snapshot.rehearsal && <BookingTelegramJournal entries={b.events
        .filter(e => e.event === 'telegram_claimed')
        .reverse()
        .map(({created_at, details: d}) => ({
          created_at, bot: d?.bot_key || 'main', bot_username: d?.bot_username,
          status: d?.status === 'sent' ? (d.message_id ? 'accepted' : 'unconfirmed') : d?.status || 'pending',
          message_id: d?.status === 'sent' ? d.message_id : null,
          reason: d?.status === 'skipped' ? 'not_linked' : d?.status === 'failed' ? 'unavailable' : null,
        }))} />}
      {!b.snapshot.rehearsal && <PaymentSummary b={b} tr={tr} />}
      {['requested', 'awaiting_payment'].includes(b.status) && (
        <p className="text-sm">
          {b.snapshot.rehearsal ? tr('Удержание до','Held until') : tr('Срок удержания / оплаты', 'Hold / payment deadline')}:{' '}
          {new Date(b.hold_until).toLocaleString()}
        </p>
      )}
      {overdue && b.is_owner && (
        <button className={secondary} disabled={busy} onClick={() => act('extend-balance')}>
          {tr('Продлить доплату на 24 часа', 'Extend balance deadline by 24 hours')}
        </button>
      )}
      <details>
        <summary className="cursor-pointer text-sm font-semibold">
          {tr('Гости, контакт и условия', 'Travelers, contact and conditions')}
        </summary>
        <div className="mt-2 whitespace-pre-line text-sm">
          {b.travelers.join('\n')}
          <br />
          {b.contact}
          <br />
          {b.note}
          <br />
          {b.snapshot.terms}
        </div>
      </details>
      {b.supplier_reference && (
        <p className="text-sm">
          {tr('Подтверждение', 'Confirmation')}: {b.supplier_reference}
        </p>
      )}
      {b.payment_reference && (
        <p className="text-sm">
          {tr('Ссылка на перевод', 'Transfer reference')}: {b.payment_reference}
        </p>
      )}
      {b.snapshot.rehearsal && (
        <p className="rounded-xl bg-amber-50 p-3">
          {tr('Тестовая бронь. Оплата отключена.', 'Test booking. Payment disabled.')}
        </p>
      )}
      {!b.snapshot.rehearsal && !b.is_owner && !overdue && b.status === 'awaiting_payment' && (
        <div className="space-y-3 rounded-lg bg-[#FFEAD2] p-4">
          {config.payme && b.snapshot.payment_method !== 'bank' && (
            <button disabled={busy} className={button} onClick={() => onPay(b)}>
              {tr('Оплатить через Payme', 'Pay with Payme')}
            </button>
          )}
          {b.snapshot.bank_details && b.snapshot.payment_method !== 'payme' ? (
            <>
              <h3 className="font-bold">{tr('Банковский перевод', 'Bank transfer')}</h3>
              <p className="whitespace-pre-line text-sm">{b.snapshot.bank_details}</p>
              <p className="break-all text-sm">
                {tr('В назначении укажите номер заказа', 'Include booking ID in the payment purpose')}: {b.id}
              </p>
            </>
          ) : (
            !config.payme && (
              <p>
                {tr(
                  'Организатор ещё не настроил способ оплаты. Свяжитесь с ним до перевода средств.',
                  'The organiser has not configured a payment method. Contact them before transferring funds.',
                )}
              </p>
            )
          )}
        </div>
      )}
      {['requested', 'awaiting_payment', 'payment_review', 'paid', 'refund_requested'].includes(b.status) && (
        <>
          <Field
            label={tr(
              'Подтверждение поставщика / банковская ссылка / причина',
              'Supplier reference / bank reference / reason',
            )}
          >
            <input
              disabled={busy}
              className={field}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </Field>
          {b.is_owner && ['payment_review', 'refund_requested'].includes(b.status) && (
            <>
              <Field
                label={tr(
                  'Полученная сумма UZS (при проверке оплаты)',
                  'Received UZS amount (payment verification)',
                )}
              >
                <input
                  disabled={busy}
                  className={field}
                  type="number"
                  min="0"
                  step="0.01"
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value)}
                />
              </Field>
              <label className="flex gap-2 text-sm">
                <input
                  disabled={busy}
                  type="checkbox"
                  checked={received}
                  onChange={(e) => setReceived(e.target.checked)}
                />
                {tr(
                  'Проверено по выписке банка: деньги получены / возврат выполнен.',
                  'Verified against bank statement: funds received / refund completed.',
                )}
              </label>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            {b.is_owner && b.status === 'requested' && (
              <button className={button} disabled={busy} onClick={() => act('confirm')}>
                {b.snapshot.rehearsal ? tr('Подтвердить места', 'Confirm places') : tr('Подтвердить места и открыть оплату', 'Confirm places and open payment')}
              </button>
            )}
            {!b.is_owner &&
              !overdue &&
              b.status === 'awaiting_payment' &&
              b.snapshot.payment_method !== 'payme' &&
              b.snapshot.bank_details && (
                <button className={button} disabled={busy} onClick={() => act('bank-payment')}>
                  {tr('Перевод выполнен — отправить на проверку', 'Transfer sent — request verification')}
                </button>
              )}
            {b.is_owner && b.status === 'payment_review' && (
              <>
                <button className={button} disabled={busy} onClick={() => act('verify-bank')}>
                  {tr('Подтвердить получение денег', 'Confirm funds received')}
                </button>
                <button className={secondary} disabled={busy} onClick={() => act('reject-bank')}>
                  {tr('Отклонить подтверждение перевода', 'Reject transfer reference')}
                </button>
              </>
            )}
            {Number(b.paid_uzs) === 0 && ['requested', 'awaiting_payment'].includes(b.status) && (
              <button className={secondary} disabled={busy} onClick={() => act('cancel')}>
                {tr('Отменить заявку', 'Cancel request')}
              </button>
            )}
            {Number(b.paid_uzs) > 0 && ['paid', 'awaiting_payment'].includes(b.status) && (
              <button className={secondary} disabled={busy} onClick={() => act('request-refund')}>
                {tr('Запросить возврат', 'Request refund')}
              </button>
            )}
            {b.is_owner && b.status === 'refund_requested' && (
              <button className={secondary} disabled={busy} onClick={() => act('bank-refunded')}>
                {tr('Зафиксировать выполненный банковский возврат', 'Record completed bank refund')}
              </button>
            )}
          </div>
        </>
      )}
      <details>
        <summary className="cursor-pointer text-xs">{tr('История заказа', 'Order history')}</summary>
        {b.events.map((e, i) => (
          <p className="mt-1 text-xs" key={i}>
            {new Date(e.created_at).toLocaleString()} ·{' '}
            {e.event.startsWith('notice:')
              ? e.details.message + ' · Telegram ' + e.details.status
              : e.event === 'telegram_claimed'
                ? {
                    sent: tr('Telegram: отправлено', 'Telegram: sent'),
                    failed: tr('Telegram: ошибка отправки', 'Telegram: failed'),
                    unconfirmed: tr('Telegram: отправка не подтверждена', 'Telegram: unconfirmed'),
                    skipped: tr('Telegram: бот не подключён', 'Telegram: bot not linked'),
                  }[e.details?.status] ||
                  tr('Telegram: ожидает подтверждения', 'Telegram: awaiting confirmation')
                : e.event}
            {e.details?.message_id ? ` · #${e.details.message_id}` : ''}
            {e.details?.reference ? ` · ${e.details.reference}` : ''}
          </p>
        ))}
      </details>
    </article>
  );
}
// The existing booking workspaces render these records alongside their other bookings.
export function MarketplaceTourOrders({ role, mode, testDeparture, onChanged }) {
  const { i18n } = useTranslation(),
    tr = authorTourText(i18n.language);
  const [rows, setRows] = useState([]),
    [config, setConfig] = useState({ payme: false }),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const refresh = async () => {
    const [b, c] = await Promise.all([
      apiGet(`${ROOT}/bookings${testDeparture ? `?departure_id=${encodeURIComponent(testDeparture)}` : ''}`, role),
      apiGet(`${ROOT}/configuration`, role),
    ]);
    setRows(b);
    setConfig(c);
  };
  useEffect(() => {
    let active = true;
    const load = () => {
      if (document.visibilityState === 'hidden') return;
      refresh().catch((e) => active && setError(e.message));
    };
    load();
    const timer = setInterval(load, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [role, testDeparture]);
  const act = async (fn) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      await refresh();
      await onChanged?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const visible = rows.filter((b) => (!testDeparture || (b.snapshot.rehearsal && b.departure_id === testDeparture))
    && (!mode || (mode === 'incoming' ? b.is_owner : !b.is_owner)));
  return (
    <div className="space-y-3 my-4">
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {visible.map((b) => (
        <BookingCard
          key={`${b.id}-${b.status}`}
          b={b}
          tr={tr}
          busy={busy}
          config={config}
          onAction={(b, data) => act(() => apiPost(`${ROOT}/bookings/${b.id}/action`, data, role))}
          onPay={(b) =>
            act(async () => {
              const order = await apiPost(`${ROOT}/bookings/${b.id}/payment-order`, {}, role);
              window.location.assign(order.pay_url);
            })
          }
        />
      ))}
    </div>
  );
}
