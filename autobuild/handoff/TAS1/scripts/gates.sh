# gates.sh <step>...: build gate and review gate of steps built and reviewed already; stops at the first that is not green
cd /home/user/System_infra; K=.tmp/tas1/kept; rm -rf $K; mkdir -p $K
for s in "$@"; do cp autobuild/reports/$s.md autobuild/reports/$s.review.md $K/ || exit 1; done
# a gate pushes only autobuild/: the run its push starts is cancelled at once (order 1031: one run per track)
own() { sleep 8; gh api "repos/abdes77/system_infra/actions/runs?branch=claude/final-build-tas1-a&per_page=10" --jq '.workflow_runs[]|select(.status!="completed")|.id' | while read r; do gh api -X POST repos/abdes77/system_infra/actions/runs/$r/cancel >/dev/null && echo "cancelled $r"; done; }
for s in "$@"; do for kind in build review; do
  c=$(node -p 'const c=require("/home/user/System_infra/autobuild/state.json").current||{};c.id+" "+c.phase')
  [ "$c" = "$s $kind" ] || { echo "expected $s $kind, state says $c"; exit 1; }
  cp $K/$s.md autobuild/reports/; cp $K/$s.review.md autobuild/reports/
  bash .tmp/tas1/gate.sh; grep -q '"result": "pass"' .tmp/tas1/gate.json || { echo "stopped"; git status --short; exit 1; }
  own
done; done; git status --short
