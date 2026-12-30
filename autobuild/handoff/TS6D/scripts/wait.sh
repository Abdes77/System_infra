#!/bin/bash
# wait.sh <name>: ends when the run ends, is red, or is gone
O=/tmp/claude-0/s/170312667654/scratchpad/$1/parts.txt; sleep 5
until grep -qE 'ALL-ENDED|exit [1-9]' $O || ! pgrep -f "full.sh $1\$" >/dev/null; do sleep 15; done; date -u; cat $O
