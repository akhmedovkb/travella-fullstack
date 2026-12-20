import React from "react";
import { Eye, Users, LockOpen } from "lucide-react";

const copy = {
  ru: ["Просмотры", "Сейчас смотрят", "Открытия контактов", "Уникальные посетители, открывшие предложение за последние 2 минуты"],
  uz: ["Ko‘rishlar", "Hozir ko‘rmoqda", "Kontaktlar ochildi", "So‘nggi 2 daqiqada taklifni ochgan noyob tashrifchilar"],
  en: ["Views", "Viewing now", "Contact unlocks", "Unique visitors who opened this offer in the last 2 minutes"],
};

export default function OfferStats({ stats, lang }) {
  if (!stats) return null;
  const [views, watching, unlocks, recent] = copy[lang?.split("-")[0]] ?? copy.ru;
  const format = new Intl.NumberFormat(lang || "ru");
  const metrics = [
    [Eye, stats.viewsCount, views],
    [Users, stats.watchingNow, watching, recent],
    [LockOpen, stats.unlocksCount, unlocks],
  ];

  return (
    <ul className="my-1 flex flex-wrap gap-1.5 text-xs text-slate-700">
      {metrics.map(([Icon, count, label, description]) => (
        <li key={label} title={description} className="inline-flex max-w-full flex-wrap items-center gap-x-1 rounded-full bg-[#F1F1F1] px-2 py-1">
          <Icon size={13} aria-hidden="true" className="shrink-0 text-[#aa3517]" />
          <b className="tabular-nums">{format.format(count)}</b> {label}
        </li>
      ))}
    </ul>
  );
}
