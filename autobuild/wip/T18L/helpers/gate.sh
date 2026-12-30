#!/bin/bash
# gate.sh <step>: build gate of a group step from the final stack, then its review gate with the shared run's proof
set -e; s=$1; P=/home/user/pg2; cd /home/user/System_infra
C=$(git -C /home/user/wt-int log $(cat $P/group-top7) -9 --format=%H --grep="^stack: $s\$")
node autobuild/ab.mjs status | grep "Current: $s build"
$P/apply.sh $s $C > $P/apply-$s.txt 2>&1; rm -f autobuild/reports/$s.review.md
grep -l "^<<<<<<<\|^>>>>>>>" docs/*.md docs/contracts/*.md && exit 9
$P/done.sh $s $P/$s.keep.md "$(cat $P/$s.txt)"
for f in $(git diff --name-only $C~1 $C | grep -v "^autobuild/"); do cmp -s $f <(git show $C:$f) || { echo "DIFF $f"; exit 9; }; done
node autobuild/ab.mjs gate --wait 3400 > $P/gate-$s.txt 2>&1 || true; head -c 700 $P/gate-$s.txt; echo; git log --oneline -1
