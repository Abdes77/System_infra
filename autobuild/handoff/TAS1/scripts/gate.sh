cd /home/user/System_infra
while :; do node autobuild/ab.mjs gate --wait 540 > .tmp/tas1/gate.json; grep -q '"result": "running"' .tmp/tas1/gate.json || break; done
node -e 'const j=JSON.parse(require("fs").readFileSync(".tmp/tas1/gate.json"));console.log(j.result,j.id,"done",j.done,j.review,j.progress,j.push,j.seconds,j.hint||"","flaky",JSON.stringify(j.flaky_checks||[]).slice(0,300),"next",j.next&&j.next.action+" "+j.next.id, (j.summary||"").slice(0,300))'
