import { useEffect, useState } from "react";
import { CheckCircle2, Clock3, ExternalLink, RefreshCw, TriangleAlert } from "lucide-react";
import { apiGet } from "../../api";

const languages = { ru: "Русский", uz: "Узбекский · латиница", uzc: "Узбекский · кириллица", en: "Английский", und: "Язык не определён" };
const kinds = { clarification: "Уточнение", matches: "Подборка", empty: "Нет совпадений", search_error: "Ошибка поиска" };
const states = {
  confirmed: ["Подтверждено Telegram", CheckCircle2, "bg-emerald-50 text-emerald-800"],
  failed: ["Ошибка Telegram", TriangleAlert, "bg-red-50 text-red-800"],
  unknown: ["Без подтверждения", TriangleAlert, "bg-amber-50 text-amber-900"],
  pending: ["Отправляется", Clock3, "bg-sky-50 text-sky-800"],
};
const time = new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Tashkent", dateStyle: "short", timeStyle: "medium" });
const control = "min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800";
const errors = { 400: "Некорректный запрос", 401: "Ошибка авторизации", 403: "Отправка запрещена", 429: "Превышен лимит Telegram" };
const reasons = {
  unrecognized: ["Не распознано", "Сообщение похоже на вопрос, но бот не распознал запрос на подбор тура. Проверьте контекст в группе."],
  unclear_intent: ["Неясный запрос", "Есть признаки вопроса о поездке, но неясно, нужна ли подборка туров."],
  insufficient_context: ["Мало данных", "Указано направление без других признаков поиска тура."],
  other_service: ["Другая услуга", "В вопросе есть признаки запроса на билеты, отель, трансфер, визу или поиск попутчика."],
  repeat: ["Повтор", "За последние 5 минут участник уже запрашивал тот же подбор."],
  user_rate: ["Лимит участника", "Слишком много запросов одного участника за 2 минуты."],
  group_rate: ["Лимит группы", "Слишком много запросов в группе за минуту."],
  daily_limit: ["Суточный лимит", "Исчерпан дневной лимит поиска в группе или во всех группах."],
  forwarded: ["Переслано", "Автоответы на пересланные сообщения отключены."],
  other_author: ["Другой участник", "Уточнить запрос в этой ветке может только его автор."],
  inbox_error: ["Ошибка обработки", "Не удалось зарегистрировать запрос для подбора."],
};

const incomingStates = {
  skipped: ["Пропущено", TriangleAlert, "bg-amber-50 text-amber-900"],
  confirmed: states.confirmed,
  processing: ["Обрабатывается", Clock3, "bg-sky-50 text-sky-800"],
  error: ["Ошибка обработки", TriangleAlert, "bg-red-50 text-red-800"],
  interrupted: ["Итог не записан", TriangleAlert, "bg-red-50 text-red-800"],
  failed: states.failed,
  unknown: states.unknown,
};
const incomingReasons = {
  no_signal: ["Не выявлен вопрос", "Ни подбор туров, ни дополнительная проверка на признаки вопроса не сработали."],
  ...reasons,
  no_text: ["Без текста", "Нет текста или подписи для распознавания."],
  command: ["Команда", "Команда Telegram не участвует в автоматическом подборе."],
  edited: ["Правка сообщения", "После редактирования повторный подбор не запускается."],
  sender_chat: ["От имени чата", "Автор выступает от имени группы или канала."],
  automatic_forward: ["Из канала", "Автоматическая пересылка публикации из канала."],
  bot: ["Другой бот", "Автоответы ботам отключены."],
  no_sender: ["Нет автора", "Telegram не указал отправителя."],
  auto_off: ["Автоподбор выключен", "В момент обработки автоподбор в группе был выключен."],
  addressed: ["Прямое обращение", "Сообщение передано помощнику, отправка ответа не зарегистрирована."],
  duplicate: ["Уже обработано", "Запрос с этим номером уже был зарегистрирован."],
  handler_error: ["Сбой обработчика", "Обработку сообщения не удалось завершить."],
  no_receipt: ["Нет подтверждения", "Telegram не вернул номер ответа. Проверьте переписку в группе."],
  telegram_rejected: ["Отказ Telegram", "Telegram отклонил отправку ответа."],
};
const media = { text: "Текст", photo: "Фото", video: "Видео", video_note: "Видеосообщение",
  voice: "Голосовое", audio: "Аудио", sticker: "Стикер", animation: "Анимация", document: "Файл",
  contact: "Контакт", location: "Геопозиция", venue: "Место", poll: "Опрос", dice: "Кубик",
  game: "Игра", story: "История", paid_media: "Платное медиа", invoice: "Счёт",
  checklist: "Список", service: "Служебное сообщение" };

