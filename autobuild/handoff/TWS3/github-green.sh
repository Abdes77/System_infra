#!/bin/bash
# Order 1574: a whole green run of GitHub stands for the local `pnpm verify` of a stack. Asks GitHub itself:
# is there a successful run of ci.yml on the commit that closed step $1 ("<step>: review", or "<step>: " where
# a step has no review), or on a later commit of this branch that differs from it under autobuild/ alone?
# Prints run and commit; anything else, no answer of GitHub too, is exit 1. Use: github-green.sh <step id>
cd "$(git rev-parse --show-toplevel)" || exit 1
R=repos/Abdes77/System_infra B=claude/final-build-tws3
P=$(git log --format=%H --grep="^$1: review" -1); [ -n "$P" ] || P=$(git log --format=%H --grep="^$1: " -1)
[ -n "$P" ] || { echo "no commit that closes $1"; exit 1; }
RUNS=$(gh api "$R/actions/workflows/ci.yml/runs?branch=$B&event=pull_request&per_page=50" \
  --jq '.workflow_runs[]|[.head_sha,(.id|tostring),.status,(.conclusion//"-")]|join(" ")') || { echo 'GitHub gives no answer'; exit 1; }
while read -r H ID STATUS END; do
  git merge-base --is-ancestor "$P" "$H" 2>/dev/null || continue
  git diff --quiet "$P" "$H" -- ':!autobuild' || continue
  echo "run $ID on $H: $STATUS $END"
  [ "$END" = success ] && { echo "GREEN: $1 closed by $P, GitHub run $ID"; exit 0; }
done <<< "$RUNS"
echo "no green run yet for $P ($1)"; exit 1
