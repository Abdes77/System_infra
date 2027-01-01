#!/bin/bash
# The merge of main a068347301 (bundle 7; it holds TWS1's 5a021f0f7d) into TWS12, made from the rehearsed one (MERGE.md):
# the tree of the rehearsal, and on it what this branch got since the rehearsal began. Run in the repository,
# after S14's review gate, paused, no step in progress: bash <this file>. It commits and does not push.
# It stops before it changes anything when the branch holds more than records and readings beyond the
# rehearsal; with the word "more" it goes on then too, and prints the files that somebody has to read.
set -eu
cd "$(git rev-parse --show-toplevel)"
REHEARSED=394c24964b48a2c200b214d6f574ddc32a6afe8a # the rehearsed merge (refs/scratch/merge-rehearsal-2)
OURS=4756f4f0b3cda1bc5913b34ddc2c52d41c793c67      # our side of it
MAIN=a068347301ce32a713a5b103e177a735f03e1f35      # main's side of it
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
stop() { echo "merge.sh: $*" >&2; exit 1; }
[ "$(git rev-parse --abbrev-ref HEAD)" = claude/final-build-tws12 ] || stop "this is not the branch of TWS12"
[ -z "$(git status --porcelain)" ] || stop "the tree is not clean"
node -e 'const s = JSON.parse(require("fs").readFileSync("autobuild/state.json")); if (s.current || s.status !== "paused" || s.steps.TWS12S14.status !== "done" || s.steps.TWS12S14.review !== "applied") process.exit(1)' || stop "S14 has to be closed by its review gate, and the run paused"
# No stack is paid on joined code: what is owed now could never be paid afterwards.
OWED=$(node autobuild/handoff/TWS12/gate.mjs owed) || stop "gate.mjs owed does not answer"
[ "$OWED" = "nothing is owed" ] || stop "a run is still owed, and no run on joined code pays it:
$OWED"
[ "$(git rev-list --parents -1 $REHEARSED)" = "$REHEARSED $OURS $MAIN" ] || stop "$REHEARSED is not the rehearsed merge"
git merge-base --is-ancestor $MAIN refs/remotes/origin/main || stop "$MAIN is not in origin/main: git fetch origin main"
[ -z "$(git rev-list --merges 213ab6694f..HEAD --first-parent)" ] || stop "main is merged already"
MORE=$(git diff --name-only $OURS HEAD -- . ':!autobuild/kpi.json' ':!autobuild/plan.json' ':!autobuild/state.json' \
  ':!autobuild/SPEC.md' ':!autobuild/PLAN_REVIEW.md' ':!autobuild/FABLE_OWED.md' ':!autobuild/steps' ':!autobuild/reports' \
  ':!autobuild/handoff/TWS12' ':!docs/DECISIONS.md' ':!docs/KPI_LOG.md' ':!docs/acceptance')
[ -z "$MORE" ] || [ "${1:-}" = more ] || stop "the branch has more than records since the rehearsal:
$MORE
Look at them (git diff $OURS HEAD -- <file>), then: merge.sh more"
back() {
  trap - ERR INT TERM
  U=$(git diff --name-only --diff-filter=U)
  git reset -q --hard "$WAS" # the tree was clean when this began: nothing but the merge goes
  [ -z "$(git status --porcelain)" ] && [ "$(git rev-parse HEAD)" = "$WAS" ] || { echo "merge.sh: it did not fit, and the tree is NOT as before: git status" >&2; exit 1; }
  echo "merge.sh: it did not fit${U:+ ($(echo $U))}; everything is as before" >&2; exit 1
}
WAS=$(git rev-parse HEAD)
trap back ERR INT TERM
git merge -q --no-ff --no-commit -s ours $MAIN
git read-tree -u --reset $REHEARSED
git diff --binary --full-index $OURS HEAD -- . ':!autobuild/kpi.json' ':!docs/DECISIONS.md' ':!docs/KPI_LOG.md' > "$T/more.patch"
git apply -q --3way --index "$T/more.patch"
# Two records that grow at their end: the rehearsal has lines there, and this branch may have new ones.
for f in docs/DECISIONS.md docs/KPI_LOG.md; do
  git show "$OURS:$f" > "$T/base"; git show "HEAD:$f" > "$T/new"
  git merge-file -q --union "$f" "$T/base" "$T/new"
  # Every line of the rehearsal, and every line this branch wrote since, has to be there.
  git show "$REHEARSED:$f" > "$T/side"
  LC_ALL=C comm -13 <(LC_ALL=C sort "$T/base") <(LC_ALL=C sort "$T/new") >> "$T/side"
  LC_ALL=C comm -23 <(LC_ALL=C sort "$T/side") <(LC_ALL=C sort "$f") > "$T/lost"
  [ ! -s "$T/lost" ] || { echo "$f lacks lines:" >&2; head -3 "$T/lost" >&2; false; }
  git add "$f"
done
# The readings: main's, and KWS23, which only this branch has.
node -e 'const { execFileSync: x } = require("child_process"), f = "autobuild/kpi.json", fs = require("fs");
const k = JSON.parse(fs.readFileSync(f)); k.KWS23 = JSON.parse(x("git", ["show", "HEAD:" + f], { maxBuffer: 1 << 28 })).KWS23;
fs.writeFileSync(f, JSON.stringify(k, null, 2) + "\n");'
git add autobuild/kpi.json
for f in plan.json state.json SPEC.md PLAN_REVIEW.md; do git diff --cached --quiet HEAD -- autobuild/$f || { echo "$f is not ours"; false; }; done
LOST=$(git diff --cached --name-only --diff-filter=D $MAIN)
[ -z "$LOST" ] || { echo "files of main would be gone: $LOST"; false; }
git commit -q -m "TWS12: merge main a068347301 (with TWS1) [skip ci]

The tree of the rehearsed merge 394c24964b, with the records of this branch since then.

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01LiNex2pNcEfSkcDNaeKBz9"
trap - ERR INT TERM
[ -z "$MORE" ] || echo "to be read by S14b's reviewer, beyond the rehearsal: $(echo $MORE)"
[ "$(git rev-parse refs/remotes/origin/main)" = $MAIN ] || echo "main has moved on since $MAIN: GitHub joins the pull request with the newest main, and gate.mjs counts no such run. Merge main once more (HANDOVER.md), or make S14b's run here"
echo "merged: $(git rev-parse HEAD)"
