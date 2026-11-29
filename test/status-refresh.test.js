import assert from "node:assert/strict";
import { test } from "node:test";
import { applyStatusResult, createStatusRefresher, refreshMessage } from "../lib/status-refresh.js";

const empty = { status: null, stale: false, errors: [] };
const complete = {
  quality: "complete", availableCount: 0, lastChecked: "old", planLabel: "Pro",
  nudge: { message: "normal" }, errors: []
};
const unavailable = {
  quality: "unavailable", availableCount: null, errors: ["unavailable"]
};

test("keeps zero, unknown, and stale separate, and discards data after auth failure", () => {
  const current = applyStatusResult(empty, complete);
  assert.equal(current.status.availableCount, 0);
  assert.equal(applyStatusResult(empty, unavailable).status.availableCount, null);
  const stale = applyStatusResult(current, { ...unavailable, allowStale: true });
  assert.equal(stale.status.lastChecked, "old");
  assert.equal(stale.stale, true);
  assert.notEqual(stale.status.nudge.message, complete.nudge.message);
  const rejected = applyStatusResult(stale, unavailable);
  assert.equal(rejected.stale, false);
  assert.equal(rejected.status.availableCount, null);
  assert.equal(rejected.status.planLabel, undefined);
});

test("fresh partial status replaces the old snapshot without mixing plans or ticket counts", () => {
  const latest = { quality: "partial", availableCount: null, planLabel: "Plus", errors: ["missing"] };
  const result = applyStatusResult(applyStatusResult(empty, complete), latest);
  assert.equal(result.stale, false);
  assert.deepEqual(result.status, latest);
  assert.deepEqual(result.errors, ["missing"]);
  assert.equal(refreshMessage("partial"), "仅更新部分数据");
  assert.equal(refreshMessage("unavailable"), "更新失败");
  assert.equal(refreshMessage("complete"), "更新成功");
});

test("scheduled refresh joins an in-flight manual refresh, and the reverse also joins", async () => {
  for (const manualFirst of [false, true]) {
    const loading = [];
    const results = [];
    let requests = 0;
    let finish;
    const refresher = createStatusRefresher({
      request() { requests += 1; return new Promise((resolve) => { finish = resolve; }); },
      onLoading: (value) => loading.push(value),
      onResult: (...value) => results.push(value)
    });
    const first = refresher.refresh({ notify: manualFirst });
    assert.equal(refresher.refresh({ notify: !manualFirst }), first);
    await Promise.resolve();
    assert.equal(requests, 1);
    finish(complete);
    await first;
    assert.deepEqual(results, [[complete, true]]);
    assert.deepEqual(loading, [true, false]);
    refresher.stop();
  }
});

test("stops the request and ignores a late result on unmount", async () => {
  let signal;
  let finish;
  const refresher = createStatusRefresher({
    request(value) { signal = value; return new Promise((resolve) => { finish = resolve; }); },
    onLoading() {},
    onResult() { assert.fail("unmounted view received a late result"); }
  });
  const pending = refresher.refresh();
  await Promise.resolve();
  refresher.stop();
  assert.equal(signal.aborted, true);
  finish(complete);
  await pending;
});