function IncomingEntry({ row }) {
  const [label, Icon, style] = incomingStates[row.status] || incomingStates.interrupted;
  const chat = String(row.group_id).match(/^-100(\d+)$/)?.[1];
  const reason = incomingReasons[row.reason];
  return (
    <article className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-900 [overflow-wrap:anywhere]">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <strong className="text-sm text-slate-900">{row.group_title || row.group_id}</strong>
          <time dateTime={row.created_at}>{time.format(new Date(row.created_at))}</time>
          <span>№{row.message_id} · {media[row.message_type] || "Другое"}{row.edited && " · изменено"}</span>
          {row.body && <span>{languages[row.language]}</span>}
        </div>
        <span className={"inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold " + style}>
          <Icon size={15} aria-hidden="true" />{label}
        </span>
      </header>
      {row.body && <p className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3 leading-relaxed">{row.body}</p>}
      <footer className="flex flex-wrap items-baseline gap-3 text-xs leading-relaxed text-slate-600">
        {reason && <span><strong>{reason[0]}</strong> · {reason[1]}</span>}
        {row.status === "interrupted" && <span>Прошло больше двух минут. Итог обработки неизвестен.</span>}
        {row.reply_id && (chat ?
          <a className="text-blue-800 underline" target="_blank" rel="noreferrer" href={"https://t.me/c/" + chat + "/" + row.reply_id}>Ответ №{row.reply_id}</a> :
          <span>Ответ №{row.reply_id}</span>)}
        {chat && <a className="ml-auto inline-flex items-center gap-1 text-blue-800" target="_blank" rel="noreferrer"
          href={"https://t.me/c/" + chat + "/" + row.message_id}>Исходное сообщение <ExternalLink size={14}/></a>}
      </footer>
    </article>
  );
}

function Entry({ row }) {
  const missed = row.status === "skipped";
  const [reason, explanation] = reasons[row.skip_reason] || ["Пропуск", "Причина не определена."];
  const [label, Icon, style] = states[row.status] || states.unknown;
  const chat = String(row.group_id).match(/^-100(\d+)$/)?.[1];
  const message = row.reply_id || row.message_id;
  return (
    <article className="min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-900 [overflow-wrap:anywhere] sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <strong>{row.group_title || row.group_id}</strong>
          <time className="text-slate-600" dateTime={row.created_at}>{time.format(new Date(row.created_at))}</time>
          <span className="rounded bg-slate-100 px-2 py-1 text-xs font-medium">{languages[row.language]}</span>
        </div>
        {missed ? <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">{reason}</span> :
        <span className={"inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold " + style}>
          <Icon size={15} aria-hidden="true" />{label}
        </span>}
      </div>
      <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="rounded-xl bg-slate-50 p-4">
          <h3 className="mb-2 text-xs font-semibold text-slate-600">Вопрос №{row.message_id}{row.parent_reply_id && " · в ответ на №" + row.parent_reply_id}</h3>
          <p className="whitespace-pre-wrap leading-relaxed">{row.question}</p>
        </div>
        {missed ? <div className="rounded-xl bg-amber-50/60 p-4">
          <h3 className="mb-2 text-xs font-semibold text-amber-900">Почему бот не ответил</h3>
          <p className="leading-relaxed">{explanation}</p>
        </div> : <div className="rounded-xl bg-orange-50/60 p-4">
          <h3 className="mb-2 text-xs font-semibold text-orange-900">
            {row.status === "confirmed" ? "Ответ бота" : "Подготовленный ответ"} · {kinds[row.kind]}
          </h3>
          <p className="whitespace-pre-wrap leading-relaxed">{row.answer}</p>
          {row.offers.length > 0 && (
            <div className="mt-3 border-t border-orange-100 pt-3">
              <p className="text-xs font-medium">Найдено {row.match_count} · в ответе {row.offers.length}</p>
              {row.offers.map(o => (
                <a key={o.id} href={"/marketplace?opened=" + o.id} target="_blank" rel="noreferrer"
                  className="mt-2 flex w-fit items-center gap-1 text-blue-800 underline underline-offset-2">
                  №{o.id} · {o.title || o.start}<ExternalLink size={13} className="shrink-0" />
                </a>
              ))}
            </div>
          )}
        </div>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        {row.reply_id && <span>ID сообщения Telegram <strong>{row.reply_id}</strong> · {time.format(new Date(row.confirmed_at))}</span>}
        {row.error_code && <span className="text-red-800">Код {row.error_code} · {errors[row.error_code] || "Telegram отклонил запрос"}</span>}
        {row.status === "unknown" && <span>Telegram не вернул ID сообщения. Проверьте переписку в группе.</span>}
        {chat && <a className="ml-auto inline-flex items-center gap-1 text-blue-800" target="_blank" rel="noreferrer"
          href={"https://t.me/c/" + chat + "/" + message}>Открыть в Telegram <ExternalLink size={14} /></a>}
      </div>
    </article>
  );
}

export default function AdminAutoReplies({ missed = false, incoming = false }) {
  const [language, setLanguage] = useState("");
  const [status, setStatus] = useState("");
  const [reason, setReason] = useState("");
  const [history, setHistory] = useState([]);
  const [revision, refresh] = useState(0);
  const [data, setData] = useState(null);
  const before = history.at(-1) || "";
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    const query = new URLSearchParams({ language, status: missed ? "skipped" : status, before });
    if ((missed || incoming) && reason) query.set("reason", reason);
    const endpoint = incoming ? "group-incoming" : "auto-replies";
    apiGet("/api/telegram-search/" + endpoint + "?" + query, "admin", { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(err => { if (!controller.signal.aborted) setData({ error: err.status === 403 ? "Журнал доступен только администраторам." : "Не удалось загрузить журнал. Нажмите «Обновить»." }); });
    return () => controller.abort();
  }, [language, status, missed, incoming, reason, before, revision]);

  return (
    <section aria-label={incoming ? "Входящие Telegram" : missed ? "Пропущенные вопросы" : "Журнал автоответов"} className="space-y-3">
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <label className="grid gap-1 text-xs font-semibold">Язык
          <select className={control} value={language} onChange={e => { setLanguage(e.target.value); setHistory([]); }}>
            <option value="">Все языки</option>
            {Object.entries(languages).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        {(missed || incoming) && <label className="grid gap-1 text-xs font-semibold">Причина пропуска
          <select className={control} value={reason} onChange={e => { setReason(e.target.value); setStatus(""); setHistory([]); }}>
            <option value="">Все причины</option>
            {Object.entries(incoming ? incomingReasons : reasons).map(([id, [name]]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>}
        {!missed && <label className="grid gap-1 text-xs font-semibold">{incoming ? "Обработка" : "Отправка"}
          <select className={control} value={status} onChange={e => { setStatus(e.target.value); setReason(""); setHistory([]); }}>
            <option value="">Все статусы</option>
            {Object.entries(incoming ? incomingStates : states).map(([id, [name]]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>}
        <button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-slate-950 px-4 text-sm font-semibold text-white hover:bg-slate-800"
          onClick={() => { setHistory([]); refresh(n => n + 1); }}><RefreshCw size={15}/>Обновить</button>
        <p className="ml-auto max-w-md self-center text-xs leading-relaxed text-slate-600">Время по Ташкенту. {incoming ? "Выберите «Не выявлен вопрос», чтобы найти сообщения, которые не попали ни в один из двух журналов подбора." : missed ? "Выберите «Не распознано», чтобы проверить возможные вопросы без автоответа. Среди них могут быть сообщения на другие темы." : "Подтверждение означает, что Telegram принял сообщение. Прочтение участниками не отслеживается."}</p>
      </div>
      {!data ? <p role="status">Загрузка журнала…</p> : data.error ? <p role="alert">{data.error}</p> :
        data.items?.length ? data.items.map(row => incoming ? <IncomingEntry key={row.id} row={row} /> : <Entry key={row.id} row={row} />) :
        <p role="status" className="rounded-xl bg-white p-8 text-center text-sm text-slate-600">
          {language || status || reason || before ? "Записей по этим условиям нет." : incoming ? "С начала наблюдения за последние 30 дней входящих сообщений нет." : missed ? "За последние 30 дней пропусков не зарегистрировано." : "Пока нет автоответов. Когда бот ответит на вопрос в группе, переписка появится здесь."}
        </p>}
      {(before || data?.next) && <div className="flex items-center justify-center gap-3">
        <button className={control + " disabled:opacity-40"} disabled={!before} onClick={() => setHistory(history.slice(0,-1))}>Назад</button>
        <span>{history.length + 1}</span>
        <button className={control + " disabled:opacity-40"} disabled={!data?.next} onClick={() => setHistory([...history, data.next])}>Далее</button>
      </div>}
    </section>
  );
}
