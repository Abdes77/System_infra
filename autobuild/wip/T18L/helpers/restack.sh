#!/bin/bash
# restack.sh <base> <top of the old stack>: the steps' commits again on the new base, in this worktree (cwd)
P=/home/user/pg2; O=$2; [ "$1" = - ] || git checkout -q -f --detach $1
sc(){ git log $O --format=%H --grep="^stack: $1\$" | head -1; }
pick(){ git diff --binary $1~1 $1 -- . ':!docs/DECISIONS.md' ':!tools/contract-frozen.json' > $P/pick.patch; [ -s $P/pick.patch ] && git apply --3way --index $P/pick.patch 2>&1 | grep -iE "conflict|error"; $P/dec.sh $1 | grep -v "No valid"; }
IFS="|"; for s in ${STEPS:-T18LS08b|T18LS14|T18LS15|T18LS18|T18LS20|T18LS21|T18LS21 links|T18LS26}; do unset IFS; pick $(sc "$s"); U=$(git diff --name-only --diff-filter=U); [ -n "$U" ] && { echo "CONFLICT at $s: $U"; exit 1; }; git commit -q --no-verify -m "stack: $s"; done
