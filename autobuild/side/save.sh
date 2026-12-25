#!/bin/bash
# save.sh: pushes what exists only on this machine, without touching the step in work: side work, notes, and the
# uncommitted work of the running step as a patch. Commits autobuild/side and autobuild/handoff/T15I, nothing else.
S=/tmp/claude-0/s/794011199913/scratchpad; cd /home/user/System_infra || exit 1
D=autobuild/side; mkdir -p $D/merge3 $D/merge4
cp $S/t15i-side-T15IS{06,07,08,09,10,12,13,15}.patch $S/side-*.lines $S/side-*.handback.md $S/gate.sh $S/save.sh $S/reset-db.sh $S/side-tools/port.cjs $D/
cp $S/merge4/{repeat.sh,resolve.py,after.py,proof.py,proof2.py,try.sh,upgrade.sh,patches.sh,checks.sh,handback.md,review.md,results.txt,residual.txt,patch-index} $S/merge4/*.patch $D/merge4/ 2>/dev/null
[ -d $S/merge4/resolved ] && { rm -rf $D/merge4/resolved; cp -r $S/merge4/resolved $D/merge4/; }
rm -f $D/wip-*.patch
id=$(node -p 'JSON.parse(require("fs").readFileSync("autobuild/state.json")).current?.id||"none"')
T=$(mktemp); cp "$(git rev-parse --git-path index)" $T
GIT_INDEX_FILE=$T git add -A -- . ':!autobuild/side' ':!autobuild/handoff/T15I' ':!autobuild/state.json'
GIT_INDEX_FILE=$T git diff --cached --binary HEAD -- . ':!autobuild/side' ':!autobuild/handoff/T15I' ':!autobuild/state.json' > $D/wip-$id.patch; rm -f $T
[ -s $D/wip-$id.patch ] || rm -f $D/wip-$id.patch
git add -A $D autobuild/handoff/T15I
git diff --cached --quiet -- $D autobuild/handoff/T15I && { echo "nothing new"; exit 0; }
git commit -q --only -m "T15I: hand-over and side work saved

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Mqro98Md2TF28HbUgSMA4t" -- $D autobuild/handoff/T15I && git push -q origin claude/final-build-t15i && git log -1 --format='PUSHED %h' && git diff HEAD~1 HEAD --stat | tail -1
