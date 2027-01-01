#!/bin/bash
cd /home/user/System_infra
L=$1; O=.tmp/verify-$L.out; R=autobuild/handoff/TWS1/verify-$L.txt; H=$(git rev-parse HEAD)
P=$(git diff $H -- packages apps tools docs | sha256sum | cut -c1-16)
{ su postgres -c "psql -c 'drop database erp_test'"; pnpm db:setup; pnpm db:migrate; pnpm test apps/client/test/page-data-settings.test.tsx; su postgres -c "psql -d erp_test -c 'vacuum analyze'"; } > .tmp/self-prep.out 2>&1
PREP=$(grep -E "Tests " .tmp/self-prep.out | tail -1)
S=$(date +%s); FROM=$(date -u +%H:%M)
pnpm verify > $O 2>&1; C=$?
N=$(( $(date +%s) - S )); echo "VERIFY EXIT $C" >> $O
Q=$(git diff $H -- packages apps tools docs | sha256sum | cut -c1-16)
{ echo "Full pnpm verify: $L, on commit $H and the working tree, written by a script, $(date -u +%F), $FROM to $(date -u +%H:%M) UTC"
  echo "exit code: $C, seconds: $N"
  echo "code unchanged while it ran: $([ "$P" = "$Q" ] && echo yes || echo NO)"
  echo "erp_test rebuilt before (new); page-data-settings alone before: $PREP"
  grep -E "Test Files|Tests  |^verify: " $O | tail -4
  [ $C -ne 0 ] && { echo "red:"; grep -E "^ FAIL|AssertionError|❯ .*test\.tsx?:[0-9]+|KINB9 p95|error TS|lint/" $O | sort -u | head -60; }
} > $R
git add $R && git commit -q -m "TWS1: result of the full verify $L, saved by a script

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_016RdqYjYvDoenFRKhqWD1aQ" -- $R
for i in 1 2 3 4; do git push && break; sleep $((i*20)); done
cat $R
