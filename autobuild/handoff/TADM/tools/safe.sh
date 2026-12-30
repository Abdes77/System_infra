#!/bin/bash
# safe.sh <lane> <step>: a copy of the uncommitted work of a lane, reports included
cd /var/tmp/tadm-lanes/$1 && t=$(mktemp) && cp "$(git rev-parse --git-dir)/index" $t && GIT_INDEX_FILE=$t git add -A . && GIT_INDEX_FILE=$t git diff --cached --binary HEAD > /home/user/System_infra/autobuild/handoff/TADM/$2.patch; rm -f $t
