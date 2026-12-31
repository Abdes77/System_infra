#!/bin/bash
cd /home/user/System_infra || exit 1

bash .tmp/session/fresh-db.sh || exit 9
q() { su postgres -c "psql -d erp_test -At -c \"$1\""; }
q "vacuum analyze"
sums() { git ls-files -m -c packages/knowledge packages/server/src/knowledge packages/server/test/knowledge | sort -u | xargs sha256sum | sha256sum; }
echo "commit $(git rev-parse --short HEAD) cpus $(nproc) tenants before: $(q 'select count(*) from platform.tenants')"; sums
s=$(date +%s); date -u
pnpm verify > .tmp/${STEP:-step}-verify.log 2>&1; x=$?
echo "Verify: exit $x in $(( $(date +%s) - s )) s"; date -u
echo "tenants after: $(q 'select count(*) from platform.tenants')"; sums
grep -nE "^verify:|^ FAIL|      Tests|Test Files" .tmp/${STEP:-step}-verify.log | tail -20
exit $x
