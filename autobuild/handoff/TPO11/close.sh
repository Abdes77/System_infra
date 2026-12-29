#!/bin/bash
# close.sh <closed step>: keeps the line of its run, then runs the gate of the step that was built meanwhile
set -euo pipefail
cd /home/user/System_infra
L=$(node autobuild/steps/tpo11-checks.mjs closed "$1" | grep "^$1: commit") 
echo "$L"; echo "$L" >> autobuild/handoff/TPO11/runs.md
T='Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Mqro975rDquw39nKztGj6Z'
git add -A; git commit -q -m "TPO11: the closing run of $1

$T"
node autobuild/ab.mjs gate --wait 540 > .tmp/gate.json 2>&1 || true
grep -v '"prompt"' .tmp/gate.json | head -30
if [ -n "$(git status --porcelain)" ]; then git add -A; git commit -q -m "TPO11: state of the build after the gate

$T"; fi
git push -q origin claude/final-build-tpo11-c; git status -sb
node autobuild/ab.mjs next | python3 -I -c "import json,sys;a=json.load(sys.stdin);print(a['action'],a.get('id'),a.get('agent',{}).get('model'),a.get('agent',{}).get('effort'));print(a.get('agent',{}).get('prompt'))"
