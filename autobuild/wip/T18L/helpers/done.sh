#!/bin/bash
# done.sh <step> <kept report> <sentence>: STATUS after the orchestrator's own run of the missing commands
python3 -I - "$1" "$2" "$3" <<'P'
import sys
s=open(sys.argv[2]).read()
assert s.startswith('STATUS: BLOCKED')
rest=s[len('STATUS: BLOCKED'):].lstrip('\n')
open('/home/user/System_infra/autobuild/reports/%s.md'%sys.argv[1],'w').write('STATUS: DONE\n\n'+sys.argv[3]+'\n\nThe rest of this report is the builder\'s, written before that; where it says "not run" or BLOCKED, the lines above hold.\n\n'+rest)
P
