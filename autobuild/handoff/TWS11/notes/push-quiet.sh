#!/bin/bash
# Pushes the branch and cancels the run this push starts on our own draft 293 (order 1031: the lane first).
cd /home/user/System_infra; git push 2>&1 | tail -1; h=$(git rev-parse HEAD); n=0
for i in $(seq 1 12); do sleep 5; for id in $(gh api "repos/abdes77/system_infra/actions/runs?head_sha=$h&per_page=20" --jq '.workflow_runs[]|select(.head_branch=="claude/final-build-tws11" and .status!="completed")|.id'); do gh api -X POST repos/abdes77/system_infra/actions/runs/$id/cancel >/dev/null && echo "cancelled $id" && n=1; done; [ $n = 1 ] && break; done
