const STALE_NUDGE = {
  tier: "unavailable",
  title: "上次成功读取的数据",
  message: "当前未能获取最新状态。旧额度只供参考，继续任务前请在 Codex 用量页确认。"
};

export function applyStatusResult(previous, result) {
  const hasData = result.quality === "complete" || result.quality === "partial";
  if (hasData) {
    return { status: result, stale: false, errors: result.errors ?? [] };
  }
  if (result.allowStale && previous.status &&
      ["complete", "partial"].includes(previous.status.quality)) {
    return {
      status: { ...previous.status, nudge: STALE_NUDGE },
      stale: true,
      errors: result.errors ?? []
    };
  }
  return { status: result, stale: false, errors: result.errors ?? [] };
}

export function refreshMessage(quality) {
  if (quality === "complete") return "更新成功";
  return quality === "partial" ? "仅更新部分数据" : "更新失败";
}

export async function requestStatus(signal) {
  const response = await fetch("/api/status", { cache: "no-store", signal });
  if (!response.ok) {
    const error = new Error("无法刷新状态。");
    error.allowStale = response.status >= 500;
    throw error;
  }
  return response.json();
}

// One request per mounted view. A manual click may join a scheduled refresh
// and request a notification without starting a competing fetch.
export function createStatusRefresher({ request, onLoading, onResult }) {
  let active = true;
  let pending = null;
  const abort = new AbortController();

  return {
    refresh({ notify = false } = {}) {
      if (!active) return;
      if (pending) {
        pending.notify ||= notify;
        return pending.done;
      }
      const current = { notify };
      pending = current;
      onLoading(true);
      current.done = Promise.resolve().then(() => request(abort.signal)).then(
        (result) => {
          if (active) onResult(result, current.notify);
        },
        (error) => {
          if (active) onResult({
            quality: "unavailable",
            allowStale: error.allowStale ?? true,
            errors: ["无法连接本地状态服务，请稍后刷新。"]
          }, current.notify);
        }
      ).finally(() => {
        pending = null;
        if (active) onLoading(false);
      });
      return current.done;
    },
    stop() {
      active = false;
      abort.abort();
    }
  };
}
