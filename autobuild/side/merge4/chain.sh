#!/usr/bin/env bash
S=/tmp/claude-0/s/794011199913/scratchpad; W=$S/t15i-side-01a; M=$S/merge4; cd $W
f() { bash $M/checks.sh file "${@:2}"; mv $M/l-file.log $M/l-$1.log; sed -i "\$s/^file/$1/" $M/results.txt; }
echo "ON 9874eea6a + e62ebe79c" >> $M/results.txt
bash $M/checks.sh typecheck lint check frozen validate reset
f intake packages/intake tools/seed
bash $M/checks.sh invoicing
f contract packages/permissions/test/contract
echo ASKED END >> $M/results.txt
f t08-jobs packages/server/test/inbox/kpi.test.ts packages/server/test/inbox/meta/kpi.test.ts packages/server/test/assistant-files/attacks.test.ts packages/server/test/totals packages/server/test/jobs
bash $M/checks.sh server2 more
echo CHAIN END >> $M/results.txt
