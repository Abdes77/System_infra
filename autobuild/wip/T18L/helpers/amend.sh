#!/bin/bash
# amend.sh <step> <python file>: changes the step's stack commit in cwd and puts the later ones on it again
T=$(git rev-parse HEAD); C=$(git log -9 --format=%H --grep="^stack: $1\$"); git checkout -q -f --detach $C && python3 -I $2 && git add -A && git commit -q --no-verify --amend --no-edit && git cherry-pick $C..$T 2>&1 | grep -i "conflict"; git log --oneline -9
