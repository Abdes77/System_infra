#!/bin/bash
# lane-save.sh <n> <step>: the one full pnpm verify of a step, on its own content, in its lane, with the machine to itself
n=$1; s=$2; B=/var/tmp/tadm-lanes
/home/user/System_infra/autobuild/steps/lane.sh full nsenter --net=$B/$n.ns/net --mount=$B/$n.ns/mnt sh -c "cd $B/$n && pnpm install --frozen-lockfile --prefer-offline >/dev/null && autobuild/steps/rebuild.sh && node autobuild/steps/tadm-checks.mjs save $s --report"
