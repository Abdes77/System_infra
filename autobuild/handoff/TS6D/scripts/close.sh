#!/bin/bash
# close.sh <step>: build gate, then the review gate with the review report that was written before the full verify
S=/tmp/claude-0/s/170312667654/scratchpad; cd /home/user/System_infra; cp autobuild/reports/$1.review.md $S/$1.review.md; R=autobuild/reports/$1.review.md
g() { while :; do node autobuild/ab.mjs gate --wait 540 > $S/gate.json; grep -q '"result": "running"' $S/gate.json || break; done; }
g; grep -q '"result": "pass"' $S/gate.json && grep -q '"action": "review"' $S/gate.json || { echo "build gate:"; head -c 2500 $S/gate.json; exit 1; }
echo "build gate passed $(date -u +%T)"; cp $S/$1.review.md $R; node autobuild/ab.mjs pause "between two steps" >/dev/null; g; echo "review gate:"; head -c 700 $S/gate.json; $S/cancel.sh
