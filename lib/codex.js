import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const WEEKLY_PLANS = new Set([
  "pro", "prolite", "promax", "team", "business",
  "self_serve_business_prolite", "self_serve_business_usage_based",
  "enterprise", "ent26", "hc", "enterprise_cbp_automation", "enterprise_cbp_usage_based",
  "edu", "education", "edu_plus", "edu_pro"
]);

const USAGE_ENDPOINT = "https://chatgpt.com/backend-api/wham/usage";
const CREDITS_ENDPOINT =
  "https://chatgpt.com/backend-api/wham/rate-limit-reset-credits";

const endpointCooldowns = new Map();
const DEFAULT_RETRY_DELAY_MS = 60_000;

export function retryDelayMs(value, now = Date.now()) {
  const header = value?.trim();
  if (!header) return DEFAULT_RETRY_DELAY_MS;
  const delay = /^\d+$/.test(header) ? Number(header) * 1000
    : /^[A-Za-z]{3,9}(?:,| )/.test(header) ? Date.parse(header) - now : NaN;
  return Number.isFinite(delay) && Number.isSafeInteger(now + Math.max(0, delay))
    ? Math.max(0, delay)
    : DEFAULT_RETRY_DELAY_MS;
}

export async function loadStatus() {
  let auth;
  try {
    auth = await loadAuth();
  } catch (error) {
    return emptyStatus(new Date().toISOString(), [error.message]);
  }

  const [creditsResult, usageResult] = await Promise.allSettled([
    fetchCodexJson(CREDITS_ENDPOINT, auth),
    fetchCodexJson(USAGE_ENDPOINT, auth)
  ]);

  const errors = [];
  const creditData = creditsResult.status === "fulfilled"
    ? decodeResetCreditsResponse(creditsResult.value) : null;
  const usage = usageResult.status === "fulfilled"
    ? decodeUsageResponse(usageResult.value) : null;
  if (!creditData) errors.push(`无法加载重置额度。${creditsResult.reason.message}`);
  if (!usage) errors.push(`无法加载使用额度。${usageResult.reason.message}`);
  if (usage?.warning) errors.push(usage.warning);

  const credits = creditData?.credits ?? [];
  const availableCount = creditData?.availableCount ?? usage?.fallbackResetCount ?? null;
  const creditDetailsKnown = availableCount === 0 ||
    (creditData?.detailsKnown === true && credits.some((credit) => credit.isAvailable));
  if (creditData && availableCount === null) errors.push("Codex 未返回可用重置数量。");
  if (creditData && availableCount > 0 && !creditDetailsKnown) errors.push("Codex 未返回可用重置的明细。");

  const windows = usage?.windows ?? [];
  const hasUsage = windows.some((window) => Number.isFinite(window.remainingPercent));
  const failures = [creditsResult, usageResult]
    .filter((result) => result.status === "rejected").map((result) => result.reason);
  const authRejected = failures.some((error) => error.authRejected);
  const hasData = hasUsage || availableCount !== null || credits.length > 0 || usage?.limitReached === true;
  return {
    availableCount,
    creditDetailsKnown,
    credits,
    errors,
    lastChecked: new Date().toISOString(),
    quality: hasData ? (errors.length === 0 && hasUsage && availableCount !== null ? "complete" : "partial") : "unavailable",
    allowStale: !hasData && !authRejected && failures.length === 2 &&
      failures.every((error) => error.retryable === true),
    nudge: makeNudge(windows, availableCount,
      credits.filter((credit) => credit.isAvailable).map((credit) => credit.urgency),
      usage?.limitReached, usage?.exhaustedWindow),
    planLabel: usage?.planLabel ?? "Codex",
    windows
  };
}

