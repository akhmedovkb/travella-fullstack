import React, { useState, useEffect } from 'react';
import { apiGet, apiPatch, apiPost } from '../api';
import { InterestReceipt } from './TourInterest';
const base = '/api/author-tour-sales';
const field = 'w-full rounded-lg border bg-white p-2 text-sm font-normal';
const btn = 'rounded-xl bg-slate-900 px-4 py-2 font-semibold text-white disabled:opacity-40';
export default function TourLaunchPanel({ project: p, step, dirty, reload, refreshSales, tr, workspace }) {
  const root = base + '/projects/' + p.id + '/launch',
    c = p.calculation,
    opt = p.launch_options || {};
  const [info, setInfo] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [costs, setCosts] = useState(() => [
    ...c.estimates,
    ...c.guarantees.map((x) => ({ ...x, guaranteed: true })),
  ]);
  const [settings, set] = useState({
    fixed_price: c.fixed_price || '',
    flight_due: opt.flight_due || '',
    price: c.fixed_price || '',
    air: '',
    until: '',
    video_url: '',
    pair: false,
    accept_risk: false,
    accept: false,
  });
  const change = (key, value) => set((x) => ({ ...x, [key]: value }));
  const input = (name, label, type = 'number') => (
    <label className="grid gap-1">
      {label}
      <input
        className={field}
        type={type}
        min={type === 'number' ? 0 : undefined}
        step={type === 'number' ? '0.01' : undefined}
        value={settings[name]}
        onChange={(e) => change(name, e.target.value)}
      />
    </label>
  );
  const tick = (name, label) => (
    <label className="flex gap-2">
      <input type="checkbox" checked={settings[name]} onChange={(e) => change(name, e.target.checked)} />
      {label}
    </label>
  );
  const load = () => apiGet(root, 'provider').then(setInfo);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [root]);
  const act = async (fn) => {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      await fn();
      await load();
      if (step !== 4) await refreshSales();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const save = (action) =>
    act(async () => {
      await apiPost(root, { action, ...settings, costs, revision: p.revision }, 'provider');
      if (action === 'costs') await reload();
    });
  const edit = (i, k, v) => setCosts((all) => all.map((x, index) => (i === index ? { ...x, [k]: v } : x)));
  const preview = info?.departures.find((x) => x.mode === 'interest');
  const intake = workspace.departures.find(d=>d.id===preview?.id);
  const active = info?.requests.filter((x) => ['new', 'contacted'].includes(x.status)) || [];
  const amount = (n) => Number(n).toLocaleString() + ' ' + p.currency;
  const reasons = [
    !info?.photos && tr('Нет фото', 'Missing photo'),
    !c.ready && tr('Проверьте программу и NET', 'Review itinerary and costs'),
    c.estimates.length > 0 && tr('Цены без подтверждения', 'Unconfirmed costs') + ' · ' + c.estimates.length,
    !info?.prepared && tr('Нет актуальной публикации', 'Update publication'),
    !['published', 'approved', 'active'].includes(info?.card?.moderation_status) &&
      tr('Требуется модерация', 'Moderation required'),
    !info?.departures.some((x) => x.mode !== 'interest') &&
      tr('Нет открытого заезда с продажами', 'No open sales'),
  ].filter(Boolean);
  return (
    <section className="space-y-4 rounded-2xl border bg-slate-50 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b className="text-lg">{tr('Готовность тура', 'Launch checklist')}</b>
        <button type="button" onClick={() => act(async () => {})} className="underline">
          {tr('Обновить', 'Refresh')}
        </button>
      </div>
      {info && (
        <>
          <div className="flex flex-wrap gap-2">
            {reasons.map((x) => (
              <span key={x} className="rounded-lg bg-amber-100 px-3 py-1 text-amber-950">
                {x}
              </span>
            ))}
          </div>
          {preview && (
            <div className="rounded-xl bg-emerald-100 p-3">
              <a
                className="font-bold underline"
                target="_blank"
                rel="noopener noreferrer"
                href={'/author-tours/' + p.marketplace_service_id + '?departure=' + preview.id}
              >
                {tr('Предварительный набор до', 'Enquiries through')} {preview.sales_until} ↗
              </a>
              {intake&&<p className="mt-2">
                {tr('Заявлено без резерва','Enquired, not held')} · {active.filter(x=>x.departure_id===intake.id).reduce((sum,x)=>sum+Number(x.pax),0)/(intake.snapshot?.pair_only?2:1)}
                {' · '}{tr('Вместимость','Capacity')} {intake.capacity/(intake.snapshot?.pair_only?2:1)} {intake.snapshot?.pair_only?tr('пар','pairs'):tr('чел.','people')}
              </p>}
              {step === 6 && (
                <button
                  type="button"
                  className="ml-4 underline"
                  disabled={busy}
                  onClick={() =>
                    act(() => apiPatch(base + '/departures/' + preview.id, { active: false }, 'provider'))
                  }
                >
                  {tr('Закрыть набор', 'Close enquiries')}
                </button>
              )}
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-3">
            {[
              [tr('Подтверждено поставщиками', 'Supplier confirmed'), amount(c.confirmed_net)],
              [
                tr('Гарантии организатора', 'Underwritten'),
                amount(c.guarantees.reduce((s, x) => s + x.amount, 0)),
              ],
              [tr('Прогноз с расходами', 'Forecast incl. costs'), amount(c.forecast)],
            ].map(([a, b]) => (
              <div className="rounded-xl bg-white p-3" key={a}>
                {a}
                <strong className="block text-lg">{b}</strong>
              </div>
            ))}
          </div>
          <p>
            {tr('Ближайший срок по ценам', 'Next price deadline')} · {c.valid_until || '—'}　
            {tr('Авиабронь', 'Flight deadline')} · {opt.flight_due || '—'}
          </p>
          {step === 4 && (
            <details className="rounded-xl border bg-white p-3">
              <summary className="cursor-pointer font-bold">
                {tr('Оценки, гарантии и фиксированная цена', 'Estimates, guarantees and fixed price')}
              </summary>
              <div className="mt-4 space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  {input(
                    'fixed_price',
                    tr(
                      'Фиксированная цена на человека вместо наценки',
                      'Fixed retail per traveler instead of markup',
                    ) +
                      ' · ' +
                      p.currency,
                  )}
                  {input('flight_due', tr('Срок авиаброни', 'Flight deadline'), 'date')}
                </div>
                <p>
                  {tr(
                    'Суммы за группу. Нулевые оценки не входят в прогноз. Без гарантии оценка не открывает продажи.',
                    'Group totals. Zero estimates excluded. Estimates alone cannot enable sales.',
                  )}
                </p>
                {costs.map((x, i) => (
                  <div key={x.key} className="grid items-center gap-2 border-t pt-3 md:grid-cols-4">
                    <div>
                      <b>{x.title}</b>
                      <p>
                        {
                          {
                            missing: tr('Нет цены', 'Missing'),
                            undated: tr('Без срока', 'Undated'),
                            expired: tr('Истекла', 'Expired'),
                            unconfirmed: tr('Уточняется', 'Pending'),
                          }[x.issue]
                        }{' '}
                        {x.until}
                      </p>
                    </div>
                    <input
                      aria-label={x.title}
                      className={field}
                      type="number"
                      min="0"
                      step="0.01"
                      value={x.amount}
                      onChange={(e) => edit(i, 'amount', e.target.value)}
                    />
                    <label>
                      <input
                        type="checkbox"
                        checked={!!x.guaranteed}
                        onChange={(e) => edit(i, 'guaranteed', e.target.checked)}
                      />{' '}
                      {tr('Гарантирую', 'Guarantee')}
                    </label>
                    {x.guaranteed && (
                      <input
                        aria-label={tr('Действует до', 'Valid through')}
                        className={field}
                        type="date"
                        value={x.until || ''}
                        onChange={(e) => edit(i, 'until', e.target.value)}
                      />
                    )}
                  </div>
                ))}
                {costs.some((x) => x.guaranteed) &&
                  tick(
                    'accept_risk',
                    tr(
                      'Принимаю риск разницы в цене по отмеченным услугам',
                      'I accept price differences on guaranteed services',
                    ),
                  )}
                {dirty && <p>{tr('Сначала сохраните калькуляцию', 'Save calculation first')}</p>}
                <button type="button" className={btn} disabled={busy || dirty} onClick={() => save('costs')}>
                  {tr('Сохранить и пересчитать', 'Save and recalculate')}
                </button>
              </div>
            </details>
          )}
          {step === 6 && !preview && (
            <details>
              <summary className="cursor-pointer font-bold">
                {tr('Открыть предварительный набор без оплаты', 'Open enquiries without payment')}
              </summary>
              <div className="my-3 grid gap-3 sm:grid-cols-2">
                {input(
                  'price',
                  tr('Ориентир на человека', 'Indicative price per traveler') + ' · ' + p.currency,
                )}
                {input('air', tr('Доплата за рейсы', 'Flight supplement'))}
                {input('until', tr('Собирать заявки до', 'Enquiry deadline'), 'date')}
                {input('video_url', tr('Ссылка на видео', 'Video URL'), 'url')}
                {tick('pair', tr('Только парами', 'Couples only'))}
                {tick(
                  'accept',
                  tr(
                    'Проверил программу для публичной страницы без оплаты. Заявки не занимают места.',
                    'Public itinerary checked. Enquiries do not reserve places or collect payment.',
                  ),
                )}
              </div>
              <button
                className={btn}
                type="button"
                disabled={busy || dirty || !settings.accept}
                onClick={() => save('preview')}
              >
                {tr('Открыть сбор', 'Open enquiries')}
              </button>
            </details>
          )}
          <b>
            {tr('Активные предварительные заявки', 'Active enquiries')} · {active.length}
          </b>
          {step === 7 &&
            info.requests.map((x) => (
              <article className="space-y-2 rounded-xl border bg-white p-3" key={x.id}>
                <strong>
                  № {x.id.slice(0, 8)} · {x.buyer_kind === 'client' ? 'B2C' : 'B2B'} · {x.pax}{' '}
                  {tr('чел.', 'travelers')} ·{' '}
                  {x.flight ? tr('с перелётом', 'with flights') : tr('без перелёта', 'land only')}
                </strong>
                <p className="break-words">
                  {x.contact} · {new Date(x.created_at).toLocaleString()} ·{' '}
                  {
                    {
                      new: tr('Новая', 'New'),
                      withdrawn: tr('Отозвана', 'Withdrawn'),
                      closed: tr('Закрыта', 'Closed'),
                      contacted: tr('Связались', 'Contacted'),
                    }[x.status]
                  }
                </p>
                <p className="break-words">{x.note}</p>
                <InterestReceipt record={x.telegram} />
                {active.includes(x) &&
                  ['contacted', 'closed']
                    .filter((v) => v !== x.status)
                    .map((status) => (
                      <button
                        type="button"
                        className="mr-4 underline"
                        disabled={busy}
                        key={status}
                        onClick={() =>
                          act(() => apiPost(base + '/interest/' + x.id + '/status', { status }, 'provider'))
                        }
                      >
                        {status === 'closed' ? tr('Закрыть', 'Close') : tr('Связались', 'Contacted')}
                      </button>
                    ))}
              </article>
            ))}
        </>
      )}
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
