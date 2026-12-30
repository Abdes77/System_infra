#!/bin/bash
# join.sh <lane> <step>: brings a step built in a lane into the main checkout, uncommitted (TADM-contract.md section 3), then makes
# its one full pnpm verify with the machine to itself. The step must be the one ab.mjs has issued.
set -euo pipefail
cd /home/user/System_infra
n=$1; s=$2; W=${LANE_BASE:-/var/tmp/tadm-lanes}/$n; R=autobuild/reports/$s.md
grep -q "\"id\": \"$s\"" <(node -e 'console.log(JSON.stringify(JSON.parse(require("fs").readFileSync("autobuild/state.json")).current,null,1))') || { echo "$s is not the current step"; exit 1; }
[ "$(head -1 "$W/$R")" = 'STATUS: DONE' ] || { echo "$W/$R does not say DONE"; exit 1; }
if [ ! -e "$R" ]; then
  git -C "$W" add -A -N .
  git -C "$W" diff --binary HEAD -- . ':!autobuild/reports' ':!autobuild/kpi.json' > .tmp/$s.patch
  git apply --3way .tmp/$s.patch
  git reset -q
  cp "$W/$R" "$R"
  # The lines of the report, and of the review when it was made in the lane, into the two lists; a finding without a number gets the next.
  V=$W/autobuild/reports/$s.review.md
  for f in docs/DECISIONS.md autobuild/FINDINGS.md; do
    for r in "$R" "$V"; do
      [ -e "$r" ] || continue
      awk -v h="Lines for $f:" 'index($0,h)==1{on=1;next} on&&/^(- |  )/{print;next} on&&/^[[:space:]]*$/{next} {on=0}' "$r"
    done | node -e '
      const fs = require("fs"), f = process.argv[1], now = fs.readFileSync(f, "utf8");
      let n = Math.max(0, ...[...now.matchAll(/^- TADM-F([0-9]+)/gm)].map((m) => Number(m[1])));
      let t = fs.readFileSync(0, "utf8");
      for (const m of t.matchAll(/^- TADM-F([0-9]+)/gm)) n = Math.max(n, Number(m[1]));
      if (f.endsWith("FINDINGS.md")) t = t.replace(/^- (?!TADM-F[0-9])/gm, () => `- TADM-F${++n}, `);
      fs.appendFileSync(f, t);' "$f"
  done
  git diff --stat; pnpm install --frozen-lockfile | tail -1
fi
# The cheap checks of the plan first, so that a report without its lines does not cost a full run.
node -e 'const p=JSON.parse(require("fs").readFileSync("autobuild/plan.json"));for(const c of p.steps.find((x)=>x.id===process.argv[1]).checks)if(/checks\.mjs (report|contract|free|apart|scope|attacks|clean) ?/.test(c.cmd))console.log(c.cmd)' "$s" |
  while read -r c; do sh -c "$c" < /dev/null || exit 1; done
# The full run was made in the lane on the same content: its record comes along, and the check compares it with the files here.
cp "$W/autobuild/reports/$s.verify.json" autobuild/reports/
node autobuild/steps/tadm-checks.mjs verified "$s"
