#!/bin/bash
# save.sh <built step> <step whose run goes on>
cd /home/user/System_infra; git add -A; git commit -q -m "$1: work of the builder saved, not gated: waits for the full verify of $2

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Mqro975rDquw39nKztGj6Z"; git push -q origin claude/final-build-tpo11-c; git status -sb
date -u; grep -aE '^ +× |^TPO11-' .tmp/prove/$2.log | cut -c1-160
