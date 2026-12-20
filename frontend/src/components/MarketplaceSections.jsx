import React, { useId, useRef, useState } from "react";

export default function MarketplaceSections({ tabs, label, renderPanel }) {
  const id = useId();
  const buttons = useRef([]);
  const [active, setActive] = useState(0);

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
    <section className="mb-8 min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div role="tablist" aria-label={label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)] gap-1 border-b border-slate-200 bg-[#F1F1F1] p-1.5 sm:flex sm:gap-2">
        {tabs.map(({ key, title }, index) => (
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
            className={`min-h-11 min-w-0 rounded-xl border px-1 py-2 text-[13px] font-bold leading-tight whitespace-nowrap sm:text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#b83a18] sm:px-5 ${
              active === index
                ? "border-[#FF5722] bg-[#FFEAD2] text-[#662510]"
                : "border-transparent text-slate-700 hover:bg-white"
            }`}
          >
            {title}
          </button>
        ))}
      </div>
      {tabs.map(({ key }, index) => (
        <div
          key={key}
          id={`${id}-panel-${key}`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${key}`}
          tabIndex={0}
          hidden={index !== active}
          className="min-w-0 p-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#b83a18] sm:p-4"
        >
          {index === active && renderPanel(key)}
        </div>
      ))}
    </section>
  );
}
