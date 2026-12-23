#!/usr/bin/env bash
# Merge point 2a up to the open merge, in the root of a clean checkout. usage: repeat.sh [<commit of T15D>]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
ref=${1:-3b1fec3e13acd47908c41035ef7733df23c4ce55}
if ! git diff --quiet HEAD -- . ':!.env.test' || ! git diff --cached --quiet; then echo 'the tree is not clean'; exit 1; fi
if git rev-parse -q --verify MERGE_HEAD >/dev/null; then echo 'a merge is open already'; exit 1; fi
git cat-file -e "$ref^{commit}"
git merge --no-ff --no-commit "$ref" || true
git rev-parse -q --verify MERGE_HEAD >/dev/null
git checkout HEAD -- autobuild/plan.json autobuild/state.json autobuild/SPEC.md autobuild/steps
if git cat-file -e HEAD:autobuild/PLAN_REVIEW.md 2>/dev/null; then git checkout HEAD -- autobuild/PLAN_REVIEW.md
else git rm -qf --ignore-unmatch autobuild/PLAN_REVIEW.md; fi
git diff --cached --name-only --diff-filter=A HEAD -- autobuild/steps autobuild/failed | xargs -r git rm -qf --
for f in autobuild/kpi.json docs/acceptance/suites.json; do   # NEEDS.md: theirs, only when they conflict
  if [ -n "$(git ls-files -u -- "$f")" ]; then git checkout --theirs -- "$f" && git add -- "$f"; echo "theirs $f"; fi
done
git diff --name-only --diff-filter=U
python3 "$here/resolve.py"
if git grep -nE '^(<<<<<<< |>>>>>>> )' -- docs packages tools autobuild; then echo 'markers left'; exit 1; fi
echo 'open merge: now pnpm install, git add, pnpm contract:record (append its line to docs/DECISIONS.md), frozen.mjs, commit'
