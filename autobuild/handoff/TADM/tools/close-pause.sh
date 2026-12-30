#!/bin/bash
# close-pause.sh <lane> <step>: as close.sh, but the run is paused before the last gate, so that no next step is issued and plan and briefs may change
cd /home/user/System_infra; P=/var/tmp/tadm-lanes/lock/phases
g() { while :; do flock $P node autobuild/ab.mjs gate --wait 540 > .tmp/gate.json; grep -q '"result": "running"' .tmp/gate.json || break; done; grep '"result"\|"id"\|"done"\|"progress"\|"push"\|"failure"' .tmp/gate.json; grep -q '"result": "pass"' .tmp/gate.json; }
g || { head -c 3000 .tmp/gate.json; exit 1; }
node autobuild/ab.mjs pause "plan change between two steps"
cp /var/tmp/tadm-lanes/$1/autobuild/reports/$2.review.md autobuild/reports/
g || { head -c 3000 .tmp/gate.json; exit 1; }
