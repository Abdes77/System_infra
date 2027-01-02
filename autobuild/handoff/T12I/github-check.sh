#!/bin/bash
# In a gate: is there a whole green run of GitHub (board orders 675, 1263, 1454, 1574)?
#   github-check.sh <step>           on the code that is here now
#   github-check.sh --closed <step>  on the commit that closed that step ("<step>: review")
# Reads github-<step>.txt beside this file, two words: <run id> <commit>. The run must have ended green on
# that commit; between it and the code asked about only reports and run files may differ.
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
cd "$(git -C "$HERE" rev-parse --show-toplevel)"
CLOSED=; if [ "${1:-}" = --closed ]; then CLOSED=1; shift; fi
L=${1:-}; [[ $L =~ ^[A-Za-z0-9]+$ ]] || { echo "usage: github-check.sh [--closed] <step>" >&2; exit 2; }
[ -f "$HERE/github-$L.txt" ] || { echo "no github-$L.txt: the whole run of $L is owed" >&2; exit 1; }
read -r RUN SHA < "$HERE/github-$L.txt" || true
[[ $RUN =~ ^[0-9]+$ && $SHA =~ ^[0-9a-f]{40}$ ]] || { echo "github-$L.txt: no run and commit" >&2; exit 1; }
GOT=$(gh api "repos/{owner}/{repo}/actions/runs/$RUN" --jq '[.head_sha, .status, (.conclusion // "none"), .path] | @tsv')
[ "$GOT" = "$SHA"$'\tcompleted\tsuccess\t.github/workflows/ci.yml' ] || { echo "run $RUN is not a whole green run on $SHA: $GOT" >&2; exit 1; }
git merge-base --is-ancestor "$SHA" HEAD || { echo "$SHA is not in this branch" >&2; exit 1; }
if [ -n "$CLOSED" ]; then
  END=$(git log --first-parent --format='%H %s' HEAD | awk -v s="$L: review" '{ h = $1; sub(/^[^ ]+ /, ""); if ($0 == s) { print h; exit } }')
  [ -n "$END" ] || { echo "no commit '$L: review': the step is not closed" >&2; exit 1; }
  LEFT=$(git diff --name-only "$SHA" "$END")
else
  LEFT=$(git diff --name-only "$SHA"; git ls-files --others --exclude-standard)
fi
LEFT=$(grep -vE '^autobuild/(reports/|steps/|handoff/T12I/|state\.json$|plan\.json$)' <<< "$LEFT" || true)
[ -z "$LEFT" ] || { echo "not in the green run:" >&2; echo "$LEFT" >&2; exit 1; }
echo "ok: run $RUN is green on $SHA, and only reports differ"
