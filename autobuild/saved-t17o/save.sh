#!/bin/bash
# Saves the clone's line and the preparation line as bundles on the building line, and pushes.
set -e
cd /home/user/System_infra; D=autobuild/saved-t17o; mkdir -p $D
git fetch -q /home/user/t17o-gate +claude/final-build-t17o:refs/scratch/gate
git fetch -q /home/user/t17o-s03 +HEAD:refs/scratch/prep
git update-ref refs/heads/t17o-closing-line refs/scratch/gate; git update-ref refs/heads/t17o-prepared refs/scratch/prep
git bundle create -q $D/closing-line.bundle t17o-closing-line t17o-prepared --not origin/main origin/claude/final-build-t17o origin/claude/final-build-t15i-f-a
git bundle verify -q $D/closing-line.bundle
cp /home/user/t17o-gate/autobuild/state.json $D/state.json; cp /home/user/t17o-gate/autobuild/logs/guard.json $D/guard.json 2>/dev/null || true
git -C /home/user/t17o-s03 diff HEAD --binary > $D/prepared-uncommitted.patch
{ echo "Saved $(date -u '+%Y-%m-%d %H:%M') UTC"; git log -1 --format='closing line %H %s' refs/scratch/gate; git log -1 --format='prepared line %H %s' refs/scratch/prep; } > $D/README.txt
ls -la $D
cat >> $D/README.txt <<'R'

The closed steps T17OS02, T17OS03 and later live in a local clone only (see autobuild/HANDOVER_T17O.md). To bring them back:
  git fetch origin main claude/final-build-t17o claude/final-build-t15i-f-a
  git fetch autobuild/saved-t17o/closing-line.bundle 't17o-*:refs/heads/t17o-*'
Then clone the repository to /home/user/t17o-gate, make branch claude/final-build-t17o there from t17o-closing-line, put state.json
to autobuild/state.json and guard.json to autobuild/logs/guard.json, fetch main into refs/remotes/origin/main.
prepared-uncommitted.patch belongs on t17o-prepared (git apply). Never push the clone by hand.
R
git add $D; git commit -q -m "T17O: closed steps and the prepared line saved [skip ci]" -m $'Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>\nClaude-Session: https://claude.ai/code/session_01Mqro954xaXdSgQhhWey1LC' -- $D; git push -q origin claude/final-build-t17o; echo "push $? $(git log --oneline -1)"
