#!/usr/bin/env bash
S=/tmp/claude-0/s/794011199913/scratchpad; W=$S/t15i-side-01a; M=$S/merge4; cd $W
f() { bash $M/checks.sh file "${@:2}"; mv $M/l-file.log $M/l-$1.log; sed -i "\$s/^file/$1/" $M/results.txt; }
echo "(machine restarted 04:57; same tree b861d6bc)" >> $M/results.txt
f intake-red-alone packages/intake/test/edge.test.ts packages/intake/test/profile-edge.test.ts packages/intake-files/test/xlsx.test.ts
f seed tools/seed
# the tests that name port 5432 in their own text: the same tests with this cluster's port, put back afterwards
P="tools/backup/test tools/db/local-env.test.ts packages/db/test/migrate/identity.test.ts"
git -C $W grep -l 5432 -- $P | xargs sed -i 's/5432/5436/g'
f port $P
git -C $W checkout -- $P
# the command runs in a process without port.cjs: the port goes into the address of the test's own database
sed -i "s#url.pathname = #url.port = '5436'; &#" tools/finder/test/database.ts
f finder tools/finder/test/command.test.ts
git -C $W checkout -- tools/finder/test/database.ts
bash $M/checks.sh more
git -C $W status --short | grep -v '^[AMDR]  ' >> $M/results.txt
echo CHAIN END >> $M/results.txt
