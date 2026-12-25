#!/usr/bin/env bash
# the prepared patches on a private index over the merged tree; the worktree does not change. usage: patches.sh <tree> <nn>...
S=/tmp/claude-0/s/794011199913/scratchpad; W=$S/t15i-side-01a; cd "$W"; tree=$1; shift
export GIT_INDEX_FILE=$S/merge4/patch-index; rm -f $GIT_INDEX_FILE; git -C $W read-tree $tree
for n in "$@"; do echo "== $n"; git -C $W apply --cached --check $S/t15i-side-T15IS$n.patch 2>&1 && echo 'plain: fits'; git -C $W apply --cached --3way $S/t15i-side-T15IS$n.patch 2>&1 | grep -v 'Applied patch.*cleanly'; for f in $(git -C $W diff --name-only --diff-filter=U | sort -u); do echo "CONFLICT $f"; d=$(mktemp -d); for i in 1 2 3; do git -C $W show ":$i:$f" > $d/$i; done; git merge-file -p $d/2 $d/1 $d/3 > $S/merge4/conflict-$n-$(basename $f); done; done
