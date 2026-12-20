import React from "react";
import { ArrowRight, PlaneTakeoff } from "lucide-react";
import { useTranslation } from "react-i18next";

const clock = "(?:[01]\\d|2[0-3]):[0-5]\\d";
const olderFlight = new RegExp(
  `^(?<heading>.+?)\\s+(?<date>\\d{2}[.-]\\d{2}[.-]\\d{4})\\s+(?<from>.+?)\\s+(?<departure>${clock})\\s*(?:→|->)\\s*(?<to>.+?)\\s+(?<arrival>${clock})(?<offset>\\s*\\+\\d{1,2})?(?:\\s+(?<note>.*))?$`,
  "u"
);
const pairedTimes = new RegExp(`^(${clock}) · (${clock})(\\s*\\+\\d{1,2})?$`);
const airport = /^(?:[A-Z]{3}|.+?\s*\([A-Z]{3}\))$/u;

function flightRow(line) {
  const legacy = line.match(olderFlight)?.groups;
  if (legacy) return legacy;

  const parts = line.split(/\s*·\s*/u);
  const dateIndex = parts.findIndex((part) => /^\d{4}-\d{2}-\d{2}$/.test(part));
  if (dateIndex < 2) return null;
  const [from, to] = parts.slice(dateIndex - 2, dateIndex);
  const date = parts[dateIndex].split("-").reverse().join(".");
  const heading = parts.slice(0, dateIndex - 2).join(" · ");
  const [firstTime, secondTime, ...notes] = parts.slice(dateIndex + 1);
  const times = `${firstTime} · ${secondTime}`.match(pairedTimes);
  if (!airport.test(from) || !airport.test(to) || !times) return null;
  return { heading, date, from, to, departure: times[1], arrival: times[2], offset: times[3], note: notes.join(" · ") };
}

const labels = {
  ru: ["Вылет", "Прилёт"],
  en: ["Departure", "Arrival"],
  uz: ["Jo‘nash", "Yetib kelish"],
};

export default function ServiceFlightDetails({ value }) {
  const { t, i18n } = useTranslation();
  const [departureLabel, arrivalLabel] = labels[i18n.language?.split("-")[0]] || labels.ru;
  const lines = String(value).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return null;

  return (
    <section className="rounded-3xl border border-[#FFEAD2] bg-[#fff9f4] p-3 text-slate-900 sm:p-4">
      <h3 className="mb-3 flex items-center gap-2.5 text-sm font-bold">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#FF5722] text-slate-950">
          <PlaneTakeoff size={17} aria-hidden="true" />
        </span>
        {t("marketplace.flight_details")}
      </h3>
      <ul className="grid gap-2.5">
        {lines.map((line, index) => {
          const flight = flightRow(line);
          return (
            <li key={index} className="min-w-0 break-words rounded-2xl border border-[#FFEAD2] bg-white p-3 text-sm">
              {flight ? (
                <>
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-[#F1F1F1] pb-2">
                    <span className="font-bold">{flight.date}</span>
                    {flight.heading && <span className="text-xs text-slate-600">{flight.heading}</span>}
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 py-2.5">
                    <div>
                      <p className="text-xs text-slate-600">{departureLabel}</p>
                      <p className="text-xl font-bold tabular-nums">{flight.departure}</p>
                      <p>{flight.from}</p>
                    </div>
                    <ArrowRight size={16} className="text-[#b83a18]" aria-hidden="true" />
                    <div>
                      <p className="text-xs text-slate-600">{arrivalLabel}</p>
                      <p className="flex flex-wrap items-center gap-1 text-xl font-bold tabular-nums">
                        <span>{flight.arrival}</span>
                        {flight.offset && <span className="rounded-md bg-[#FFEAD2] px-1.5 text-xs text-[#8b2f17]">{flight.offset.trim()}</span>}
                      </p>
                      <p>{flight.to}</p>
                    </div>
                  </div>
                  {flight.note && <p className="border-t border-[#F1F1F1] pt-2 text-xs text-slate-600">{flight.note}</p>}
                </>
              ) : line}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
