#!/bin/bash
# chain.sh: the gates of the group steps one after another; stops at the first result that is not "pass"
P=/home/user/pg2; cd /home/user/System_infra
for s in T18LS14 T18LS15 T18LS18 T18LS20; do
  $P/gate.sh $s; grep -q '"result": "pass"' $P/gate-$s.txt || { echo "STOP: build gate of $s"; exit 1; }
  if [ $s = T18LS20 ]; then node autobuild/ab.mjs pause "main and repairs join" | head -5; fi
  $P/review-gate.sh $s; grep -q '"result": "pass"' $P/rgate-$s.txt || { echo "STOP: review gate of $s"; exit 1; }
  echo "=== $s closed $(date -u +%H:%M)"
done
