#!/bin/bash
# First tests of the stack, after T17OS04's gate: the in-between matrix at T17OS14's commit, then all at the top.
W=/home/user/t17o-s03; O=/tmp/claude-0/s/043233748032/scratchpad/ftstack; mkdir -p $O; cd $W || exit 1
r(){ n=$1; shift; echo "$(date -u +%T) $n"; "$@" > $O/$n.log 2>&1; echo "exit $?"; grep -aE "Test Files|^ +Tests |^ FAIL |KP4 most repeats" $O/$n.log | sort -u | cut -c1-230 | head -40; }
[ -z "$(git status --porcelain)" ] || { echo "worktree not clean"; exit 1; }
CI=true pnpm install --frozen-lockfile --prefer-offline 2>&1 | tail -1
bash /tmp/claude-0/s/043233748032/scratchpad/fresh.sh $W || exit 1
cd $W; TOP=$(git rev-parse t17o-stack); S14=$(git log --format=%H --grep='^T17OS14: ' -1 t17o-stack)
git checkout -q --detach $S14 && r at14 pnpm test packages/permissions/test/matrix/part-17; git checkout -q t17o-stack
[ "$(git rev-parse HEAD)" = "$TOP" ] || exit 1
r purchasing pnpm test packages/server/test/purchasing packages/purchasing packages/stock packages/blocks/test/purchasing packages/runtime
r isolation pnpm test packages/server/test/isolation
r permissions pnpm test packages/permissions
r contract pnpm test:contract packages/permissions
r rest pnpm test packages/server/test/billing-stage/matrix.test.ts packages/server/test/jobs packages/server/test/crm-template.test.ts packages/server/test/assistant packages/api-contract/ packages/config/test packages/db/test packages/server-admin/test packages/i18n tools/checks/test
echo "$(date -u +%T) end"
