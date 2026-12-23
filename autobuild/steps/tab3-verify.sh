#!/usr/bin/env bash
# One full `pnpm verify` of a TAB3 step, to its end, in the background. `<run>` is the step id, or
# `TAB3S07.review` and `TAB3S14.review` for the two reviews that run it too.
#   bash autobuild/steps/tab3-verify.sh start <run>   starts it and returns at once; refused while one is running
#   bash autobuild/steps/tab3-verify.sh wait <run>    waits up to 9 minutes; call it again until it prints
#                                                     `VERIFY-END exit <code> in <n> s`
# A bloated erp_test makes a verify slow, so a database over 1 GB is compacted before the run.
# The run is recorded in autobuild/reports/<run>.verify.json, which the gate reads (tab3-checks.mjs verified).
set -u
cd "$(dirname "$0")/../.." || exit 1
run=${2:-}
[[ "$run" =~ ^TAB3S[0-9]{2}[a-z]?(\.review)?$ ]] || { echo "usage: tab3-verify.sh start|wait TAB3S<nn>[.review]"; exit 2; }
log=.tmp/tab3/verify-$run.log
pid=.tmp/tab3/verify.pid
mkdir -p .tmp/tab3
case "${1:-}" in
  start)
    if [ -s "$pid" ] && kill -0 "$(cat "$pid")" 2>/dev/null; then
      echo "a full verify is running already (pid $(cat "$pid")); wait for it, two at once spoil each other"
      exit 1
    fi
    rm -f "$log"
    nohup setsid node autobuild/steps/tab3-checks.mjs verify-run "$run" >/dev/null 2>&1 &
    echo $! >"$pid"
    echo "started; log: $log"
    ;;
  wait)
    for _ in $(seq 54); do
      grep -q '^VERIFY-END' "$log" 2>/dev/null && break
      [ -s "$pid" ] && kill -0 "$(cat "$pid")" 2>/dev/null || break
      sleep 10
    done
    grep -E '^VERIFY-END' "$log" 2>/dev/null || {
      tail -n 3 "$log" 2>/dev/null
      [ -s "$pid" ] && kill -0 "$(cat "$pid")" 2>/dev/null || { echo "the run is gone without an end: start it again"; exit 1; }
    }
    ;;
  *) echo "usage: tab3-verify.sh start|wait <run>"; exit 2 ;;
esac
