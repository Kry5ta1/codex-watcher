"use client";

import { useEffect, useState } from "react";
import useCodexStatus from "../hooks/useCodexStatus.js";
import { expiryInfo, relativeChecked } from "../../lib/widget.js";

import CompanionTheme from "../components/CompanionTheme.jsx";
import AnnouncementClock from "../components/AnnouncementClock.jsx";

import { useAppearance } from "../components/ThemeProvider.jsx";
import useWidgetLayout from "../hooks/useWidgetLayout.js";
import { themeTransparency } from "../../lib/themes.js";

export default function Widget() {
  const { status, loading, now, toast, toastQuality, refresh, errors, stale } = useCodexStatus();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { appearance } = useAppearance();
  const transparency = themeTransparency(appearance.theme);
  const { cardRef, isDesktop, shellRef, shellStyle } = useWidgetLayout();
  const count = status?.availableCount;

  useEffect(() => {
    document.body.classList.add("widgetBody");
    return () => document.body.classList.remove("widgetBody");
  }, []);

  const usageWindows = status?.windows ?? [];
  const meterWindows = usageWindows.length > 0 ? usageWindows : [null];
  const credits = status?.credits ?? [];
  const expiringCredits = credits.filter((credit) => credit.isAvailable).slice(0, 3);
  const opacity = 1 - transparency / 100;

  return (
    <div className="widgetViewport">
    <main className={isDesktop ? "widgetShell widgetShellNative" : "widgetShell"} ref={shellRef} style={shellStyle}>
      <section
        ref={cardRef}
        className={`widgetCard ${status?.nudge?.tier ?? "loading"}`}
        style={{ "--widget-alpha": opacity }}
      >
        <header className="widgetHeader">
          <div className="widgetBrand">
            <img src="/app-icon.png" alt="" />
            <div className="widgetBrandCopy">
              <span>Codex Watcher</span>
              <div className="widgetTitleLine">
                <strong>{status?.planLabel ?? "Codex"} 订阅</strong>
                <small>{stale ? "旧数据 · " : ""}{relativeChecked(status?.lastChecked, now)}</small>
              </div>
            </div>
          </div>
          <div className="widgetHeaderActions">
            <button
              aria-label="打开设置"
              className="widgetSettingsButton"
              onClick={() => setSettingsOpen((current) => !current)}
              type="button"
            >
              &#9881;
            </button>
            <button
              aria-label="刷新数据"
              className="widgetRefresh"
              disabled={loading}
              data-refresh-result={toastQuality}
              title={toast ?? "刷新数据"}
              onClick={() => refresh({ notify: true })}
              type="button"
            >
              <span aria-hidden="true">
                {toastQuality === "complete" ? "✓" : toastQuality === "partial" ? "!" : toastQuality ? "×" : "↻"}
              </span>
            </button>
            <span className="widgetRefreshStatus" role="status">{toast}</span>
          </div>
        </header>

        <CompanionTheme compact />

        <AnnouncementClock compact />

        <div
          className={`widgetMeters ${meterWindows.length <= 1 ? "single" : ""}`}
          aria-label="使用额度"
        >
          {meterWindows.map((limit, index) => (
            <WidgetMeter
              key={limit ? `${limit.id}-${index}` : `empty-${index}`}
              label={windowMark(limit?.kind)}
              limit={limit}
              title={limit?.title ?? (loading ? "额度窗口" : "暂无额度窗口")}
            />
          ))}
        </div>

        <article className="widgetNudge">
          <p>{status?.nudge?.message ?? "额度数据回来后会给出使用判断。"}</p>
        </article>

        <section className="widgetResetTop">
          <div className="widgetHero">
            <span>当前可用重置</span>
            <strong>{loading && !status ? "读取中" : count == null ? "未知" : `${count} 个`}</strong>
          </div>

          <section className="widgetTickets" aria-label="重置 ticket 到期时间">
            <header>
              <span>最快到期 ticket</span>
              <strong>最多显示 3 条</strong>
            </header>
            {expiringCredits.length === 0 ? (
              <p className="widgetTicketEmpty">{count === 0 ? "暂无可用重置 ticket" : "暂未获得可用 ticket 明细"}</p>
            ) : (
              <div className="widgetTicketList">
                {expiringCredits.map((credit) => {
                  const expiry = expiryInfo(credit.expiresAt);
                  return (
                    <article
                      className={`widgetTicket ${credit.urgency.level}`}
                      key={credit.id}
                    >
                      <span className="widgetTicketBadge">
                        {credit.urgency.badge}
                      </span>
                      <strong>{expiry.text}</strong>
                      {!stale && expiry.useSoon ? (
                        <span className="widgetTicketAction">尽快使用</span>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </section>

        {errors.length > 0 ? (
          <div className="widgetError" aria-live="polite">
            <strong>!</strong>
            <span>{errors[0]}</span>
          </div>
        ) : null}

        {settingsOpen ? (
          <section className="widgetSettingsPanel" aria-label="卡片设置">
            <header>
              <strong>设置</strong>
              <button
                aria-label="关闭设置"
                className="widgetSettingsClose"
                onClick={() => setSettingsOpen(false)}
                type="button"
              >
                &#215;
              </button>
            </header>
            <div className="widgetOpacityControl">
              <span>当前主题背景透明度</span>
              <strong>{transparency}%</strong>
            </div>
            <p className="widgetSettingsHint">经典 15% · 深海 10% · 白龙 0%<br />透明度随主题切换，文字保持清晰。</p>

          </section>
        ) : null}
      </section>
    </main>
    </div>
  );
}

function WidgetMeter({ label, limit, title }) {
  const hasRemaining = Number.isFinite(limit?.remainingPercent);
  const remaining = hasRemaining
    ? Math.max(0, Math.min(100, limit.remainingPercent))
    : 0;
  const tone = !hasRemaining
    ? "unknown"
    : remaining <= 15
      ? "low"
      : remaining <= 30
        ? "warn"
        : "ok";

  return (
    <article className={`widgetMeter ${tone}`}>
      <header>
        <span>{label}</span>
        <div>
          <strong>{title}</strong>
          <small>{limit?.resetIn ?? "-"}</small>
        </div>
      </header>
      <div className="widgetMeterLine">
        <strong>{percent(limit?.remainingPercent)}</strong>
        <span>剩余</span>
      </div>
      <div className="widgetTrack" aria-hidden="true">
        <div style={{ width: `${remaining}%` }} />
      </div>
    </article>
  );
}

function windowMark(kind) {
  if (kind === "short") {
    return "5H";
  }
  if (kind === "weekly") {
    return "W";
  }
  return "-";
}

function percent(value) {
  return Number.isFinite(value) ? `${Math.round(value)}%` : "-";
}
