#!/bin/bash
# reviewed.sh: the gate of a finished review, then what comes next
cd /home/user/System_infra
node autobuild/ab.mjs gate --wait 540 > .tmp/gate.json 2>&1
grep -v '"prompt"' .tmp/gate.json | head -12; git status -sb; git log -1 --format='%h %s'
node autobuild/ab.mjs next | python3 -I -c "import json,sys;a=json.load(sys.stdin);print(a['action'],a.get('id'),a.get('agent',{}).get('model'),a.get('agent',{}).get('effort'));print(a.get('agent',{}).get('prompt'))"
