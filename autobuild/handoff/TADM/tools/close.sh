#!/bin/bash
# close.sh <lane> <step>: the gate of the joined step, the review report back in place, the gate again. Stops at the first that does not pass.
cd /home/user/System_infra; P=/var/tmp/tadm-lanes/lock/phases
g() { while :; do flock $P node autobuild/ab.mjs gate --wait 540 > .tmp/gate.json; grep -q '"result": "running"' .tmp/gate.json || break; done; grep '"result"\|"id"\|"done"\|"progress"\|"push"\|"failure"' .tmp/gate.json; grep -q '"result": "pass"' .tmp/gate.json; }
g || { head -c 3000 .tmp/gate.json; exit 1; }
cp /var/tmp/tadm-lanes/$1/autobuild/reports/$2.review.md autobuild/reports/
g || { head -c 3000 .tmp/gate.json; exit 1; }
