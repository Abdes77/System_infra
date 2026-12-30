#!/bin/bash
# Runs the gate, prints what matters, and gives GitHub's machines to the lane when it waits for one.
cd /home/user/System_infra; S=/tmp/claude-0/s/560910482233/scratchpad
node autobuild/ab.mjs gate --wait 540 > $S/g.json
python3 -I - <<'P'
import json
g=json.load(open('/tmp/claude-0/s/560910482233/scratchpad/g.json')); n=g.pop('next',None); print(json.dumps(g,indent=1)[:5000])
if n: print('NEXT',n['action'],n.get('id'),{k:v for k,v in n.get('agent',{}).items() if k!='prompt'}); print(n.get('agent',{}).get('prompt') or json.dumps(n,indent=1)[:3000])
P
sleep 6
w=$(sed 's/^wait) for i in $(seq 90)/wait) for i in 1/; s/sleep 60; done/done/' $S/lane.sh | bash -s wait); echo "lane: $w"
if [ -e $S/nogithub ]; then w=held; for i in 1 2 3; do $S/cancel.sh; sleep 6; done; fi; [ "$w" = clear ] || $S/cancel.sh
