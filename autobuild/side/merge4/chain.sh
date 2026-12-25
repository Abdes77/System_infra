#!/usr/bin/env bash
S=/tmp/claude-0/s/794011199913/scratchpad; W=$S/t15i-side-01a; M=$S/merge4; cd $W
f() { bash $M/checks.sh file "${@:2}"; mv $M/l-file.log $M/l-$1.log; sed -i "\$s/^file/$1/" $M/results.txt; }
echo "WITH T15IS08 (snapshot f6dba419b + e62ebe79c)" >> $M/results.txt
bash $M/checks.sh typecheck lint check frozen reset invoicing
f t08-contract packages/permissions/test/contract packages/server/test/totals packages/server/test/jobs
f t08-jobs packages/server/test/inbox/kpi.test.ts packages/server/test/inbox/meta/kpi.test.ts packages/server/test/assistant-files/attacks.test.ts
bash $M/checks.sh server2 more
echo CHAIN END >> $M/results.txt
