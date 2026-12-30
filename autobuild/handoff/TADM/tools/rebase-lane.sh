#!/bin/bash
# rebase-lane.sh <n> <step>: the uncommitted work of lane n on the main checkout's commit; a copy of it stays in .tmp/<step>.lane.patch
set -euo pipefail
M=/home/user/System_infra; W=/var/tmp/tadm-lanes/$1; P=$M/.tmp/$2.lane.patch
cd $W; git add -A .; git diff --cached --binary HEAD > $P; [ -s $P ]
git stash push -q -m "$2 before the move"; git checkout -q --detach $(git -C $M rev-parse HEAD)
git apply --3way $P 2>&1 | grep -v "Falling back\|cleanly" || true
git reset -q; git status --short
