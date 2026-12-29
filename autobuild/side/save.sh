#!/bin/bash
# save.sh: pushes the uncommitted work of the running step as a patch, without touching the step itself.
# Commits autobuild/side and autobuild/handoff/T15I, nothing else.
cd "$(git rev-parse --show-toplevel)" || exit 1
D=autobuild/side; B=claude/final-build-t15i-f-a
rm -f $D/wip-*.patch
id=$(node -p 'JSON.parse(require("fs").readFileSync("autobuild/state.json")).current?.id||"none"')
X=(. ':!autobuild/side' ':!autobuild/handoff/T15I' ':!autobuild/state.json')
T=$(mktemp); cp "$(git rev-parse --git-path index)" "$T"
GIT_INDEX_FILE=$T git add -A -- "${X[@]}"
GIT_INDEX_FILE=$T git diff --cached --binary HEAD -- "${X[@]}" > $D/wip-$id.patch; rm -f "$T"
[ -s $D/wip-$id.patch ] || rm -f $D/wip-$id.patch
git add -A $D autobuild/handoff/T15I
git diff --cached --quiet -- $D autobuild/handoff/T15I && { echo "nothing new"; exit 0; }
git commit -q --only -m "T15I: hand-over and side work saved

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_016VpDmkZGRnev3nM9EGQeC9" -- $D autobuild/handoff/T15I && git push -q origin HEAD:$B && git log -1 --format='PUSHED %h'
