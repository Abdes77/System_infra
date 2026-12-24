#!/usr/bin/env bash
# Merge point 3 of T15I up to the open merge, in the root of a clean checkout. usage: repeat.sh <commit of T15D> [--no-install]
# T15IS01b must be in the tree. Resolves by rule (resolve.py), stops on anything it does not know. Commits nothing.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
ref=${1:?usage: repeat.sh <commit of T15D> [--no-install]}
if ! git diff --quiet HEAD -- . ':!.env.test' || ! git diff --cached --quiet; then echo 'the tree is not clean'; exit 1; fi
if git rev-parse -q --verify MERGE_HEAD >/dev/null; then echo 'a merge is open already'; exit 1; fi
git cat-file -e "$ref^{commit}"
if [ "$(git merge-base --all HEAD "$ref" | wc -l)" != 1 ]; then echo "several merge bases: look first"; exit 1; fi
git -c merge.conflictStyle=merge merge --no-ff --no-commit "$ref" || true
git rev-parse -q --verify MERGE_HEAD >/dev/null
# this track's own run files stay ours, whether they conflicted or not
git checkout HEAD -- autobuild/plan.json autobuild/state.json autobuild/SPEC.md autobuild/PLAN_REVIEW.md
# T15D's steps and its check script: T15D's side, where the merge brings one; every other step file is ours
for f in $(git diff --name-only --diff-filter=U -- autobuild/steps); do
  case $f in autobuild/steps/T15D*|autobuild/steps/t15d-*) git checkout --theirs -- "$f"; git add -- "$f";; *) echo "unknown: $f"; exit 1;; esac
done
python3 "$here/resolve.py"
if git grep -nE '^(<<<<<<< |>>>>>>> |\|\|\|\|\|\|\| )' -- .; then echo 'markers left'; exit 1; fi
if [ -f "$here/after.py" ]; then python3 "$here/after.py"; fi       # what git does not show: each with its reason in there
git add -A -- . ':!.env.test'
if [ "${2:-}" = --no-install ]; then echo 'open merge, not installed'; exit 0; fi
pnpm install --no-frozen-lockfile
pnpm install --frozen-lockfile
git add -- pnpm-lock.yaml
# the frozen files both sides changed: the repository's own tool writes the hashes and the merge lines
node tools/contract/record.mjs | tee .tmp/contract-record.log
grep '^- CONTRACT ' .tmp/contract-record.log > .tmp/contract-lines || true
if grep -vE '\| merge of: [0-9a-f]{64}, [0-9a-f]{64}$' .tmp/contract-lines; then echo 'a frozen file changed by more than the merge: write its record by hand'; exit 1; fi
cat .tmp/contract-lines >> docs/DECISIONS.md
git add -- docs/DECISIONS.md tools/contract-frozen.json
node tools/checks/frozen.mjs
echo 'open merge: installed, not committed'
