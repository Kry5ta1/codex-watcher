"use client";

import useCodexStatus from "./hooks/useCodexStatus.js";
import { expiryInfo, relativeChecked } from "../lib/widget.js";

import CompanionTheme, { ClassicArtwork } from "./components/CompanionTheme.jsx";
import AnnouncementClock from "./components/AnnouncementClock.jsx";

export default function Home() {
  const { status, loading, now, toast, refresh, errors, stale } = useCodexStatus();
  const count = status?.availableCount;
  const usageWindows = status?.windows ?? [];

  return (
    <main className="dashboard">
      <aside className="summaryPane">
        <div className="brandBlock">
          <img src="/app-icon.png" alt="" />
          <div>
            <h1>Codex Watcher</h1>
            <small>
              {status?.planLabel ?? "Codex"} 订阅 ·{" "}
              {stale ? "旧数据 · " : ""}{relativeChecked(status?.lastChecked, now)}
            </small>
          </div>
        </div>

        <CompanionTheme />

        <AnnouncementClock />

        <ClassicArtwork />

        <section className="resetHero">
          <span>当前可用</span>
          <strong>{count ?? (loading ? "…" : "—")}</strong>
          <p>{count == null ? "重置数量未确认" : "个重置额度"}</p>
        </section>

        <NudgeCard nudge={status?.nudge} loading={loading && !status} />

        <dl className="syncList">
          <div>
            <dt>账户</dt>
            <dd>{status?.planLabel ?? "Codex"}</dd>
          </div>
          <div>
            <dt>自动刷新</dt>
            <dd>页面打开时每 5 分钟</dd>
          </div>
        </dl>

        <div className="refreshStack">
          {toast ? <div className="webToast" role="status">{toast}</div> : null}
          <button
            className="refreshButton"
            onClick={() => refresh({ notify: true })}
            disabled={loading}
            type="button"
          >
            <span aria-hidden="true">&#8635;</span>
            {loading ? "刷新中" : "刷新数据"}
          </button>
        </div>
      </aside>

      <section className="workspace">
        <header className="workspaceHeader">
          <div>
            <span>只读监控</span>
            <h2>Codex 使用额度</h2>
          </div>
          <p>读取本机 Codex 登录状态，只展示额度，不会兑换重置。</p>
        </header>

        {errors.length > 0 ? (
          <section className="errorStack" aria-live="polite">
            {errors.map((message) => (
              <div className="banner" key={message}>
                <span aria-hidden="true">!</span>
                <p>{message}</p>
              </div>
            ))}
          </section>
        ) : null}

        {!status && loading ? (
          <LoadingState />
        ) : (
          <>
            <section
              className={`meterGrid ${usageWindows.length <= 1 ? "single" : ""}`}
              aria-label="使用额度"
            >
              {usageWindows.map((window, index) => (
                <UsageCard window={window} key={`${window.id}-${index}`} />
              ))}
              {usageWindows.length === 0 ? (
                <EmptyPanel
                  title="还没有额度窗口"
                  text="等待 Codex 返回当前计划的额度窗口。"
                />
              ) : null}
            </section>

            <section className="resetPanel">
              <header>
                <div>
                  <span>到期队列</span>
                  <h3>储备重置</h3>
                </div>
                <strong>{count == null ? "数量未知" : `${count} 个可用`}</strong>
              </header>

              {(status?.credits?.length ?? 0) === 0 ? (
                <EmptyPanel
                  title={count === 0 ? "没有可用的储备重置" : "暂未获得储备重置明细"}
                  text={count === 0 ? "本次显示的数据中，可用数量为 0。" : "没有明细不代表没有储备。"}
                />
              ) : (
                <div className="creditTable">
                  <div className="tableHead" aria-hidden="true">
                    <span>编号</span>
                    <span>额度</span>
                    <span>状态</span>
                    <span>到期</span>
                    <span>提示</span>
                  </div>
                  {status.credits.map((credit, index) => (
                    <CreditRow credit={credit} index={index} key={credit.id} stale={stale} />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </section>
    </main>
  );
}

function LoadingState() {
  return (
    <>
      <section className="meterGrid single" aria-label="加载中的使用额度">
        <SkeletonUsageCard title="额度窗口" mark="-" />
      </section>
      <section className="resetPanel">
        <header>
          <div>
            <span>到期队列</span>
            <h3>储备重置</h3>
          </div>
          <strong>读取中</strong>
        </header>
        <div className="loadingPanel">
          <img src="/app-icon.png" alt="" />
          <strong>正在检查 Codex 额度</strong>
          <span>正在获取重置额度和使用窗口。</span>
        </div>
      </section>
    </>
  );
}

function SkeletonUsageCard({ title, mark }) {
  return (
    <article className="usageCard skeletonCard">
      <header>
        <span className="metricMark">{mark}</span>
        <div>
          <strong>{title}</strong>
          <span>等待同步</span>
        </div>
      </header>
      <div className="percentLine">
        <strong>--</strong>
        <span>剩余</span>
      </div>
      <div className="meterTrack" aria-hidden="true">
        <div className="meter" style={{ width: "38%" }} />
      </div>
      <dl className="usageFacts">
        <div>
          <dt>已用</dt>
          <dd>-</dd>
        </div>
        <div>
          <dt>重置倒计时</dt>
          <dd>-</dd>
        </div>
        <div>
          <dt>重置时间</dt>
          <dd>-</dd>
        </div>
      </dl>
    </article>
  );
}

function EmptyPanel({ title, text }) {
  return (
    <div className="emptyPanel">
      <strong>{title}</strong>
      <span>{text}</span>
    </div>
  );
}

function CreditRow({ credit, index, stale }) {
  const expiry = expiryInfo(credit.expiresAt);

  return (
    <article className={`creditRow ${credit.urgency.level}`}>
      <span className="rowIndex">{index + 1}</span>
      <div className="creditCopy">
        <strong>{credit.title}</strong>
        {!stale && credit.urgency.hint ? <span>{credit.urgency.hint}</span> : null}
      </div>
      <div className="creditStatus">
        <span className="badge">{credit.urgency.badge}</span>
      </div>
      <div className="creditDue">
        <span>到期</span>
        <strong>{expiry.text}</strong>
      </div>
      <div className="creditPrompt">
        {!stale && expiry.useSoon ? (
          <span className="useSoonBadge">尽快使用</span>
        ) : (
          <span className="creditPromptMuted">-</span>
        )}
      </div>
    </article>
  );
}

function NudgeCard({ nudge, loading }) {
  if (!nudge) {
    return (
      <article className="nudgeCard muted">
        <span className="nudgeIcon" aria-hidden="true">
          ...
        </span>
        <div>
          <strong>{loading ? "正在读取建议" : "暂无建议"}</strong>
          <p>{loading ? "额度数据回来后会给出使用判断。" : "刷新后再查看额度状态。"}</p>
        </div>
      </article>
    );
  }

  return (
    <article className={`nudgeCard ${nudge.tier}`}>
      <span className="nudgeIcon" aria-hidden="true">
        {iconForNudge(nudge.tier)}
      </span>
      <div>
        <header>
          <strong>{nudge.title}</strong>
        </header>
        <p>{nudge.message}</p>
      </div>
    </article>
  );
}

function UsageCard({ window }) {
  const hasRemaining = Number.isFinite(window.remainingPercent);
  const remaining = hasRemaining
    ? Math.max(0, Math.min(100, window.remainingPercent))
    : 0;
  const tone = !hasRemaining
    ? "unknown"
    : remaining <= 15
      ? "low"
      : remaining <= 30
        ? "warn"
        : "ok";

  return (
    <article className={`usageCard ${tone}`}>
      <header>
        <span className="metricMark">{windowMark(window.kind)}</span>
        <div>
          <strong>{window.title}</strong>
          <span>剩余额度</span>
        </div>
      </header>
      <div className="percentLine">
        <strong>{percent(window.remainingPercent)}</strong>
        <span>剩余</span>
      </div>
      <div className="meterTrack" aria-hidden="true">
        <div className="meter" style={{ width: `${remaining}%` }} />
      </div>
      <dl className="usageFacts">
        <div>
          <dt>已用</dt>
          <dd>{percent(window.usedPercent)}</dd>
        </div>
        <div>
          <dt>重置倒计时</dt>
          <dd>{window.resetIn}</dd>
        </div>
        <div>
          <dt>重置时间</dt>
          <dd>{formatDate(window.resetAt)}</dd>
        </div>
      </dl>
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

function formatDate(value, includeDate = false) {
  if (!value) {
    return "-";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }
  return new Intl.DateTimeFormat("zh-CN", {
    dateStyle: includeDate ? "medium" : undefined,
    timeStyle: "short"
  }).format(date);
}

function percent(value) {
  return Number.isFinite(value) ? `${Math.round(value)}%` : "-";
}

function iconForNudge(tier) {
  if (tier === "hold") {
    return "-";
  }
  if (tier === "steady") {
    return "=";
  }
  if (tier === "noResets" || tier === "unavailable") {
    return "?";
  }
  return "!";
}
