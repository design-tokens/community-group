#!/usr/bin/env bash
# cSpell:words GITHUB
# Waits until $SITE/version.json reports $GITHUB_SHA, or a later commit.
#
# Outputs `commit`, the commit that is live. If that takes too long, fails with
# the outputs `result` and `evidence` for report-production.sh.
set -euo pipefail

: "${SITE:?}" "${GITHUB_SHA:?}" "${GITHUB_REPOSITORY:?}" "${GITHUB_OUTPUT:?}"
timeout=${DEPLOY_TIMEOUT:-900}
interval=${DEPLOY_INTERVAL:-15}

# version.json doesn’t exist until the commit that adds it is live: that is the
# same as an old commit.
live_commit() {
  curl --silent --fail --location --max-time 10 \
    "$SITE/version.json?wait-for=$GITHUB_SHA" |
    jq -r '.commit | strings | select(test("^[0-9a-f]{40}$"))' 2>/dev/null || true
}

is_newer() {
  [ "$(gh api "repos/$GITHUB_REPOSITORY/compare/$GITHUB_SHA...$1" --jq .status)" = ahead ]
}

live=
seen=
deadline=$((SECONDS + timeout))
while :; do
  live=$(live_commit)
  if [ "$live" != "$seen" ]; then
    echo "Live: ${live:-unknown}"
    seen=$live
  fi
  # When two commits land quickly, the first may never be live by itself
  if [ "$live" = "$GITHUB_SHA" ] || { [ -n "$live" ] && is_newer "$live"; }; then
    echo "commit=$live" >>"$GITHUB_OUTPUT"
    exit 0
  fi
  if [ "$SECONDS" -ge "$deadline" ]; then break; fi
  sleep "$interval"
done

echo "::error::$GITHUB_SHA is not live after $((timeout / 60)) minutes"
{
  echo "result=not-deployed"
  if [ -n "$live" ]; then
    echo "evidence=After $((timeout / 60)) minutes, $SITE/version.json still reports $live."
  else
    echo "evidence=After $((timeout / 60)) minutes, $SITE/version.json does not report any commit."
  fi
} >>"$GITHUB_OUTPUT"
exit 1