export function decodeUsageResponse(raw) {
  const rateLimit = pick(raw, "rate_limit", "rateLimit") ?? {};
  const upstreamBlocked = pick(rateLimit, "limit_reached", "limitReached") === true;
  const primary = displayWindow(
    pick(rateLimit, "primary_window", "primaryWindow"),
    "primary",
    upstreamBlocked
  );
  const secondary = displayWindow(
    pick(rateLimit, "secondary_window", "secondaryWindow"),
    "secondary",
    upstreamBlocked
  );
  const resetCredits = pick(
    raw,
    "rate_limit_reset_credits",
    "rateLimitResetCredits"
  );
  const planType = asString(pick(raw, "plan_type", "planType"))?.trim().toLowerCase();
  const targetKind = planType === "plus"
    ? "short"
    : WEEKLY_PLANS.has(planType)
      ? "weekly"
      : null;
  const candidates = [primary, secondary].filter(Boolean);
  const exhaustedWindow = candidates.some((window) =>
    (window.kind === "short" || window.kind === "weekly") && window.remainingPercent === 0);
  // Choose by duration, not primary/secondary position: upstream may swap them.
  const windows = candidates.filter((window) => window.kind === targetKind);
  const warning = !targetKind
    ? "无法识别受支持的订阅类型，暂不选择额度窗口。"
    : windows.length === 0
      ? `Codex 未返回${targetKind === "short" ? "5 小时" : "每周"}额度窗口，请稍后刷新。`
      : !windows.some((window) => Number.isFinite(window.remainingPercent))
        ? "Codex 未返回剩余额度百分比。"
        : undefined;

  return {
    limitReached: upstreamBlocked,
    exhaustedWindow,
    fallbackResetCount: asCount(
      pick(resetCredits, "available_count", "availableCount")
    ),
    planLabel: planType ? titleize(planType) : "Codex",
    windows,
    warning
  };
}

export function decodeResetCreditsResponse(raw) {
  const credits = (Array.isArray(raw?.credits) ? raw.credits : [])
    .map(decodeCredit)
    .filter(Boolean)
    .sort(sortByExpiry);
  const detailsKnown = Array.isArray(raw?.credits);
  const knownAvailable = credits.filter((credit) => credit.isAvailable).length;
  const availableCount =
    asCount(pick(raw, "available_count", "availableCount")) ??
    (detailsKnown && (knownAvailable > 0 || (credits.length === raw.credits.length &&
      credits.every((credit) => credit.status !== "unknown"))) ? knownAvailable : null);

  return { availableCount, credits, detailsKnown };
}

