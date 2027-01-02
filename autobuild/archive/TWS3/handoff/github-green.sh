#!/bin/bash
# Order 1574: a whole green run of GitHub stands for the local `pnpm verify` of a stack.
# Use: github-green.sh <step that closes the stack> <the step after it>
# The code that has to be proven is the one the next step was built on: the parent of the first commit
# "<next step>: " (before that commit exists: HEAD). The closing commit of the stack, the merges of main and
# their reviews after it are all in there. Asked is GitHub itself: a successful run of ci.yml on a commit of
# this branch whose files outside autobuild/ are exactly the same, or on a later commit of this branch that
# contains it (order 1214: a run on the last commit that holds several steps stands for each of them; a fault
# the run of the state itself showed is repaired in between). Prints run and commit; anything else, no
# answer of GitHub too, is exit 1.
cd "$(git rev-parse --show-toplevel)" || exit 1
R=repos/Abdes77/System_infra B=claude/final-build-tws3
[ -n "$1" ] && [ -n "$2" ] || { echo 'two steps are needed'; exit 1; }
CLOSED=$(git log --first-parent --format=%H --grep="^$1: " -1)
[ -n "$CLOSED" ] || { echo "no commit that closes $1"; exit 1; }
NEXT=$(git log --first-parent --format=%H --grep="^$2: " | tail -1)
if [ -n "$NEXT" ]; then P=$(git rev-parse "$NEXT^1"); else P=$(git rev-parse HEAD); fi
git merge-base --is-ancestor "$CLOSED" "$P" || { echo "$1 was not closed before $2 was built"; exit 1; }
RUNS=$(gh api "$R/actions/workflows/ci.yml/runs?branch=$B&event=pull_request&per_page=50" \
  --jq '.workflow_runs[]|[.head_sha,(.id|tostring),.status,(.conclusion//"-")]|join(" ")') || { echo 'GitHub gives no answer'; exit 1; }
while read -r H ID STATUS END; do
  git cat-file -e "$H^{commit}" 2>/dev/null || continue
  # The same files, or a later commit of this line that holds that state whole: what is in it was tested there.
  git diff --quiet "$P" "$H" -- ':!autobuild' || { git merge-base --is-ancestor "$P" "$H" && git merge-base --is-ancestor "$H" HEAD; } || continue
  echo "run $ID on $H: $STATUS $END"
  [ "$END" = success ] && { echo "GREEN: tested was $H, merged by GitHub with main as it was then; it holds $P, on which $2 was built ($1 closed by $CLOSED); run $ID"; exit 0; }
done <<< "$RUNS"
echo "no green run yet for $P, on which $2 was built"; exit 1
