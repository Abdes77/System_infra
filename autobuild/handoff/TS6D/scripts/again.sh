#!/bin/bash
# again.sh <name> <shard>: one shard once more
O=/tmp/claude-0/s/170312667654/scratchpad/$1; cd /home/user/System_infra; s=$(date +%s)
node tools/verify.mjs --only test --shard $2/8 > $O/again$2.log 2>&1; c=$?
echo "again-shard$2 exit $c $(( $(date +%s)-s )) s $(sed 's/\x1b\[[0-9;]*m//g' $O/again$2.log | grep -aE '^ +(Test Files|Tests) ' | tr -s ' ' | tr '\n' ' ')" >> $O/parts.txt
