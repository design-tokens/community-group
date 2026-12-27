#!/usr/bin/env bash
# cSpell:words GITHUB, urandom
# Runs the smoke test against $SITE, a second time if the first one fails.
# Usage: check-production.sh <output folder>
#
# On failure, sets the outputs `result` and `evidence` for report-production.sh.
set -euo pipefail

: "${SITE:?}" "${GITHUB_OUTPUT:?}"
out=$1

smoke() {
  node "$(dirname "$0")/smoke.mjs" --url "$SITE" --out "$out"
}

smoke && exit 0
echo "Trying again in ${RETRY_DELAY:=120} seconds, in case this is a blip"
sleep "$RETRY_DELAY"
status=0
smoke || status=$?
[ "$status" -ne 0 ] || exit 0

# Any other status means that the test itself crashed, which says nothing about
# the site
if [ "$status" -eq 1 ] && [ -f "$out/summary.md" ]; then
  delimiter="END-$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
  {
    echo "result=broken"
    echo "evidence<<$delimiter"
    head -c 20000 "$out/summary.md"
    echo
    echo "$delimiter"
  } >>"$GITHUB_OUTPUT"
fi
exit 1
