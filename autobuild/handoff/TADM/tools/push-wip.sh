#!/bin/bash
# push-wip.sh "<message>": commits and pushes the hand-over folder alone
cd /home/user/System_infra; git add autobuild/handoff && git commit -q -m "$1

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Mqro95ZhURtHqgm8rmfFqK" -- autobuild/handoff && git push -q origin HEAD:claude/final-build-tadm-e-c; git log -1 --format='%h %s'
