const { execFileSync } = require("node:child_process");
const { appendFileSync } = require("node:fs");
const { checkBuildVersion, compareVersions, versionParts } = require("./check-build-version.cjs");

function planRelease({ version, lockVersions, previousVersion, tags, bootstrap = false }) {
  checkBuildVersion(version, lockVersions);
  const delta = compareVersions(version, previousVersion);
  if (delta < 0) throw new Error("The main version may not move backwards.");
  if (delta === 0 && !bootstrap) return { reason: "The main version did not increase." };
  const existing = tags.find((tag) => tag.startsWith("v") && versionParts(tag.slice(1)) &&
    compareVersions(tag.slice(1), version) >= 0);
  if (existing) return { reason: `A matching or newer stable tag already exists: ${existing}.` };
  return { tag: `v${version}`, version };
}

if (require.main === module) {
  const before = process.env.BEFORE_SHA;
  if (!/^[a-f0-9]{40}$/.test(before ?? "")) throw new Error("Expected the preceding main commit SHA.");
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const pkg = require("../package.json");
  const lock = require("../package-lock.json");
  const previousVersion = JSON.parse(git("show", `${before}:package.json`)).version;
  // Initial activation can ship the existing version (0.4.2) if it is not tagged yet.
  // On subsequent pushes, the version must actually increase in this push.
  const bootstrap = !git("ls-tree", "--name-only", before, "scripts/plan-release.cjs");
  const plan = planRelease({
    version: pkg.version,
    lockVersions: [lock.version, lock.packages?.[""]?.version],
    previousVersion,
    tags: git("tag", "--list", "v*", "--sort=-version:refname").split(/\r?\n/),
    bootstrap
  });
  if (plan.tag) {
    appendFileSync(process.env.GITHUB_OUTPUT, `should_release=true\ntag=${plan.tag}\nversion=${plan.version}\n`);
    console.log(`Will build ${plan.tag} from the current main commit.`);
  } else {
    appendFileSync(process.env.GITHUB_OUTPUT, "should_release=false\n");
    console.log(plan.reason);
  }
}

module.exports = { planRelease };
