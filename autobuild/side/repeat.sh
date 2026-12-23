#!/usr/bin/env bash
# Merge point 1 up to the open merge, in the root of a clean checkout. usage: repeat.sh [<commit of T15K>]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
ref=${1:-daeda956e86a63efd081f867cffb5eb1ed3afe67}
git merge --no-ff --no-commit "$ref" || true
git rev-parse -q --verify MERGE_HEAD >/dev/null
git checkout HEAD -- autobuild/plan.json autobuild/state.json autobuild/SPEC.md autobuild/steps
if git cat-file -e HEAD:autobuild/PLAN_REVIEW.md 2>/dev/null; then git checkout HEAD -- autobuild/PLAN_REVIEW.md
else git rm -qf --ignore-unmatch autobuild/PLAN_REVIEW.md; fi
git diff --cached --name-only --diff-filter=A HEAD -- autobuild/steps autobuild/failed | xargs -r git rm -qf --
git diff --name-only --diff-filter=U
python3 "$here/resolve.py"
if git grep -nE '^(<<<<<<< |>>>>>>> )' -- docs packages autobuild ':!*.md'; then echo 'markers left'; exit 1; fi
echo 'open merge: now pnpm install, git add, pnpm contract:record, frozen.mjs, commit'
