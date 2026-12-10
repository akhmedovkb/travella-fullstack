// frontend/src/pages/ProviderRequests.jsx
import { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import ProviderInboxList from "../components/ProviderInboxList";
import ProviderOutboxList from "../components/ProviderOutboxList";

export default function ProviderRequests() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();

  const resolveTab = (sp) =>
    (sp.get("tab") || "").toLowerCase() === "outgoing" ? "outgoing" : "incoming";

  const [tab, setTab] = useState(resolveTab(searchParams));

  useEffect(() => {
    const next = resolveTab(searchParams);
    if (next !== tab) setTab(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const switchTab = (next) => {
    if (next === tab) return;
    setTab(next);
    const p = new URLSearchParams(searchParams);
    p.set("tab", next);
    setSearchParams(p, { replace: true });
  };

  const TabBtn = ({ k, labelKey }) => {
    const active = tab === k;
    return (
      <button
        aria-pressed={active}
        onClick={() => switchTab(k)}
        className={`px-4 py-2 rounded-lg border-b-2 font-medium ${
          active ? "border-gray-900 text-gray-900" : "border-transparent text-gray-500"
        }`}
      >
        {t(labelKey, { defaultValue: k === "incoming" ? "Входящие" : "Исходящие" })}
      </button>
    );
  };

  return (
    <div className="sp-requests-page"><Link to="/dashboard/author-tours?inbox=1" className="sp-quote-link">{t('supplier_ux.quote_requests')} →</Link>
      <div className="sp-requests-panel">
        <div className="sp-request-tabs">
          <TabBtn k="incoming" labelKey="requests.tabs.incoming" />
          <TabBtn k="outgoing" labelKey="requests.tabs.outgoing" />
        </div>

        {tab === "incoming" ? (
          <ProviderInboxList showHeader={false} />
        ) : (
          <ProviderOutboxList showHeader={false} />
        )}
      </div>
    </div>
  );
}
