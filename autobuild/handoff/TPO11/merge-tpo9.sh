#!/bin/bash
# usage: merge.sh <their commit>; in a clean tree. Leaves the merge staged, not committed.
set -euo pipefail
T=$1
H=$(git rev-parse HEAD)
git -c merge.directoryRenames=false merge -X no-renames --no-ff --no-commit "$T" >/dev/null 2>&1 || true
git rev-parse -q --verify MERGE_HEAD >/dev/null
# autobuild: theirs, plus this track's run files as they are in HEAD
git rm -rqf --cached autobuild; rm -rf autobuild/archive/TPO9 autobuild/steps autobuild/reports autobuild/handoff autobuild/specs
git checkout "$T" -- autobuild
git ls-tree -r --name-only "$H" autobuild | grep -E '^autobuild/((plan|state)\.json|SPEC\.md|PLAN_REVIEW\.md|(steps|reports|handoff)/(TPO11|tpo11).*|specs/TPO11/.*)$' | xargs -d '\n' git checkout "$H" --
# the shared lists: theirs with our lines
git checkout "$T" -- pnpm-workspace.yaml pnpm-lock.yaml tools/checks/pins.mjs tools/checks/layout.mjs docs/DECISIONS.md
python3 - <<'P'
import subprocess,os
p='tools/checks/layout.mjs'; s=open(p).read()
for a,b in (("    'ledger',\n","    'linkedin-restli',\n"),("    'posts',\n","    'posts-wire-linkedin',\n")):
    assert s.count(a)==1,(a,s.count(a)); assert b not in s; s=s.replace(a,a+b)
open(p,'w').write(s)
o=subprocess.check_output(['git','show','HEAD:docs/DECISIONS.md'],text=True)
i=o.index('### Final build, track TPO11'); p='docs/DECISIONS.md'; t=open(p).read()
assert 'track TPO11' not in t; open(p,'w').write(t.rstrip('\n')+'\n\n'+o[i:])
P
git add -A tools/checks/layout.mjs docs/DECISIONS.md
echo "unmerged:"; git diff --name-only --diff-filter=U
echo "markers:"; git grep -nE '^(<<<<<<<|>>>>>>>) ' -- . ':!autobuild/archive' | head || true
echo "differs from theirs outside autobuild:"; git diff --cached --stat "$T" -- . ':!autobuild' | cat
echo "autobuild, not in theirs:"; git diff --cached --name-status "$T" -- autobuild | cat
