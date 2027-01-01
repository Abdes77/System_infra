#!/bin/bash
# Cancels the unfinished runs of this track's own branch, nobody else's; forces one that stays open 40 s after it.
R=repos/Abdes77/System_infra/actions/runs; B=claude/final-build-timpc-f
open() { gh api "$R?branch=$B&per_page=20" --jq '.workflow_runs[]|select(.status!="completed" and .head_branch=="claude/final-build-timpc-f")|.id'; }
ids=$(open); [ -z "$ids" ] && exit 0
for id in $ids; do gh api -X POST $R/$id/cancel --silent && echo "cancelled own run $id"; done
sleep 40
for id in $(open); do gh api -X POST $R/$id/force-cancel --silent && echo "forced own run $id"; done
