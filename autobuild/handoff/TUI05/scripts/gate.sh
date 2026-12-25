#!/bin/bash
# runs the gate to its end while holding one heavy place
cd /home/user/System_infra
exec flock -o /tmp/tui05-heavy-1.lock bash -c 'while :; do node autobuild/ab.mjs gate --wait 540 > /tmp/claude-0/s/916307151214/scratchpad/gate.out 2>&1; grep -qE "\"result\": \"(running|waiting|pending)\"" /tmp/claude-0/s/916307151214/scratchpad/gate.out || break; done; cat /tmp/claude-0/s/916307151214/scratchpad/gate.out'
