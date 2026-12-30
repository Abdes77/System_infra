#!/bin/bash
# lint and check, then the one full run of lane 1 for TADMS25b
cd /home/user/System_infra; L=autobuild/steps/lane.sh
for p in lint check; do $L run 1 node tools/verify.mjs --only $p > .tmp/g-$p.log 2>&1 || { echo "$p red"; exit 1; }; done; echo "lint, check ok"; date -u +%H:%M
.tmp/lane-save.sh 1 TADMS25b > .tmp/full25b.log 2>&1; echo "full exit $?"; tail -5 .tmp/full25b.log | cut -c1-400
