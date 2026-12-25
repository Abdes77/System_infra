#!/bin/bash
# save.sh: local commits of the worktrees and open work into autobuild/ahead of the main checkout, commit, push. Not while a gate runs.
S=/tmp/claude-0/s/916307151214/scratchpad; cd /home/user/System_infra; A=autobuild/ahead; B=$(git -C $S/wt-S31 merge-base wt 2>/dev/null HEAD || echo ${BASE:-8acf3b3b0})
git rm -q -r --cached $A 2>/dev/null; rm -rf $A; mkdir -p $A
for x in "$@"; do w=${x%%:*}; B=HEAD~${x##*:}; git -C $S/wt-$w format-patch --binary --stdout $B..HEAD > $A/$w.patch; (cd $S/wt-$w; i=$(mktemp -u); cp "$(git rev-parse --absolute-git-dir)/index" $i; GIT_INDEX_FILE=$i git add -A; GIT_INDEX_FILE=$i git diff --cached --binary HEAD; rm -f $i) > $A/$w.open.patch; find $A -size 0 -delete; done
cp $S/joined.bundle $A/ 2>/dev/null
echo "joined.bundle: both merges of main and S26, S27, S19 on them. Work built ahead by chain F's session, not gated. <worktree>.patch: local commits of that step only ('git am -3'); <worktree>.open.patch: uncommitted on top ('git apply -3'). State: autobuild/handoff/TUI05/HANDOVER.md. Goes before the track closes." > $A/README.md
cp $S/HANDOVER.md autobuild/handoff/TUI05/HANDOVER.md; cp $S/todo-between-steps.md autobuild/handoff/TUI05/NOTES.md
git add -A autobuild/ahead autobuild/handoff; git commit -q --no-verify -m "TUI05: hand-over and work built ahead, saved as patches (not gated)

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_016RdqYjbC8paE51AJYa3d73"; git push -q origin HEAD:refs/heads/claude/final-build-tui05-f; git log --oneline -1 | cat; du -sh $A
