#!/bin/bash
# m6.sh: the checks of the merge in lane 4 before its full run
cd /home/user/System_infra; L=autobuild/steps/lane.sh
$L run 4 autobuild/steps/rebuild.sh 2>&1 | tail -1
$L run 4 /home/user/System_infra/.tmp/scans.sh
for p in typecheck lint check; do $L run 4 node tools/verify.mjs --only $p > .tmp/m6-$p.log 2>&1; echo "$p $?"; done; date -u +%H:%M
