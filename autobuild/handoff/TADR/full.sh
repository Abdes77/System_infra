#!/bin/bash
# full.sh <step> build|review
# The track session's one background command after a builder or reviewer ended with VERIFY STARTED:
# waits for the run (full verify, or the packages of order 1263); when it is green, adds the report's line (build) and runs the gate.
# When it is red it runs no gate: read what was red first, a gate over a red run costs a try.
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)" || exit 2
while :; do o=$(node autobuild/steps/tadr-checks.mjs wait "$1" 2>&1); c=$?; grep -q 'STILL RUNNING' <<<"$o" || break; done
echo "$o" | tail -60
run=$(node -p 'JSON.parse(require("fs").readFileSync(`.tmp/tadr-background-${process.argv[1]}.json`)).names.at(-1)' "$1")
green=$(node -e 'const r=JSON.parse(require("fs").readFileSync(`.tmp/tadr-runs-${process.argv[1]}.json`))[process.argv[2]];console.log(r?.code===0&&r.before===r.after?1:0)' "$1" "$run")
case "$run" in verify) label=Verify ;; packages) label=Packages ;; *) echo "last run was $run: no gate"; exit 1 ;; esac
if [ "$c" != 0 ] || [ "$green" != 1 ]; then echo "NOT GREEN: no gate"; exit 1; fi
r="autobuild/reports/$1.md"
if [ "$2" = build ] && ! grep -q "^$label:" "$r"; then printf '\n%s: exit 0\n' "$label" >> "$r"; fi
while :; do o=$(node autobuild/ab.mjs gate --wait 540 2>&1); grep -q '"result": "running"' <<<"$o" || break; done
echo "$o"
