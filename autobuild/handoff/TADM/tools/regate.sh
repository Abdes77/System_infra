#!/bin/bash
# regate.sh <lane> <step>: the databases of the main checkout made anew, then the review gate again, with the machine to itself (lane.sh full)
cd /home/user/System_infra
[ "${REBUILD:-1}" = 0 ] || autobuild/steps/rebuild.sh || exit 1
cp /var/tmp/tadm-lanes/$1/autobuild/reports/$2.review.md autobuild/reports/
while :; do node autobuild/ab.mjs gate --wait 540 > .tmp/gate.json; grep -q '"result": "running"' .tmp/gate.json || break; done
head -c 1800 .tmp/gate.json; grep -q '"result": "pass"' .tmp/gate.json
