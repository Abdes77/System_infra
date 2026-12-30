#!/bin/bash
# close-alone.sh <lane> <step>: as close-pause.sh, but with the machine to itself (K1 beside other lanes goes over the 5 s of single tests):
#   autobuild/steps/lane.sh full .tmp/close-alone.sh <lane> <step>
# It takes no lock `phases`: under "full" no other lane runs, and one that holds that lock while it waits would block this one for good.
cd /home/user/System_infra
g() { while :; do node autobuild/ab.mjs gate --wait 540 > .tmp/gate.json; grep -q '"result": "running"' .tmp/gate.json || break; done; grep '"result"\|"id"\|"done"\|"progress"\|"push"\|"failure"' .tmp/gate.json; grep -q '"result": "pass"' .tmp/gate.json; }
g || { head -c 3000 .tmp/gate.json; exit 1; }
[ "${PAUSE:-1}" = 0 ] || node autobuild/ab.mjs pause "plan change between two steps"
cp /var/tmp/tadm-lanes/$1/autobuild/reports/$2.review.md autobuild/reports/
g || { head -c 3000 .tmp/gate.json; exit 1; }
