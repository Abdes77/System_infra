#!/bin/bash
# phases.sh: typecheck, lint and check of the repository (node tools/verify.mjs --only <phase>), all three, side by side; exits non-zero when any of them does.
cd "$(dirname "$0")/../.." && mkdir -p .tmp
pids=(); names=(typecheck lint check)
for p in "${names[@]}"; do node tools/verify.mjs --only "$p" > ".tmp/phase-$p.log" 2>&1 & pids+=($!); done
bad=0
for i in 0 1 2; do
  if wait "${pids[$i]}"; then echo "${names[$i]}: exit 0"; else c=$?; bad=1; echo "${names[$i]}: exit $c"; tail -40 ".tmp/phase-${names[$i]}.log"; fi
done
exit $bad
