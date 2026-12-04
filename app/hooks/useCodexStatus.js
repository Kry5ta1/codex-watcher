"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { applyStatusResult, createStatusRefresher, refreshMessage, requestStatus } from "../../lib/status-refresh.js";

export default function useCodexStatus() {
  const [view, setView] = useState({ status: null, stale: false, errors: [] });
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(() => new Date());
  const [toast, setToast] = useState(null);
  const controller = useRef(null);
  const refresh = useCallback((options) => controller.current?.refresh(options), []);

  useEffect(() => {
    let toastTimer;
    const refresher = createStatusRefresher({
      request: requestStatus,
      onLoading(inProgress) {
        if (inProgress) {
          clearTimeout(toastTimer);
          setToast(null);
        }
        setLoading(inProgress);
      },
      onResult(result, notify) {
        setView((previous) => applyStatusResult(previous, result));
        setNow(new Date());
        if (notify) {
          setToast({ message: refreshMessage(result.quality), quality: result.quality });
          toastTimer = setTimeout(() => setToast(null), 1800);
        }
      }
    });
    controller.current = refresher;
    refresher.refresh();
    const refreshTimer = setInterval(() => refresher.refresh(), 5 * 60 * 1000);
    const clockTimer = setInterval(() => setNow(new Date()), 60 * 1000);
    return () => {
      refresher.stop();
      controller.current = null;
      clearInterval(refreshTimer);
      clearInterval(clockTimer);
      clearTimeout(toastTimer);
    };
  }, []);

  return { ...view, loading, now, refresh, toast: toast?.message, toastQuality: toast?.quality };
}
