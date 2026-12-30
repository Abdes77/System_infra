#!/bin/bash
cd /tmp/claude-0/s/170312667654/scratchpad/$1; date -u; tail -n +2 parts.txt; pgrep -af 'full.sh' | head -1; for f in $(grep -oE '^(shard[1-8]|typecheck|lint|check) exit [1-9]' parts.txt | cut -d' ' -f1); do echo "== $f"; sed 's/\x1b\[[0-9;]*m//g' $f.log | grep -a -A16 -E '^ *FAIL ' | cut -c1-240 | head -70; done
