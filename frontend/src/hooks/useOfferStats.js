import { useEffect, useState } from "react";
import { apiGet } from "../api";

const VIEWER_KEY = "travella:viewerKey";
let temporaryKey;

export function useRegisterOfferView(id, open) {
  useEffect(() => {
    if (!id || !open) return;
    let viewerKey;
    try {
      viewerKey = localStorage.getItem(VIEWER_KEY);
      if (!viewerKey) {
        viewerKey = crypto.randomUUID();
        localStorage.setItem(VIEWER_KEY, viewerKey);
      }
    } catch {
      temporaryKey ??= `vk_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      viewerKey = temporaryKey;
    }
    fetch(`/api/service-stats/${id}/view`, {
      method: "POST",
      headers: { "x-viewer-key": viewerKey },
    }).catch(() => {});
  }, [id, open]);
}

export function useOfferStats(id, cardRef, open = false) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!id) return;
    let disposed = false;
    let visible = false;
    let busy = false;

    async function refresh() {
      if (disposed || busy || document.hidden || !(visible || open)) return;
      busy = true;
      try {
        const response = await apiGet(`/api/service-stats/${id}`, false);
        const data = response?.data ?? response;
        const counts = [data?.viewsCount, data?.watchingNow, data?.unlocksCount];
        const valid = data?.ok === true && counts.every(
          (value) => Number.isSafeInteger(value) && value >= 0
        );
        if (!disposed) setResult({ id, data: valid ? data : null });
      } catch {
        if (!disposed) setResult({ id, data: null });
      } finally {
        busy = false;
      }
    }

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) refresh();
    });
    if (cardRef.current) observer.observe(cardRef.current);
    if (open) refresh();
    const interval = setInterval(refresh, 15000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      observer.disconnect();
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [id, cardRef, open]);

  return result?.id === id ? result.data : null;
}
