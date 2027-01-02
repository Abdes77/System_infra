#!/bin/bash
# Order 1574: a whole green GitHub run on the code of this step stands in place of its local package
# tests. `run-check.sh <step id>` reads run-<step id>.txt beside it (one line: `run: <id>`) and asks
# GitHub: exit 0 only when that run is ci.yml's, every test part, browser part and the two other
# suites of it ended with success, and the code of its commit is the code that lies here now, by the
# hash of verify-check.sh (autobuild/ and docs/ but docs/contracts do not count).
#
# A run needs a pushed commit, and the gate makes that commit. So while the step is in its build
# phase this says so and passes; the closing gate, in the review phase, asks for the proof. A change
# of code by the reviewer is pushed and run again before it. A run of a pull request tests its head
# merged with main as main was when the run began: the head must hold that main already, else the run
# saw other code than its head and does not count. The job `static` is not asked for:
# typecheck, lint and check are checks of the step, and `frozen --reviewed` waits for the review.
set -uo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd) || exit 1
cd "$(git -C "$HERE" rev-parse --show-toplevel)" || exit 1
S=${1:-}
[[ $S =~ ^[A-Za-z0-9_-]+$ ]] || { echo "usage: run-check.sh <step id>" >&2; exit 2; }
PHASE=$(node -p "const c = JSON.parse(require('fs').readFileSync('autobuild/state.json', 'utf8')).current; c && c.id === process.argv[1] ? c.phase : 'other'" "$S") || exit 1
if [ "$PHASE" = build ]; then echo "run-check: $S is in its build phase; the closing gate asks for the run"; exit 0; fi
[ "$PHASE" = review ] || { echo "run-check: $S is not the step in progress" >&2; exit 1; }
RUN=$(sed -n 's/^run: \([0-9]\{1,20\}\)$/\1/p' "$HERE/run-$S.txt" 2> /dev/null | head -1)
[ -n "$RUN" ] || { echo "run-check: run-$S.txt names no run" >&2; exit 1; }
REPO=repos/abdes77/system_infra
read -r SHA AT FILE < <(gh api "$REPO/actions/runs/$RUN" --jq '[.head_sha, .created_at, .path] | join(" ")') || exit 1
[[ $SHA =~ ^[0-9a-f]{40}$ ]] || { echo "run-check: GitHub names no commit of run $RUN" >&2; exit 1; }
[[ $FILE == .github/workflows/ci.yml* ]] || { echo "run-check: run $RUN is of $FILE" >&2; exit 1; }
JOBS=$(gh api "$REPO/actions/runs/$RUN/jobs?per_page=100&filter=latest" --jq '.jobs[] | .name + "=" + (.conclusion // "none")') || exit 1
WANT=("tests ("{1..8}")" "browser ("{1..3}")" "second-factor" "portal" "e2e")
for J in "${WANT[@]}"; do
  grep -qxF "$J=success" <<< "$JOBS" || { echo "run-check: run $RUN: \"$J\" did not succeed" >&2; exit 1; }
done
git cat-file -e "$SHA^{commit}" 2> /dev/null || { echo "run-check: commit $SHA is not here" >&2; exit 1; }
MAIN=$(gh api "$REPO/commits?sha=main&until=$AT&per_page=1" --jq '.[0].sha') || exit 1
[[ $MAIN =~ ^[0-9a-f]{40}$ ]] || { echo "run-check: GitHub names no main of $AT" >&2; exit 1; }
git merge-base --is-ancestor "$MAIN" "$SHA" 2> /dev/null || { echo "run-check: $SHA does not hold main $MAIN, with which run $RUN tested it" >&2; exit 1; }
THEN=$(
  set -e
  T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
  export GIT_INDEX_FILE="$T/index"
  git read-tree "$SHA"
  git ls-files -z -- autobuild docs ':(exclude)docs/contracts' | git update-index -z --force-remove --stdin
  git write-tree
) || { echo "run-check: no hash of $SHA" >&2; exit 1; }
NOW=$("$BASH" "$HERE/verify-check.sh" --hash) || { echo "run-check: no hash of the tree here" >&2; exit 1; }
[ "$THEN" = "$NOW" ] || { echo "run-check: run $RUN ran on $THEN, here lies $NOW" >&2; exit 1; }
echo "run-check ok: $S, run $RUN on $SHA, code $NOW"
