#!/bin/bash
# After T17OS04's review gate: save, then the one whole run of the stack, then save its result. No model work.
S=/tmp/claude-0/s/043233748032/scratchpad; R=/home/user/System_infra; W=/home/user/t17o-s03; H=$R/autobuild/HANDOVER_T17O.md
exec 9>$S/tests.lock; flock 9
note(){ echo "$1" >> $H; git -C $R commit -q -m "T17O: hand-over, results of the runs during the rest [skip ci]" -m $'Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>\nClaude-Session: https://claude.ai/code/session_01Mqro954xaXdSgQhhWey1LC' -- autobuild/HANDOVER_T17O.md; bash $S/save.sh | tail -1; }
G=$(grep -m1 '"result"' /home/user/t17o-gate/.tmp/gate.out | tr -d ' ,'); C=$(git -C /home/user/t17o-gate log -1 --format='%h %s')
note "- $(date -u '+%d %b %H:%M') UTC, written by a script: review gate of T17OS04 ended: $G; closing line at $C."
cd $W; [ -z "$(git status --porcelain)" ] || { note "- The stack's run was not started: its worktree is not clean."; exit 1; }
CI=true pnpm install --frozen-lockfile --prefer-offline > $S/rest-install.log 2>&1 && bash $S/fresh.sh $W > $S/rest-fresh.log 2>&1 && [ "$(grep -c 'migrate: ok' $S/rest-fresh.log)" = 2 ] || { note "- The stack's run was not started: installing or the fresh databases failed."; exit 1; }
cd $W; rm -f .tmp/T17OS17-verify.log; node autobuild/steps/t17o-checks.mjs verify T17OS17 || { note "- The stack's run did not start."; exit 1; }
L=$W/.tmp/T17OS17-verify.log; until tail -n1 $L | grep -qE '^exit [0-9]+ in'; do sleep 30; done
mkdir -p $R/autobuild/saved-t17o
{ echo "EXCERPT of the log of the whole run of the stack $(git rev-parse HEAD); the full log is only on the machine: $L"; head -1 $L; grep -aE '^verify: |Test Files|^ +Tests |KP4 most repeats|K1 seconds' $L | cut -c1-200 | sort -u; echo "--- failures"; grep -aE '^ *(❯ \||× |FAIL )|AssertionError|^Error:' $L | cut -c1-260 | sort -u | head -150; tail -1 $L; } > $R/autobuild/saved-t17o/stack-run.txt
git -C $R add autobuild/saved-t17o/stack-run.txt
note "- $(date -u '+%d %b %H:%M') UTC, written by a script: whole run of the stack ($(git rev-parse --short HEAD)) ended: $(tail -1 $L); excerpt in autobuild/saved-t17o/stack-run.txt."
tail -1 $L
