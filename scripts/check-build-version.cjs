const { execFileSync } = require("node:child_process");
const pkg = require("../package.json");
const lock = require("../package-lock.json");

function versionParts(version) {
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) return null;
  const parts = version.split(".").map(Number);
  return parts.every(Number.isSafeInteger) ? parts : null;
}

function compareVersions(a, b) {
  const left = versionParts(a);
  const right = versionParts(b);
  if (!left || !right) throw new Error("Version must be major.minor.patch.");
  const firstDifference = left.findIndex((value, index) => value !== right[index]);
  return firstDifference < 0 ? 0 : Math.sign(left[firstDifference] - right[firstDifference]);
}

function checkBuildVersion(version, lockVersions, tags = []) {
  const current = versionParts(version);
  if (!current) throw new Error("Installer version must be major.minor.patch.");
  if (lockVersions.some((value) => value !== version)) {
    throw new Error("package.json and package-lock.json versions do not match.");
  }
  for (const tag of tags) {
    const released = tag.startsWith("v") && versionParts(tag.slice(1));
    if (!released) continue;
    if (compareVersions(version, tag.slice(1)) < 0) {
      throw new Error(`Installer version ${version} is older than release tag ${tag}. Update the package version and lockfile first.`);
    }
  }
}

if (require.main === module) {
  const tags = process.env.WATCHER_CHECK_RELEASE_TAG === "true"
    ? execFileSync("git", ["tag", "--list", "v*"], { encoding: "utf8" }).trim().split(/\r?\n/)
    : [];
  checkBuildVersion(pkg.version, [lock.version, lock.packages?.[""]?.version], tags);
  console.log(`Installer version: ${pkg.version}`);
}

module.exports = { checkBuildVersion, compareVersions, versionParts };
