#!/bin/bash
# all checks of the step; two at once
cd /var/tmp/tadm-lanes/1; T=packages/server/test/advertising/managed; S=packages/server/src/advertising/managed
pnpm exec biome check --write $S/deposit-store.ts $T/deposit-store.test.ts > .tmp/c-biome.log 2>&1; echo "biome $?" > .tmp/c-exit
(node autobuild/steps/tadm-checks.mjs tests $T/deposit-store.test.ts > .tmp/c-store.log 2>&1; echo "store $?" >> .tmp/c-exit) &
(node tools/verify.mjs --only typecheck > .tmp/c-type.log 2>&1; echo "typecheck $?" >> .tmp/c-exit) &
wait
(node autobuild/steps/tadm-checks.mjs tests $T > .tmp/c-folder.log 2>&1; echo "folder $?" >> .tmp/c-exit) &
(node tools/verify.mjs --only lint > .tmp/c-lint.log 2>&1; echo "lint $?" >> .tmp/c-exit
 node tools/verify.mjs --only check > .tmp/c-check.log 2>&1; echo "check $?" >> .tmp/c-exit) &
wait
for c in "needs tadh" apart contract; do node autobuild/steps/tadm-checks.mjs $c >> .tmp/c-plan.log 2>&1; echo "$c $?" >> .tmp/c-exit; done
echo end >> .tmp/c-exit
