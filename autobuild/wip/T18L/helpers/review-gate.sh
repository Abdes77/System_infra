#!/bin/bash
# review-gate.sh <step>: the kept review report unchanged, plus the line of the shared run; then the review gate
s=$1; P=/home/user/pg2; cd /home/user/System_infra; V=/home/user/wt-verify/.tmp
node autobuild/ab.mjs status | grep "Current: $s review" || exit 9
E=$(tail -1 $(ls -t $V/T18L-group-verify-*.log | head -1)); [[ $E =~ ^exit\ 0\ in\ ([0-9]+)\ s,\ run\ ([0-9a-f]+), ]] || { echo NOT GREEN; exit 9; }
mkdir -p .tmp; cp $V/$s-review-verify.json $V/T18L-group-verify-${BASH_REMATCH[2]}.log .tmp/ || exit 9
{ cat $P/$s.review.keep.md; printf '\nVerify: exit 0 in %s s, run %s\n' ${BASH_REMATCH[1]} ${BASH_REMATCH[2]}; } > autobuild/reports/$s.review.md
node autobuild/steps/t18l-checks.mjs verified $s || exit 9
node autobuild/ab.mjs gate --wait 3400 > $P/rgate-$s.txt 2>&1; head -c 700 $P/rgate-$s.txt; echo; git log --oneline -1
