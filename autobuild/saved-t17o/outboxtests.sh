#!/bin/bash
# Tests of the one-statement outbox, alone on the machine, on databases of its own migrations.
W=/tmp/claude-0/s/043233748032/scratchpad/outbox; O=/tmp/claude-0/s/043233748032/scratchpad/ftoutbox; mkdir -p $O; cd $W || exit 1
r(){ n=$1; shift; echo "$(date -u +%T) $n"; "$@" > $O/$n.log 2>&1; echo "exit $?"; grep -aE "Test Files|^ +Tests |^ FAIL " $O/$n.log | sort -u | cut -c1-230 | head -40; }
[ -z "$(git status --porcelain)" ] || { echo "worktree not clean"; exit 1; }
bash /tmp/claude-0/s/043233748032/scratchpad/fresh.sh $W || exit 1; cd $W
r writepath pnpm test packages/db/test/write-path packages/db/test/logs packages/jobs/test
r contract pnpm test:contract packages/db
r logsv2 pnpm test:logs-v2
r server pnpm test packages/server/test/isolation packages/server/test/webhooks packages/workflow
r k1 pnpm kpi:k1 --gate
r k2 pnpm kpi:k2 --gate
git status --short; echo "$(date -u +%T) end"
