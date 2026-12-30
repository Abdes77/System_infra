#!/bin/bash
cd /home/user/t17o-gate; for i in $(seq 14); do node autobuild/ab.mjs gate --wait 540 > .tmp/gate.out 2>&1; grep -q '"running"' .tmp/gate.out || break; done; date -u +%T; head -c 3000 .tmp/gate.out
