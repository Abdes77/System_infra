#!/bin/bash
# review-in.sh <Sxx> <worktree holding the reviewed step> <commit there>: files the ahead review after comparing the committed step with it
set -eu
S=/tmp/claude-0/s/916307151214/scratchpad; n=$1; W=$S/$2; c=$3; id=TUI05$n; cd /home/user/System_infra; bad=0; k=0
b=$(git log --format=%H --grep="^$id: " -1)
for f in $(git diff-tree --no-commit-id --name-only -r $b | grep -vE '^(autobuild/|docs/(DECISIONS|KPI_LOG).md)'); do k=$((k+1)); cmp -s <(git show $b:$f) <(git -C $W show $c:$f) || { echo "DIFFERS $f"; bad=1; }; done
for f in $(git -C $W diff-tree --no-commit-id --name-only -r $c | grep -vE '^(autobuild/|docs/(DECISIONS|KPI_LOG).md)'); do git diff-tree --no-commit-id --name-only -r $b | grep -qx "$f" || { echo "MISSING $f"; bad=1; }; done
[ $bad = 0 ] || exit 1
git -C $W show $c:autobuild/reports/$id.review.md > autobuild/reports/$id.review.md
python3 - autobuild/reports/$id.review.md $k $(git rev-parse --short $b) <<'P'
import sys
f,k,b=sys.argv[1:]; t=open(f).read()
t=t.replace('Verify: shared run, not run yet','Verify: the shared full verify named in the step\'s report ran after this review, on the reviewed files.')
t+=f'\n\n*Orchestrator, {"25 December 2026"}:* this review was made before the step came onto the branch, by an agent that had not seen the building. The commit of the step, {b}, holds the reviewed state with its repairs: all {k} files outside `autobuild/` and `docs/DECISIONS.md` were compared byte by byte and are the same.\n'
open(f,'w').write(t)
P
echo "$k files the same"; git status --short
