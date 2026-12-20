import React, { useId, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { tr } from './TripTools';
import './GuestAvailabilityRequest.css';

export default function GuestAvailabilityRequest({ serviceId, onPaid, paidPath, paidState }) {
  const { i18n } = useTranslation();
  const t = tr((i18n.resolvedLanguage || 'ru').split('-')[0]);
  const field = useId();
  const trigger = useRef(null);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState(null);
  const [checking, setChecking] = useState(false);

  async function openRequest() {
    setChecking(true);
    setState(null);
    try {
      const response = await fetch('/api/seo/availability-mode', { cache: 'no-store' });
      const mode = await response.json();
      if (!response.ok || typeof mode.isPaid !== 'boolean') throw new Error('Availability mode unavailable');
      if (mode.isPaid) setState(402);
      else setOpen(true);
    } catch {
      setState(503);
    } finally {
      setChecking(false);
    }
  }
  const pending = state === 'sending';
  const sent = state === 200 || state === 201;

  async function submit(event) {
    event.preventDefault();
    if (pending) return;
    const phone = new FormData(event.currentTarget).get('phone');
    setState('sending');
    try {
      const response = await fetch('/api/seo/services/' + serviceId + '/availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone }),
      });
      const result = await response.json();
      setState(response.ok && !result.ok ? 503 : response.status);
    } catch {
      setState(503);
    }
  }

  const errors = {
    400: t('Проверьте номер и код страны.', 'Telefon raqami va mamlakat kodini tekshiring.', 'Check the number and country code.'),
    404: t('Этот тур больше недоступен для запроса.', 'Bu tur uchun so‘rov yuborib bo‘lmaydi.', 'This tour is no longer available for enquiries.'),
    409: t('Запрос ещё отправляется. Попробуйте через минуту.', 'So‘rov yuborilmoqda. Bir daqiqadan keyin urinib ko‘ring.', 'The request is still being sent. Try again in a minute.'),
    422: t('Поставщик пока не принимает запросы через эту форму.', 'Yetkazib beruvchi bu shakl orqali so‘rov qabul qilmaydi.', 'This supplier is not yet accepting enquiries through this form.'),
    429: t('Слишком много запросов. Попробуйте позже.', 'So‘rovlar juda ko‘p. Keyinroq urinib ko‘ring.', 'Too many requests. Try again later.'),
    503: t('Не удалось отправить запрос. Попробуйте позже.', 'So‘rov yuborilmadi. Keyinroq urinib ko‘ring.', 'The request could not be sent. Try again later.'),
  };

  return <div className="guest-availability" onClick={event => event.stopPropagation()}>
    <div role="status">{sent && <div className="guest-availability-success">
      <b>{t('Запрос отправлен', 'So‘rov yuborildi', 'Request sent')}</b>
      <p>{t('Поставщик сможет ответить по указанному номеру.', 'Yetkazib beruvchi ko‘rsatilgan raqam orqali javob beradi.', 'The supplier can reply using the number you provided.')}</p>
    </div>}</div>
    {state === 402 && <div className="guest-availability-paid">
      <p role="status">{t('Действует платный доступ к контактам. Войдите, чтобы открыть их.', 'Kontaktlarga kirish pulli. Ularni ochish uchun tizimga kiring.', 'Contact access is paid. Sign in to unlock contacts.')}</p>
      {onPaid ? <button type="button" className="guest-availability-primary" onClick={onPaid}>
        {t('Открыть контакты', 'Kontaktlarni ochish', 'Unlock contacts')}
      </button> : <Link to={paidPath || '/client/login'} state={paidState} className="guest-availability-primary">
        {t('Перейти к контактам', 'Kontaktlarga o‘tish', 'Go to contacts')}
      </Link>}
    </div>}
    {!sent && state !== 402 && !open && <button ref={trigger} type="button" className="guest-availability-primary" onClick={openRequest} disabled={checking}>
      {checking ? t('Проверяем…', 'Tekshirilmoqda…', 'Checking…') : t('Уточнить наличие', 'Mavjudligini so‘rash', 'Check availability')} <ArrowRight size={17} aria-hidden="true"/>
    </button>}
    {!open && state === 503 && <p className="guest-availability-error" role="alert">{errors[503]}</p>}
    {!sent && state !== 402 && open && <form onSubmit={submit} aria-busy={pending}>
      <label htmlFor={field}>{t('Телефон для ответа', 'Javob uchun telefon', 'Phone number for the reply')}</label>
      <input autoFocus id={field} name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={32}
        placeholder="+998 90 123 45 67" required aria-describedby={field + '-hint'}/>
      <p id={field + '-hint'}>{t('Передадим номер поставщику этого тура. Вход не нужен.', 'Raqam shu tur yetkazib beruvchisiga yuboriladi. Kirish shart emas.', 'Your number goes to the supplier of this tour. No sign-in required.')}</p>
      {state && !pending && <p className="guest-availability-error" role="alert">{errors[state] || errors[503]}</p>}
      <button className="guest-availability-primary" disabled={pending} type="submit">
        {pending ? t('Отправляем…', 'Yuborilmoqda…', 'Sending…') : t('Отправить запрос', 'So‘rov yuborish', 'Send request')}
      </button>
      <button className="guest-availability-cancel" type="button" disabled={pending} onClick={() => {
        setOpen(false);
        setState(null);
        requestAnimationFrame(() => trigger.current?.focus());
      }}>{t('Отмена', 'Bekor qilish', 'Cancel')}</button>
    </form>}
  </div>;
}
