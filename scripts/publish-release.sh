#!/usr/bin/env bash
set -euo pipefail

version=${RELEASE_VERSION:?missing release version}
tag=${RELEASE_TAG:?missing release tag}
sha=${GITHUB_SHA:?missing source commit}
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && $tag == "v$version" && $sha =~ ^[a-f0-9]{40}$ ]]
[[ $(git rev-parse HEAD) == "$sha" ]]
[[ $(node -p 'require("./package.json").version') == "$version" ]]
WATCHER_CHECK_RELEASE_TAG=true node scripts/check-build-version.cjs

if git show-ref --verify --quiet "refs/tags/$tag"; then
  echo "$tag is already tagged; refusing to overwrite it." >&2
  exit 1
fi
# Include drafts, and don't treat an API failure as "nothing exists."
existing=$(gh api --paginate "repos/$GITHUB_REPOSITORY/releases?per_page=100" --jq '.[].tag_name')
if grep -Fxq "$tag" <<<"$existing"; then
  echo "A published or draft Release already exists for $tag; refusing to change it." >&2
  exit 1
fi

asset="Codex-Watcher-Setup-$version.exe"
[[ -s artifacts/$asset && -s artifacts/$asset.sha256 ]]
expected=$(tr -d '\r' < "artifacts/$asset.sha256" | sed $'1s/^\xef\xbb\xbf//')
actual=$(cd artifacts && sha256sum "$asset")
if [[ "$expected" != "$actual" ]]; then
  echo "SHA-256 does not match the downloaded Windows installer." >&2
  exit 1
fi

gh release create "$tag" "artifacts/$asset" "artifacts/$asset.sha256" \
  --draft --target "$sha" --title "Codex Watcher $version" --generate-notes
verified=$(gh release view "$tag" --json assets,isDraft,targetCommitish --jq \
  "[.isDraft, .targetCommitish, ([.assets[] | .name] | sort | join(\"|\"))] | @tsv")
[[ "$verified" == $'true\t'"$sha"$'\t'"$asset|$asset.sha256" ]]
# Atomically reserve the tag at the exact built commit. GitHub refuses an existing ref.
gh api --method POST "repos/$GITHUB_REPOSITORY/git/refs" -f "ref=refs/tags/$tag" -f "sha=$sha" --silent
gh release edit "$tag" --verify-tag --draft=false --latest
url=$(gh release view "$tag" --json isDraft,url --jq 'select(.isDraft == false) | .url')
[[ -n "$url" ]]
printf 'Published %s from %s: %s\n' "$tag" "$sha" "$url" | tee -a "$GITHUB_STEP_SUMMARY"
