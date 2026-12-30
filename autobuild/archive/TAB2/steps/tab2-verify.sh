#!/usr/bin/env bash
# One full `pnpm verify` of a TAB2 step, to its end, in the background. `<run>` is the step id. Before it, the test database
# is packed (`vacuumdb --full --analyze -d erp_test`), because a bloated one makes the run slow; so
# start it only while no test runs.
#   bash autobuild/steps/tab2-verify.sh start <run>   starts it and returns at once; refused while one is running    
#   bash autobuild/steps/tab2-verify.sh wait <run>    waits up to 9 minutes; call it again until it prints
#                                                     `VERIFY-END exit <code> in <n> s`
# The run is recorded in autobuild/reports/<run>.verify.json, which the gate reads (tab2-checks.mjs verified).
set -u
cd "$(dirname "$0")/../.." || exit 1
run=${2:-}
[[ "$run" =~ ^TAB2S[0-9]{2}[a-z]?$ ]] || { echo "usage: tab2-verify.sh start|wait TAB2S<nn>"; exit 2; }
log=.tmp/tab2/verify-$run.log
pid=.tmp/tab2/verify.pid
mkdir -p .tmp/tab2
case "${1:-}" in
  start)
    if [ -s "$pid" ] && kill -0 "$(cat "$pid")" 2>/dev/null; then
      echo "a full verify is running already (pid $(cat "$pid")); wait for it, two at once spoil each other"
      exit 1
    fi
    rm -f "$log"
    nohup setsid node autobuild/steps/tab2-checks.mjs verify-run "$run" >/dev/null 2>&1 &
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
  *) echo "usage: tab2-verify.sh start|wait <run>"; exit 2 ;;
esac
