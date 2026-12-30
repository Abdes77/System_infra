#!/bin/bash
# finish.sh <run> <step> <start>: waits for the run; when all eleven parts are green writes the lines and runs the two gates
S=/tmp/claude-0/s/170312667654/scratchpad; O=$S/$1/parts.txt
until grep -q ALL-ENDED $O || ! pgrep -f "full.sh $1\$" >/dev/null; do sleep 10; done
if grep -q ALL-ENDED $O && ! grep -qE 'exit [1-9]' $O && [ $(grep -c 'exit 0' $O) = 11 ]; then
 cd /home/user/System_infra; python3 $S/note.py $1 $2 "$3" "$(date -u +%H:%M)" "" && $S/close.sh $2
else $S/show.sh $1; fi