export function makeNudge(windows, resetCount, resetUrgencies = [], limitReached = false, exhaustedWindow = false) {
  if (limitReached) {
    return {
      tier: "hold",
      title: "Codex 已触发额度限制",
      message: "当前显示的窗口不一定是触发限制的窗口。请在 Codex 的用量页确认，再决定是等待恢复还是使用可用重置。",
      detail: "额度受限"
    };
  }
  if (exhaustedWindow) {
    return {
      tier: "hold",
      title: "至少一个额度窗口已用完",
      message: "即使当前显示的窗口还有余量，也请先在 Codex 用量页确认是否可以继续。",
      detail: "存在已用完的窗口"
    };
  }
  if (!windows.some((window) => ["short", "weekly"].includes(window.kind) && Number.isFinite(window.remainingPercent))) {
    return {
      tier: "unavailable",
      title: "正在等待额度数据",
      message: "暂未获得当前订阅的有效额度数据，请稍后刷新。",
      detail: "稍后再试"
    };
  }
  const short = windows.find((window) => window.kind === "short" && Number.isFinite(window.remainingPercent));
  if (short) {
    const low = short.remainingPercent <= 25;
    return {
      tier: low ? "hold" : "steady",
      title: low ? "5 小时额度偏紧，先控节奏" : "5 小时额度正常",
      message: low
        ? "优先保留额度给关键任务，减少大批量和并发请求，等待 5 小时窗口自然恢复。"
        : "当前 5 小时额度可正常使用；开始大批量任务前再检查一次。",
      detail: `5 小时额度剩余 ${short.remainingPercent}%`
    };
  }

  const hasUrgentReset = resetUrgencies.some((urgency) => urgency.level === "urgent");
  const hasSoonReset = resetUrgencies.some((urgency) => urgency.level === "soon");

  if (
    resetCount > 0 &&
    hasUrgentReset
  ) {
    return {
      tier: "expiringReset",
      title: "今天到期，优先处理",
      message:
        "有储备重置今天到期。如果今天有真实任务被额度卡住，优先使用快到期的这张；没有明确任务就不要为了消耗而使用。",
      detail: "今天到期"
    };
  }

  const weekly = windows.find(
    (window) =>
      window.kind === "weekly" && Number.isFinite(window.remainingPercent)
  );

  if (!weekly) {
    return {
      tier: "unavailable",
      title: "正在等待额度数据",
      message: "暂未获得当前订阅的有效额度数据，请稍后刷新。",
      detail: "稍后再试"
    };
  }

  const weeklyRemaining = weekly.remainingPercent;
  const weeklyResetSeconds = weekly.resetAfterSeconds;
  const weeklyCritical = weeklyRemaining <= 15;
  const weeklyLow = weeklyRemaining <= 25;
  const weeklyPlenty = weeklyRemaining >= 60;
  const weeklyResetKnown = Number.isFinite(weeklyResetSeconds);
  const weeklyDays = weeklyResetKnown ? weeklyResetSeconds / 86400 : undefined;
  const weeklyResetVerySoon = weeklyResetKnown && weeklyDays <= 1;
  const weeklyResetFar = weeklyResetKnown && weeklyDays >= 3;

  if (resetCount == null) {
    return {
      tier: "hold",
      title: "暂无法确认储备重置",
      message: "当前只能确认使用额度。需要使用重置时，请先在 Codex 的用量页确认是否有可用储备。",
      detail: `周额度剩余 ${weeklyRemaining}%`
    };
  }

  if (resetCount === 0) {
    if (weeklyCritical) {
      return {
        tier: "noResets",
        title: "没有备用重置，先控节奏",
        message:
          "先保留额度给关键任务，减少大批量和并发请求，等窗口恢复后再跑非必要任务。",
        detail: "无储备重置"
      };
    }

    if (weeklyLow) {
      return {
        tier: "noResets",
        title: "没有备用重置，别把额度打满",
        message:
          "继续工作可以，但先避免一次性启动大任务，留一点余量给临时需求。",
        detail: "无储备重置"
      };
    }

    return {
      tier: "noResets",
      title: "没有备用重置",
      message:
        "当前额度还可正常使用；大批量任务开始前再检查一次。",
      detail: `周额度剩余 ${weeklyRemaining}%`
    };
  }

  if (weeklyCritical && weeklyResetVerySoon) {
    return {
      tier: "hold",
      title: "快到每周刷新，先撑一撑",
      message:
        "每周窗口很快会恢复。除非当前任务已经被额度卡住，否则先等周额度自然刷新。",
      detail: `距离每周重置 ${duration(weeklyResetSeconds)}`
    };
  }

  if (weeklyCritical && resetCount >= 2 && weeklyResetFar) {
    return {
      tier: "spend",
      title: "可以推进任务了",
      message:
        "每周额度偏紧且距离刷新还久。可以继续推进关键任务；如果遇到额度阻塞，使用储备重置是合理的。",
      detail: `周额度剩余 ${weeklyRemaining}%`
    };
  }

  if (weeklyCritical && resetCount >= 1) {
    return {
      tier: "useIfBlocked",
      title: "周额度告急，按阻塞程度使用",
      message:
        "先保关键任务，如果 Codex 已经影响真实工作，就使用 1 个储备重置；普通探索任务先暂停。",
      detail: `周额度剩余 ${weeklyRemaining}%`
    };
  }

  if (weeklyLow && resetCount >= 2 && weeklyResetFar) {
    return {
      tier: "useIfBlocked",
      title: "周额度偏紧，重置留给关键任务",
      message:
        "距离每周刷新还有一段时间。可以继续正常工作，但把储备重置留给会被额度卡住的关键任务。",
      detail: `周额度剩余 ${weeklyRemaining}%`
    };
  }

  if (weeklyResetSeconds === undefined) {
    return {
      tier: "steady",
      title: "重置时间不明确",
      message:
        "Codex 没有返回每周重置计时。继续工作可以，只有真实任务被卡住时再使用重置。",
      detail: `周额度剩余 ${weeklyRemaining}%`
    };
  }

  if (weeklyRemaining >= 35 && weeklyDays <= 3) {
    return {
      tier: "hold",
      title: "先保留重置",
      message:
        `每周额度将在 ${duration(weeklyResetSeconds)} 后刷新。先把储备重置留着。`,
      detail: `周额度剩余 ${weeklyRemaining}%`
    };
  }

  if (weeklyRemaining >= 25 && weeklyDays <= 2) {
    return {
      tier: "hold",
      title: "把重置留在手里",
      message:
        "距离每周刷新已经很近。当前还没紧张到必须使用重置。",
      detail: `还有 ${duration(weeklyResetSeconds)}`
    };
  }

  if (hasSoonReset && weeklyLow) {
    return {
      tier: "expiringReset",
      title: "有重置即将到期",
      message:
        "有储备重置 3 天内到期。如果任务被额度卡住，优先使用快到期的重置；否则继续保留。",
      detail: "3 天内到期"
    };
  }

  if (weeklyPlenty) {
    return {
      tier: "hold",
      title: "额度健康，先不动重置",
      message:
        "当前额度健康，继续正常工作，把储备重置留给后续高峰或紧急任务。",
      detail: `周额度剩余 ${weeklyRemaining}%`
    };
  }

  return {
    tier: "steady",
    title: "正常使用",
    message: "继续工作即可；开始大批量任务前再检查一次额度状态。",
    detail: `周额度剩余 ${weeklyRemaining}%`
  };
}

