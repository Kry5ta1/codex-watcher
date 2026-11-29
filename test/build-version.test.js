import assert from "node:assert/strict";
import { test } from "node:test";
import versionCheck from "../scripts/check-build-version.cjs";
const { checkBuildVersion } = versionCheck;

test("the Windows build rejects mismatched or stale package versions", () => {
  assert.throws(() => checkBuildVersion("0.4.1", ["0.4.1", "0.3.0"]), /do not match/);
  assert.throws(() => checkBuildVersion("0.3.0", ["0.3.0", "0.3.0"], ["v0.4.1"]), /older/);
  assert.throws(() => checkBuildVersion("0.4.9", ["0.4.9"], ["v0.4.10"]), /older/);
  assert.doesNotThrow(() => checkBuildVersion("0.4.1", ["0.4.1", "0.4.1"], ["v0.4.1", "v0.5.0-beta"]));
  assert.doesNotThrow(() => checkBuildVersion("0.5.0", ["0.5.0", "0.5.0"], ["v0.4.1"]));
});
