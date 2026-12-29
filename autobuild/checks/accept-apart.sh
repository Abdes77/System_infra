#!/bin/bash
# The acceptance suites of TAS12, detached, in the main tree: nobody waits inside an agent.
#
#   accept-apart.sh start      the orchestrator, on the committed code, before the agent of TAS12S05; returns at once
#   accept-apart.sh evidence   the gate: every suite passed on the code as it is now
#
# First `pnpm accept:run --only <suites> --strict`, K1 on a fresh local test database. A suite that was
# only stopped at its time limit runs once more by its own command to its end, as other tracks did
# (docs/DECISIONS.md, TWS5S15 and TAS8): it stays recorded as missed on time, and no limit is raised.
# A suite that failed is a failure. The log .tmp/tas12/accept.log has `ACCEPT-HEAD <commit>`, a line
# `SUITE <id> pass` or `SUITE <id> missed on time, complete run exit <n> in <s> s` for each, and
# `ACCEPT-END exit <n> in <s> s`.
set -u
SELF=$(realpath "$0")
cd "$(git rev-parse --show-toplevel)" && mkdir -p .tmp/tas12 || exit 1
LOG=.tmp/tas12/accept.log
SUITES='kpi:k1 kpi:k2 verify test:e2e check:selftest'
CODE=(packages apps e2e templates tools package.json pnpm-lock.yaml vitest.config.ts
  ':!tools/accept/suites.json' ':!tools/test/count-baseline.json')

fresh() {
  su postgres -c 'dropdb --if-exists erp_test' && pnpm db:setup && pnpm db:migrate --target test
}
# pass, stopped (at its time limit) or fail, as the last run recorded it.
recorded() {
  node -e 'const e = require("./docs/acceptance/suites.json").find((x) => x.id === process.argv[1]);
    console.log(e?.result === "pass" ? "pass" : e?.timedOut ? "stopped" : "fail")' "$1"
}
keep_reports() {
  # A later `verify --only` empties the folder of the reports.
  rm -rf .tmp/tas12/reports && cp -r .tmp/verify .tmp/tas12/reports
}

case ${1:-} in
  start)
    [ -z "$(git status --porcelain -- "${CODE[@]}")" ] || { echo 'code is not committed'; exit 1; }
    echo "ACCEPT-HEAD $(git rev-parse HEAD)" > "$LOG"
    setsid nohup bash "$SELF" run > /dev/null 2>&1 &
    echo "started; the log is $PWD/$LOG"
    ;;
  run)
    FROM=$(date +%s)
    FAILED=0
    {
      pg_ctlcluster 16 main start 2>/dev/null
      fresh
      for SUITE in $SUITES; do
        pnpm accept:run --only "$SUITE" --strict
        [ "$SUITE" = verify ] && keep_reports
        case $(recorded "$SUITE") in
          pass) echo "SUITE $SUITE pass" ;;
          stopped)
            [ "$SUITE" = kpi:k1 ] && fresh
            case $SUITE in kpi:*) RUN="pnpm $SUITE --gate" ;; *) RUN="pnpm $SUITE" ;; esac
            AT=$(date +%s)
            $RUN > ".tmp/tas12/${SUITE//:/-}.log" 2>&1
            EXIT=$?
            tail -n 40 ".tmp/tas12/${SUITE//:/-}.log"
            [ "$SUITE" = verify ] && keep_reports
            [ $EXIT = 0 ] || FAILED=1
            echo "SUITE $SUITE missed on time, complete run exit $EXIT in $(($(date +%s) - AT)) s"
            ;;
          *)
            FAILED=1
            echo "SUITE $SUITE fail"
            ;;
        esac
      done
    } >> "$LOG" 2>&1
    echo "ACCEPT-END exit $FAILED in $(($(date +%s) - FROM)) s" >> "$LOG"
    ;;
  evidence)
    grep -aqs '^ACCEPT-END exit 0' "$LOG" || { echo "no ACCEPT-END exit 0 in $LOG"; exit 1; }
    HEAD_THEN=$(sed -n 's/^ACCEPT-HEAD //p' "$LOG" | head -1)
    git diff --quiet "$HEAD_THEN" -- "${CODE[@]}" || { echo "code changed since $HEAD_THEN"; exit 1; }
    for SUITE in $SUITES; do
      grep -aqE "^SUITE $SUITE (pass|missed on time, complete run exit 0 )" "$LOG" ||
        { echo "$SUITE did not pass"; exit 1; }
    done
    if grep -aq '^SUITE test:e2e pass' "$LOG"; then
      node tools/accept/run.mjs --floor
    else
      PASSED=$(grep -aoE '[0-9]+ passed' .tmp/tas12/test-e2e.log | tail -1 | cut -d' ' -f1)
      FLOOR=$(node -p 'require("./tools/accept/suites.json").suites.find((s) => s.id === "test:e2e").minPassed')
      [ "${PASSED:-0}" -ge "$FLOOR" ] || { echo "test:e2e: ${PASSED:-0} passed, the floor is $FLOOR"; exit 1; }
    fi
    ;;
  *)
    echo 'usage: accept-apart.sh start|evidence'
    exit 2
    ;;
esac
