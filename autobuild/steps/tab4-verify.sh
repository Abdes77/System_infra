#!/usr/bin/env bash
# One full `pnpm verify` of a TAB4 step, to its end, in the background (after tab3-verify.sh of track TAB3).
#   bash autobuild/steps/tab4-verify.sh start <step>   starts it and returns at once; refused while one is running
#   bash autobuild/steps/tab4-verify.sh wait <step>    waits up to 9 minutes; call it again until it prints
#                                                      `VERIFY-END exit <code> in <n> s`
# A run past 10,800 s is ended with everything it started and recorded as exit 124.
# It runs alone: no other test, check or KPI beside it. The run is recorded in
# autobuild/reports/<step>.verify.json, which the gate reads (tab4-checks.mjs verified).
set -u
cd "$(dirname "$0")/../.." || exit 1
run=${2:-}
[[ "$run" =~ ^TAB4[SM][0-9]{1,2}[a-z]?$ ]] || { echo "usage: tab4-verify.sh start|wait TAB4S<nn>"; exit 2; }
log=.tmp/tab4/verify-$run.log
pid=.tmp/tab4/verify.pid
mkdir -p .tmp/tab4
case "${1:-}" in
  start)
    if [ -s "$pid" ] && kill -0 "$(cat "$pid")" 2>/dev/null; then
      echo "a full verify is running already (pid $(cat "$pid")); wait for it, two at once spoil each other"
      exit 1
    fi
    rm -f "$log"
    nohup setsid node autobuild/steps/tab4-checks.mjs verify-run "$run" >/dev/null 2>&1 &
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
  *) echo "usage: tab4-verify.sh start|wait <step>"; exit 2 ;;
esac