export function makeUrgency(expiresAt, now = new Date(), isAvailable = true) {
  if (!isAvailable) {
    return { level: "inactive", badge: "已使用", hint: null };
  }

  const date = parseDate(expiresAt);
  if (!date) {
    return { level: "unknown", badge: "可用", hint: "到期时间未知" };
  }

  const seconds = (date.getTime() - now.getTime()) / 1000;
  if (seconds <= 0) {
    return {
      level: "expired",
      badge: "已过期",
      hint: "这个重置额度已经过期"
    };
  }
  if (seconds <= 86400) {
    return {
      level: "urgent",
      badge: "今天到期",
      hint: "尽快使用，否则就让它过期"
    };
  }
  if (seconds <= 3 * 86400) {
    return {
      level: "soon",
      badge: "即将到期",
      hint: "建议留意这个重置额度"
    };
  }
  if (seconds <= 7 * 86400) {
    return {
      level: "approaching",
      badge: "本周到期",
      hint: "到期时间正在接近"
    };
  }
  return { level: "normal", badge: "可用", hint: null };
}

function emptyStatus(lastChecked, errors) {
  return {
    availableCount: null,
    creditDetailsKnown: false,
    credits: [],
    errors,
    lastChecked,
    quality: "unavailable",
    allowStale: false,
    nudge: makeNudge([], null),
    planLabel: "Codex",
    windows: []
  };
}

async function loadAuth() {
  const authPath = path.join(resolveCodexHome(), "auth.json");
  let raw;

  try {
    raw = await readFile(authPath, "utf8");
  } catch {
    throw new Error(
      `没有找到 Codex 登录文件：${authPath}。请先打开 Codex Desktop 并登录。`
    );
  }

  try {
    const json = JSON.parse(raw);
    const tokens = json.tokens ?? {};
    const accessToken = asString(
      pick(tokens, "access_token", "accessToken")
    );
    const accountId = asString(pick(tokens, "account_id", "accountId"));

    if (!accessToken) {
      throw new Error("缺少 access token");
    }

    return { accessToken, accountId };
  } catch {
    throw new Error(
      `无法读取 Codex 登录文件：${authPath}。请重新打开 Codex Desktop 并登录。`
    );
  }
}

function resolveCodexHome() {
  const configured = process.env.CODEX_HOME?.trim();
  if (!configured) {
    return path.join(os.homedir(), ".codex");
  }
  return configured.replace(/^~(?=$|[\\/])/, os.homedir());
}

async function fetchCodexJson(endpoint, auth) {
  const accountId = accountIdFromToken(auth.accessToken) ?? auth.accountId;
  const headers = {
    Accept: "application/json",
    Authorization: `Bearer ${auth.accessToken}`,
    originator: "Codex Desktop",
    "OAI-Product-Sku": "CODEX"
  };

  if (accountId) {
    headers["ChatGPT-Account-Id"] = accountId;
  }

  const deadline = endpointCooldowns.get(endpoint) ?? 0;
  if (deadline > Date.now()) throw throttledError(deadline);
  endpointCooldowns.delete(endpoint);

  let response;
  try {
    response = await fetch(endpoint, {
      cache: "no-store",
      headers,
      signal: AbortSignal.timeout(20000)
    });
  } catch {
    throw Object.assign(new Error("连接 Codex 超时或网络不可用。"), { retryable: true });
  }

  if (!response.ok) {
    if (response.status === 429) {
      const now = Date.now();
      const until = Math.max(endpointCooldowns.get(endpoint) ?? 0,
        now + retryDelayMs(response.headers.get("retry-after"), now));
      endpointCooldowns.set(endpoint, until);
      throw throttledError(until);
    }
    if (response.status === 401 || response.status === 403) {
      throw Object.assign(
        new Error("Codex 拒绝了已保存的登录信息。请重新打开 Codex Desktop 并登录。"),
        { authRejected: true }
      );
    }
    throw Object.assign(new Error(`Codex 接口返回了 HTTP ${response.status}。`),
      { retryable: response.status >= 500 });
  }

  let text;
  try {
    text = await response.text();
  } catch {
    throw Object.assign(new Error("Codex 响应读取超时或连接中断。"), { retryable: true });
  }
  if (!text) {
    throw new Error("Codex 接口返回了空响应。");
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("json")) {
    throw new Error(
      `Codex 接口返回了 ${contentType || "未知内容"}，不是 JSON。`
    );
  }

  return JSON.parse(text);
}

function throttledError(until) {
  const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
  return Object.assign(new Error(`Codex 限制了本次检查。请在 ${seconds} 秒后重试。`),
    { retryable: true });
}

