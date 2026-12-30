#!/bin/bash
# apply.sh <step> [commit]: the stack's commit of the step onto the main tree (working tree, review report kept aside)
cd /home/user/System_infra; s=$1; c=${2:-$(git -C /home/user/wt-int log --format=%H --grep="^stack: $s\$" | head -1)}
git diff --binary $c~1 $c | git apply --3way --index || exit 1
git reset -q
[ -e autobuild/reports/$s.review.md ] && cp autobuild/reports/$s.review.md /home/user/pg2/$s.review.keep.md
git status --short
