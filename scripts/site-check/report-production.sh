#!/usr/bin/env bash
# cSpell:words GITHUB, github
# Tells people that the live site has a problem.
#
# If the site is broken, and the only change since it last worked is a
# Dependabot update, proposes a revert. Otherwise, opens an issue. Reverts are
# never merged automatically.
#
# RESULT is "broken", "not-deployed", or empty if the check could not run.
set -euo pipefail

: "${COMMIT:?}" "${GITHUB_REPOSITORY:?}" "${RUN_URL:?}" "${SITE:?}"
RESULT=${RESULT:-}
EVIDENCE=${EVIDENCE:-}

[[ $COMMIT =~ ^[0-9a-f]{40}$ ]] || { echo "Not a commit: $COMMIT" >&2; exit 1; }

repo=repos/$GITHUB_REPOSITORY
repo_url=${GITHUB_SERVER_URL:-https://github.com}/$GITHUB_REPOSITORY
short=${COMMIT:0:7}
branch=revert/$short
marker='<!-- production-check -->'
report_id="<!-- $COMMIT ${RESULT:-unknown} -->"

# Opens an issue, unless this result is already reported for this commit. While an
# earlier issue is still open, adds to that one: the cause is probably the same.
report_issue() {
  local title=$1 body=$2 issue known
  issue=$(gh api --paginate "$repo/issues?state=open&per_page=100" |
    jq -rs --arg marker "$marker" '[add[] | select(
        .pull_request == null and
        .user.login == "github-actions[bot]" and
        ((.body // "") | contains($marker))
      )][0].number // empty')

  if [ -z "$issue" ]; then
    gh api "$repo/issues" -f title="$title" -f body="$marker"$'\n'"$body" --jq .html_url
    return
  fi

  known=$(
    gh api "$repo/issues/$issue" --jq '.body // ""'
    gh api --paginate "$repo/issues/$issue/comments?per_page=100" --jq '.[].body // ""'
  )
  if [[ $known == *"$report_id"* ]]; then
    echo "Issue #$issue already has this report"
  else
    gh api "$repo/issues/$issue/comments" -f body="$body" --jq .html_url
  fi
}

# The commits that landed since the last time that this workflow succeeded
suspects() {
  local last_good
  last_good=$(gh api "$repo/actions/workflows/production.yml/runs?branch=main&status=success&per_page=1" \
    --jq '.workflow_runs[0].head_sha // empty')
  if [ -n "$last_good" ] && git merge-base --is-ancestor "$last_good" "$COMMIT"; then
    git rev-list "$last_good..$COMMIT"
  fi
}

# The number of the Dependabot pull request that was merged as $COMMIT, if any.
# The author of the commit is not enough: anyone can write that name in there.
dependabot_pull() {
  gh api "$repo/commits/$COMMIT/pulls" |
    jq -r --arg commit "$COMMIT" '[.[] | select(
        .merge_commit_sha == $commit and .user.login == "dependabot[bot]"
      )][0].number // empty'
}

push_revert() {
  if git ls-remote --exit-code origin "refs/heads/$branch" >/dev/null; then
    echo "$branch already exists"
    return
  fi
  git config user.name 'github-actions[bot]'
  git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
  # Fails if later commits touched the same lines, or if the update was to a
  # workflow: GitHub doesn’t let one workflow change another
  git switch --create "$branch" &&
    git revert --no-edit "$COMMIT" &&
    git push origin "$branch"
}

run_ci() {
  gh api "$repo/actions/workflows/pr.yml/dispatches" -f ref="$branch" ||
    echo "::warning::Could not start the CI for $branch"
}

footer="Commit: $COMMIT
[Log and screenshots]($RUN_URL)
$report_id"

case $RESULT in
  broken) ;;
  not-deployed)
    report_issue "The website was not updated to $short" "\
Netlify has not published the latest commit on main, so the live site is out of date. The deploy may have failed, or be stuck: the log is on Netlify.

$EVIDENCE

$footer"
    exit
    ;;
  *)
    report_issue "The production check could not run" "\
The check of $SITE stopped before it could tell if the site works. The site may be fine. Rerun the check from the link below.

$footer"
    exit
    ;;
esac

# Without an answer from GitHub, still open an issue
suspects=$(suspects || true)
pull=$(dependabot_pull || true)
explanation=

if [ "$suspects" = "$COMMIT" ] && [ -n "$pull" ]; then
  owner=${GITHUB_REPOSITORY%%/*}
  existing=$(gh api "$repo/pulls?state=all&head=$owner:$branch" \
    --jq '.[0] // empty | "\(.state) \(.html_url)"') || existing=unknown
  if [[ $existing == open\ * ]]; then
    echo "Already proposed: ${existing#* }"
    exit
  fi

  subject=$(git show --no-patch --format=%s "$COMMIT")
  if [ "$existing" = unknown ]; then
    explanation="This started after #$pull, a Dependabot update. No revert was proposed, because GitHub did not answer."
  elif [ -n "$existing" ]; then
    # Somebody decided against it, so don’t propose it again
    explanation="This started after #$pull, a Dependabot update. The revert was proposed before, and closed: ${existing#* }"
  elif push_revert; then
    if gh api "$repo/pulls" -f base=main -f head="$branch" \
      -f title="Revert \"$subject\"" -f body="\
The live site broke after #$pull, and that is the only change since it last worked. Merging this reverts it.

Nobody has looked at this yet. Check that the site is really broken, and that CI passes here, before you merge.

Dependabot can propose the same update again. To prevent that, reply to #$pull with the Dependabot command to ignore this version.

$EVIDENCE

$footer" --jq .html_url; then
      run_ci
      exit
    fi
    run_ci
    explanation="This started after #$pull, a Dependabot update. A revert is ready, but the workflow is not allowed to open a pull request. [Open it yourself]($repo_url/compare/main...$branch?expand=1)."
  else
    explanation="This started after #$pull, a Dependabot update. It could not be reverted automatically."
  fi
elif [ -n "$suspects" ]; then
  explanation="These commits landed since the check last succeeded:

- ${suspects//$'\n'/$'\n'- }"
else
  explanation="It is not known which change caused this. It can also be a problem with Netlify, or with the check."
fi

report_issue "The website is broken" "\
The check of $SITE failed twice in a row.

$explanation

$EVIDENCE

$footer"
