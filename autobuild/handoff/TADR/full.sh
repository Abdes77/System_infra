#!/bin/bash
# full.sh <step> build|review
# The track session's one background command after a builder or reviewer ended with VERIFY STARTED:
# waits for the full verify; when it is green, adds the report's line (build) and runs the gate.
# When it is red it runs no gate: read what was red first, a gate over a red run costs a try.
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)" || exit 2
while :; do o=$(node autobuild/steps/tadr-checks.mjs wait "$1" 2>&1); c=$?; grep -q 'STILL RUNNING' <<<"$o" || break; done
echo "$o" | tail -60
green=$(node -e 'const r=JSON.parse(require("fs").readFileSync(`.tmp/tadr-runs-${process.argv[1]}.json`)).verify;console.log(r?.code===0&&r.before===r.after?1:0)' "$1")
if [ "$c" != 0 ] || [ "$green" != 1 ]; then echo "NOT GREEN: no gate"; exit 1; fi
r="autobuild/reports/$1.md"
if [ "$2" = build ] && ! grep -q '^Verify:' "$r"; then printf '\nVerify: exit 0\n' >> "$r"; fi
while :; do o=$(node autobuild/ab.mjs gate --wait 540 2>&1); grep -q '"result": "running"' <<<"$o" || break; done
echo "$o"
