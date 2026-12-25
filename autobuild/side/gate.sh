#!/bin/bash
# gate.sh [side step to bring in when it is issued as a build]
S=/tmp/claude-0/s/794011199913/scratchpad; cd /home/user/System_infra || exit 1
node autobuild/ab.mjs gate --wait 540 > .tmp/gate.json; node -e '
const g=JSON.parse(require("fs").readFileSync(".tmp/gate.json"));const n=g.next;
console.log(JSON.stringify({...g,next:n&&{action:n.action,id:n.id,attempt:n.attempt,type:n.agent?.subagent_type,model:n.agent?.model,effort:n.agent?.effort,prompt:n.agent?.prompt,failure:n.failure,read:n.read}},null,1));
require("fs").writeFileSync(".tmp/next.txt",n?`${n.action} ${n.id} ${n.attempt||""}`:"")'
case "$(cat .tmp/next.txt)" in build*|review*) $S/reset-db.sh /home/user/System_infra 5432;; esac
if [ -n "$1" ] && [ "$(cat .tmp/next.txt)" = "build $1 1" ]; then
  o=$(git status --porcelain | grep -v autobuild/state.json); [ -n "$o" ] && { echo "NOT CLEAN: $o"; exit 1; }
  # keep what side agents wrote safe on the branch (order 35)
  mkdir -p autobuild/side && rm -rf autobuild/side/* && cp $S/t15i-side-T15IS{06,07,08,09,10,12,13,15}.patch $S/side-*.lines $S/side-*.handback.md $S/gate.sh $S/save.sh $S/reset-db.sh $S/side-tools/port.cjs autobuild/side/ 2>/dev/null; [ -d $S/merge4 ] && { mkdir -p autobuild/side/merge4; cp $S/merge4/*.{sh,py,md,txt,patch} autobuild/side/merge4/ 2>/dev/null; }; sed "s,$S/side-tools/,\$(git rev-parse --show-toplevel)/autobuild/side/," $S/side-tools/env.sh > autobuild/side/env.sh
  mkdir -p autobuild/side/merge3; cp $S/merge3/{repeat.sh,resolve.py,after.py,proof.py,handback.md} autobuild/side/merge3/
  git add autobuild/side && { git diff --cached --quiet || git commit -qm "T15I: work of side agents waiting for its turn (removed at closing)

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Mqro98Md2TF28HbUgSMA4t"; } && git push -q origin claude/final-build-t15i && echo PUSHED
  git apply --index --3way $S/t15i-side-$1.patch && git reset -q && cat $S/side-$1.lines >> docs/DECISIONS.md && echo "APPLIED $1" && git status --short
fi
