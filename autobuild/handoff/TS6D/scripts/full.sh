#!/bin/bash
# full.sh <name>: the full verify in parts: static parts beside the eight test shards, which run in turn
S=/tmp/claude-0/s/170312667654/scratchpad; cd /home/user/System_infra; O=$S/$1; mkdir -p $O; T0=$(date +%s)
git rev-parse HEAD > $O/parts.txt
one() { n=$1; shift; s=$(date +%s); node tools/verify.mjs "$@" > $O/$n.log 2>&1; c=$?
 echo "$n exit $c $(( $(date +%s)-s )) s $(sed 's/\x1b\[[0-9;]*m//g' $O/$n.log | grep -aE '^ +(Test Files|Tests) ' | tr -s ' ' | tr '\n' ' ')" >> $O/parts.txt; }
( one typecheck --only typecheck; one lint --only lint; one check --only check ) &
for i in 1 2 3 4 5 6 7 8; do one shard$i --only test --shard $i/8; done
wait; echo "ALL-ENDED $(( $(date +%s)-T0 )) s" >> $O/parts.txt
