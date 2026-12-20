import React, { useId, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Clock3, Flame, Sparkles } from "lucide-react";

const tabIcons = { top: Flame, upcoming: Clock3, new: Sparkles };
const pageButton = "grid size-11 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:border-[#FFAD7A] hover:text-[#882d16] disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#b83a18]";

export default function MarketplaceSections({ tabs, label, previousLabel, nextLabel, renderPanel }) {
  const id = useId();
  const buttons = useRef([]);
  const [active, setActive] = useState(0);
  const current = tabs[active];

  function moveTab(event, index) {
    const next = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(next);
    buttons.current[next]?.focus();
  }

  return (
    <section className="mb-8 min-w-0">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm sm:p-2">
        <div role="tablist" aria-label={label} className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)] gap-0.5 rounded-xl bg-[#F1F1F1] p-0.5 sm:flex sm:w-auto sm:gap-1 sm:p-1">
          {tabs.map(({ key, title }, index) => {
            const Icon = tabIcons[key];
            return (
              <button
                key={key}
                ref={(element) => { buttons.current[index] = element; }}
                type="button"
                role="tab"
                id={`${id}-tab-${key}`}
                aria-selected={active === index}
                aria-controls={`${id}-panel-${key}`}
                tabIndex={active === index ? 0 : -1}
                onClick={() => setActive(index)}
                onKeyDown={(event) => moveTab(event, index)}
                className={`flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-[10px] px-1 py-2 text-[13px] font-bold leading-tight whitespace-nowrap sm:text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#b83a18] sm:px-4 ${
                  active === index
                    ? "bg-[#FF5722] text-[#21140e] shadow-sm"
                    : "text-slate-700 hover:bg-white"
                }`}
              >
                {Icon && <Icon size={16} aria-hidden="true" className="hidden shrink-0 sm:block" />}
                {title}
              </button>
            );
          })}
        </div>
        {current.pages > 1 && (
          <div className="ml-auto flex items-center gap-1.5">
            <button type="button" className={pageButton} aria-label={previousLabel} disabled={current.loading || current.page <= 1} onClick={() => current.goToPage(current.page - 1)}>
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <span className="min-w-12 text-center text-sm font-bold tabular-nums text-slate-700" aria-live="polite">
              {current.page} / {current.pages}
            </span>
            <button type="button" className={pageButton} aria-label={nextLabel} disabled={current.loading || current.page >= current.pages} onClick={() => current.goToPage(current.page + 1)}>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      {tabs.map(({ key }, index) => (
        <div
          key={key}
          id={`${id}-panel-${key}`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${key}`}
          tabIndex={0}
          hidden={index !== active}
          className="mt-3 min-w-0 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b83a18]"
        >
          {index === active && renderPanel(key)}
        </div>
      ))}
    </section>
  );
}
