#!/usr/bin/env bash
# bash autobuild/steps/tws9-verify.sh <step>: one full `pnpm verify` to its end in the background,
# then waits up to 9.5 minutes. The same command again only waits on, or shows the end; --new starts
# another run. Its log and its test report stay in .tmp/tws9 (tws9-verified.mjs reads them).
cd "$(dirname "$0")/../.." || exit 1
log=.tmp/tws9/verify-$1.log; mkdir -p .tmp/tws9
if [ "$2" = --new ] || [ ! -f "$log" ]; then
  rm -f ".tmp/tws9/verify-$1.json"; : > "$log"
  nohup setsid bash -c '
    pg_ctlcluster 16 main start; s=$(date +%s)
    node autobuild/steps/tws9-db.mjs >> "$0" 2>&1 && pnpm verify >> "$0" 2>&1; c=$?
    cp .tmp/verify/vitest.json "${0%.log}.json"
    echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> "$0"' "$log" > /dev/null 2>&1 &
fi
timeout 570 bash -c "until grep -q '^VERIFY-END' '$log'; do sleep 5; done"
tail -n 3 "$log"
