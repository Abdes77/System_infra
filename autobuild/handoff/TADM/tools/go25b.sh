#!/bin/bash
cd /home/user/System_infra; L=autobuild/steps/lane.sh
$L run 1 autobuild/steps/rebuild.sh 2>&1 | tail -1
r=$($L run 1 /home/user/System_infra/.tmp/scans.sh); echo "$r"; echo "$r" | grep -q "^exit 0" || exit 1
for p in lint check; do $L run 1 node tools/verify.mjs --only $p > .tmp/g-$p.log 2>&1 || { echo "$p red"; exit 1; }; done; echo "lint, check ok"; date -u +%H:%M
.tmp/lane-save.sh 1 TADMS25b > .tmp/full25b.log 2>&1; echo "full exit $?"; tail -5 .tmp/full25b.log | cut -c1-400
