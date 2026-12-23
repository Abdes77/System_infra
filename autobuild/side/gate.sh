#!/bin/bash
# gate.sh [side step to bring in when it is issued as a build]
S=/tmp/claude-0/s/794011199913/scratchpad; cd /home/user/System_infra || exit 1
node autobuild/ab.mjs gate --wait 540 > .tmp/gate.json; node -e '
const g=JSON.parse(require("fs").readFileSync(".tmp/gate.json"));const n=g.next;
console.log(JSON.stringify({...g,next:n&&{action:n.action,id:n.id,attempt:n.attempt,type:n.agent?.subagent_type,model:n.agent?.model,effort:n.agent?.effort,prompt:n.agent?.prompt,failure:n.failure,read:n.read}},null,1));
require("fs").writeFileSync(".tmp/next.txt",n?`${n.action} ${n.id} ${n.attempt||""}`:"")'
if [ -n "$1" ] && [ "$(cat .tmp/next.txt)" = "build $1 1" ]; then
  o=$(git status --porcelain | grep -v autobuild/state.json); [ -n "$o" ] && { echo "NOT CLEAN: $o"; exit 1; }
  # keep what side agents wrote safe on the branch (order 35)
  mkdir -p autobuild/side && rm -rf autobuild/side/* && cp $S/t15i-side-T15IS*.patch $S/side-*.lines $S/side-*.handback.md $S/gate.sh autobuild/side/ 2>/dev/null; cp $S/side-tools/port.cjs autobuild/side/; sed "s,$S/side-tools/,\$(git rev-parse --show-toplevel)/autobuild/side/," $S/side-tools/env.sh > autobuild/side/env.sh
  cp $S/merge1/repeat.sh $S/merge1/resolve.py $S/plan-corrections-merge1.patch $S/plan-corrections-screens.patch autobuild/side/ 2>/dev/null
  mkdir -p autobuild/side/merge2a; cp $S/merge2a/repeat.sh $S/merge2a/resolve.py autobuild/side/merge2a/ 2>/dev/null
  git add autobuild/side && { git diff --cached --quiet || git commit -qm "T15I: work of side agents waiting for its turn (removed at closing)

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Mqro98Md2TF28HbUgSMA4t"; } && git push -q origin claude/final-build-t15i && echo PUSHED
  # compact the local test database (order 31), only while no test runs on the main cluster
  if pgrep -f "/home/user/System_infra/node_modules/.*vitest.mjs run" >/dev/null; then echo "tests running: not vacuumed"; else su postgres -c "vacuumdb -p 5432 --full --analyze -q -d erp_test" && echo VACUUMED; fi
  git apply --index --3way $S/t15i-side-$1.patch && git reset -q && cat $S/side-$1.lines >> docs/DECISIONS.md && echo "APPLIED $1" && git status --short
fi
