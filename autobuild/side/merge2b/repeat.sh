#!/usr/bin/env bash
# Merge point 2b up to the open merge, in the root of a clean checkout. usage: repeat.sh <commit of T15D>
# Merges 1 and 2a, T15IS05b and T15IS02b must be in the tree. Resolves by rule (resolve.py), stops on anything it does not know.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
ref=${1:?usage: repeat.sh <commit of T15D>}
if ! git diff --quiet HEAD -- . ':!.env.test' || ! git diff --cached --quiet; then echo 'the tree is not clean'; exit 1; fi
if git rev-parse -q --verify MERGE_HEAD >/dev/null; then echo 'a merge is open already'; exit 1; fi
git cat-file -e "$ref^{commit}"
if [ "$(git merge-base --all HEAD "$ref" | wc -l)" != 1 ]; then echo "note: several merge bases: $(git merge-base --all HEAD "$ref" | tr '\n' ' ')"; fi
git merge --no-ff --no-commit "$ref" || true
git rev-parse -q --verify MERGE_HEAD >/dev/null
# this track's own run files; the step files and failed patches of the other track go
git checkout HEAD -- autobuild/plan.json autobuild/state.json autobuild/SPEC.md autobuild/steps
if git cat-file -e HEAD:autobuild/PLAN_REVIEW.md 2>/dev/null; then git checkout HEAD -- autobuild/PLAN_REVIEW.md
else git rm -qf --ignore-unmatch autobuild/PLAN_REVIEW.md; fi
comm -23 <(git ls-files -- autobuild/steps autobuild/failed | sort -u) \
  <(git ls-tree -r --name-only HEAD -- autobuild/steps autobuild/failed | sort -u) | xargs -r git rm -qf --
python3 "$here/resolve.py"
if git grep -nE '^(<<<<<<< |>>>>>>> )' -- . ':!pnpm-lock.yaml'; then echo 'markers left'; exit 1; fi
git diff --name-only --diff-filter=U
echo 'open merge: now pnpm install, git add -A, pnpm contract:record (append its lines to docs/DECISIONS.md), frozen.mjs, commit'
