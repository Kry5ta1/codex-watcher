import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { retryDelayMs } from "../lib/codex.js";

const NOW = Date.parse("Wed, 02 Dec 2026 10:00:00 GMT");
const usage = (plan = "pro", { blocked = false, short = 20, weekly = 20 } = {}) => ({
  plan_type: plan,
  rate_limit: {
    limit_reached: blocked,
    primary_window: { limit_window_seconds: 18000, used_percent: short },
    secondary_window: { limit_window_seconds: 604800, used_percent: weekly }
  }
});

async function fixture(t, mock, auth = true) {
  const home = await mkdtemp(path.join(os.tmpdir(), "watcher-status-"));
  const oldHome = process.env.CODEX_HOME;
  process.env.CODEX_HOME = home;
  t.after(async () => {
    if (oldHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = oldHome;
    await rm(home, { recursive: true, force: true });
  });
  if (auth) await writeFile(path.join(home, "auth.json"), JSON.stringify({ tokens: { access_token: "test-only" } }));
  const fetch = t.mock.method(globalThis, "fetch", mock);
  const { loadStatus } = await import(`../lib/codex.js?fixture=${encodeURIComponent(home)}`);
  return { loadStatus, fetch };
}

test("missing auth is unavailable, not zero, and never permits stale account data", async (t) => {
  const { loadStatus, fetch } = await fixture(t, () => assert.fail("unexpected network call"), false);
  const status = await loadStatus();
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(status.availableCount, null);
  assert.equal(status.quality, "unavailable");
  assert.equal(status.allowStale, false);
});

test("explicit zero is complete but a count-only fallback is partial", async (t) => {
  let failDetails = false;
  const { loadStatus } = await fixture(t, (url) => url.endsWith("/usage")
    ? Response.json({ ...usage(), rate_limit_reset_credits: { available_count: 3 } })
    : failDetails ? new Response(null, { status: 503 }) : Response.json({ available_count: 0, credits: [] }));
  const complete = await loadStatus();
  assert.equal(complete.quality, "complete");
  assert.equal(complete.availableCount, 0);
  failDetails = true;
  const partial = await loadStatus();
  assert.equal(partial.quality, "partial");
  assert.equal(partial.availableCount, 3);
  assert.equal(partial.creditDetailsKnown, false);
});

test("missing credit count and details are not converted to zero", async (t) => {
  const { loadStatus } = await fixture(t, (url) =>
    Response.json(url.endsWith("/usage") ? usage() : {}));
  const result = await loadStatus();
  assert.equal(result.availableCount, null);
  assert.equal(result.creditDetailsKnown, false);
  assert.equal(result.quality, "partial");
});

test("network failure may show stale data, but rejected credentials may not", async (t) => {
  let authRejected = false;
  const { loadStatus } = await fixture(t, () => {
    if (authRejected) return new Response(null, { status: 401 });
    throw new TypeError("fixture network failure");
  });
  assert.equal((await loadStatus()).allowStale, true);
  authRejected = true;
  assert.equal((await loadStatus()).allowStale, false);
});

test("429 cooldown handles HTTP dates, blocks the affected endpoint only, and expires", async (t) => {
  let time = NOW;
  let throttled = true;
  t.mock.method(Date, "now", () => time);
  const { loadStatus, fetch } = await fixture(t, (url) => url.endsWith("/usage")
    ? Response.json(usage())
    : throttled ? new Response(null, { status: 429, headers: {
        "retry-after": "Wed, 02 Dec 2026 10:01:00 GMT"
      }}) : Response.json({ available_count: 0, credits: [] }));
  const initial = await loadStatus();
  assert.match(initial.errors[0], /60 秒/);
  assert.equal(fetch.mock.callCount(), 2);
  time += 30_000;
  const during = await loadStatus();
  assert.equal(during.quality, "partial");
  assert.match(during.errors[0], /30 秒/);
  assert.equal(fetch.mock.callCount(), 3);
  time += 30_000;
  throttled = false;
  const recovered = await loadStatus();
  assert.equal(recovered.quality, "complete");
  assert.equal(fetch.mock.callCount(), 5);
});

test("Retry-After supports seconds and HTTP dates, with a fallback for invalid values", () => {
  assert.equal(retryDelayMs("15", NOW), 15_000);
  assert.equal(retryDelayMs("0", NOW), 0);
  assert.equal(retryDelayMs("Wed, 02 Dec 2026 10:00:20 GMT", NOW), 20_000);
  assert.equal(retryDelayMs("Wed, 02 Dec 2026 09:59:59 GMT", NOW), 0);
  for (const value of [null, "", "-1", "invalid", "9999999999999999999999"]) {
    assert.equal(retryDelayMs(value, NOW), 60_000);
  }
});

test("overall limit and an exhausted non-displayed window affect advice, not the selected meter", async (t) => {
  let plan = "plus";
  const { loadStatus } = await fixture(t, (url) => Response.json(url.endsWith("/usage")
    ? usage(plan, plan === "plus" ? { blocked: true, weekly: 100 } : { short: 100 })
    : { available_count: 0, credits: [] }));
  for (const [selectedPlan, window] of [["plus", "short"], ["pro", "weekly"]]) {
    plan = selectedPlan;
    const status = await loadStatus();
    assert.deepEqual(status.windows.map((item) => [item.kind, item.remainingPercent]), [[window, 80]]);
    assert.match(status.nudge.message, plan === "plus" ? /触发限制/ : /确认是否可以继续/);
  }
});
