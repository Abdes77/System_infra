#!/usr/bin/env bash
# every check in turn, each in the lock of t15i-checks; usage: checks.sh <name>... ; logs l-<name>.log, results results.txt
S=/tmp/claude-0/s/794011199913/scratchpad; W=$S/t15i-side-01a; cd "$W" || exit 9
export SIDE_PORT=5436; . $S/side-tools/env.sh
r() { n=$1; shift; s=$(date +%s); node $W/autobuild/steps/t15i-checks.mjs side "$@" > $S/merge4/l-$n.log 2>&1; c=$?; echo "$n exit $c $(( $(date +%s)-s ))s (with waiting) | $(grep -aE '^ *(Test Files|Tests) ' $S/merge4/l-$n.log | tr -s ' ' | tr '\n' ';')" | tee -a $S/merge4/results.txt; }
for n in "$@"; do case $n in
 typecheck) r typecheck pnpm typecheck;;
 lint) r lint pnpm lint;;
 check) r check pnpm check;;
 reset) r reset bash $S/reset-db.sh $W 5436;;
 upgrade) r upgrade bash $S/merge4/upgrade.sh;;
 db) r db pnpm test packages/db;;
 permissions) r permissions pnpm test packages/permissions;;
 records) r records pnpm test packages/records;;
 server1) r server1 pnpm test packages/server/test/invoicing packages/server/test/billing packages/server/test/crm-template packages/server/test/finance;;
 server2) r server2 pnpm test packages/server/test/isolation;;
 config) r config pnpm test packages/api-contract packages/config packages/country-packs packages/tax packages/intake;;
 restore) r restore pnpm test packages/server-admin/test/restore packages/server-admin/test/crm-upgrade packages/server-admin/test/fleet;;
 tools) r tools pnpm test tools;;
 frozen) r frozen node tools/checks/frozen.mjs;;
 validate) r validate node autobuild/ab.mjs validate;;
 invoicing) r invoicing pnpm test packages/server/test/invoicing packages/server/test/finance packages/server/test/crm-template packages/server/test/crm-invoice-reach packages/country-packs packages/tax;;
 file) shift; r file pnpm test "$@"; exit;;
 more) r more pnpm test packages/server/test/packs packages/server/test/money packages/server/test/procedures/audit packages/server/test/permissions packages/server/test/request-path packages/server/test/record-jobs packages/server/test/webhooks packages/server/test/api-keys packages/server/test/intake;;
esac; done
