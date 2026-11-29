import assert from "node:assert/strict";
import { test } from "node:test";
import releasePlan from "../scripts/plan-release.cjs";
const { planRelease } = releasePlan;

const candidate = {
  version: "0.4.2",
  lockVersions: ["0.4.2", "0.4.2"],
  previousVersion: "0.4.1",
  tags: ["v0.4.1"]
};

test("a stable version bump plans an installer release from main", () => {
  assert.deepEqual(planRelease(candidate), { tag: "v0.4.2", version: "0.4.2" });
});

test("the first workflow adoption can release the current untagged version once", () => {
  const adoption = { ...candidate, previousVersion: "0.4.2", bootstrap: true };
  assert.equal(planRelease(adoption).tag, "v0.4.2");
  assert.match(planRelease({ ...adoption, tags: ["v0.4.2"] }).reason, /already exists/);
});

test("routine main changes after adoption do not publish", () => {
  assert.match(planRelease({ ...candidate, previousVersion: "0.4.2" }).reason, /did not increase/);
});

test("duplicate, stale and prerelease tags are distinguished", () => {
  assert.match(planRelease({ ...candidate, tags: ["v0.4.2"] }).reason, /already exists/);
  assert.match(planRelease({ ...candidate, tags: ["v0.4.10"] }).reason, /already exists/);
  assert.equal(planRelease({ ...candidate, tags: ["v0.4.2-beta.1"] }).tag, "v0.4.2");
});

test("bad version metadata and rollbacks fail instead of publishing", () => {
  assert.throws(() => planRelease({ ...candidate, lockVersions: ["0.4.1", "0.4.2"] }), /do not match/);
  assert.throws(() => planRelease({ ...candidate, previousVersion: "0.4.3" }), /may not move backwards/);
  assert.throws(() => planRelease({ ...candidate, version: "0.4.2-beta" }), /major.minor.patch/);
});