function accountIdFromToken(token) {
  try {
    const payload = token.split(".")[1];
    if (!payload) {
      return null;
    }
    const json = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return json["https://api.openai.com/auth"]?.chatgpt_account_id ?? null;
  } catch {
    return null;
  }
}

function displayWindow(raw, fallbackID, limitReached) {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const usedPercent = clampPercent(asNumber(pick(raw, "used_percent", "usedPercent")));
  const limitWindowSeconds = asNumber(
    pick(raw, "limit_window_seconds", "limitWindowSeconds")
  );
  const resetAfterSeconds = asNumber(
    pick(raw, "reset_after_seconds", "resetAfterSeconds")
  );
  const seconds = limitWindowSeconds ?? 0;

  const kind = seconds === 5 * 3600
    ? "short"
    : seconds === 7 * 86400 ? "weekly" : "generic";

  return {
    id: kind === "generic" ? fallbackID : kind,
    kind,
    limitReached,
    limitWindowSeconds,
    remainingPercent:
      usedPercent === undefined ? undefined : clampPercent(100 - usedPercent),
    resetAfterSeconds,
    resetAt: resetAtToIso(pick(raw, "reset_at", "resetAt")),
    resetIn: duration(resetAfterSeconds),
    title: kind === "weekly" ? "每周额度" : kind === "short" ? "5 小时额度" : windowTitle(seconds),
    usedPercent
  };
}

function decodeCredit(raw) {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const id = asString(raw.id);
  if (!id) {
    return null;
  }

  const status = asString(raw.status) ?? "unknown";
  const expiresAt = asString(pick(raw, "expires_at", "expiresAt"));
  const isAvailable = status.toLowerCase() === "available";

  return {
    description: asString(raw.description),
    expiresAt,
    grantedAt: asString(pick(raw, "granted_at", "grantedAt")),
    id,
    isAvailable,
    redeemedAt: asString(pick(raw, "redeemed_at", "redeemedAt")),
    redeemStartedAt: asString(
      pick(raw, "redeem_started_at", "redeemStartedAt")
    ),
    resetType: asString(pick(raw, "reset_type", "resetType")) ?? "unknown",
    status,
    title: translateCreditTitle(asString(raw.title)) ?? "Codex 重置额度",
    urgency: makeUrgency(expiresAt, new Date(), isAvailable)
  };
}

function sortByExpiry(left, right) {
  const leftTime = Date.parse(left.expiresAt);
  const rightTime = Date.parse(right.expiresAt);

  if (Number.isFinite(leftTime) && Number.isFinite(rightTime)) {
    return leftTime - rightTime;
  }
  if (Number.isFinite(leftTime)) {
    return -1;
  }
  if (Number.isFinite(rightTime)) {
    return 1;
  }
  return left.id.localeCompare(right.id);
}

function pick(value, ...keys) {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  for (const key of keys) {
    if (value[key] !== undefined && value[key] !== null) {
      return value[key];
    }
  }
  return undefined;
}

function asNumber(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function asCount(value) {
  const count = asNumber(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : undefined;
}

function asString(value) {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return undefined;
}

function clampPercent(value) {
  return value === undefined ? undefined : Math.max(0, Math.min(100, value));
}

function resetAtToIso(value) {
  const resetAt = asNumber(value);
  if (resetAt === undefined) {
    return null;
  }
  const seconds = resetAt > 10000000000 ? resetAt / 1000 : resetAt;
  const date = new Date(seconds * 1000);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function parseDate(value) {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function duration(seconds) {
  if (seconds === undefined) {
    return "-";
  }

  const clamped = Math.max(0, seconds);
  const days = Math.floor(clamped / 86400);
  const hours = Math.floor((clamped % 86400) / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);

  if (days > 0) {
    return hours > 0 ? `${days} 天 ${hours} 小时` : `${days} 天`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours} 小时 ${minutes} 分钟` : `${hours} 小时`;
  }
  return `${Math.max(1, minutes)} 分钟`;
}

function windowTitle(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return "使用额度";
  }
  if (seconds >= 86400) {
    return `${Math.max(1, Math.floor(seconds / 86400))} 天额度`;
  }
  return `${Math.max(1, Math.floor(seconds / 3600))} 小时额度`;
}

function translateCreditTitle(value) {
  if (!value) {
    return undefined;
  }
  if (
    value === "One free rate limit reset" ||
    value === "Codex reset credit"
  ) {
    return "Codex 重置额度";
  }
  return value;
}

function titleize(value) {
  return value
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
