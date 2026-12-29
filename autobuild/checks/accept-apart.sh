#!/bin/bash
# The acceptance suites of TAS12, detached, in the main tree, one after another: nobody waits inside
# an agent.
#
#   accept-apart.sh start [--again "<cause>"]  the orchestrator, on the committed code; returns at once
#   accept-apart.sh wait          the orchestrator: waits for the end
#   accept-apart.sh evidence      the first check of the gate of TAS12S05
#   accept-apart.sh suites | reports   the lines of the suites, and the reports of the tests, of the last run on this code
#   accept-apart.sh stop | runs   ends the run that goes on | lists every run with its suites
#
# Each suite runs once, by its own command to its end (accept-suite.mjs), because `pnpm accept:run` stops
# four of them at their limit on this machine and keeps 20 lines. Over the limit is written `missed
# on time`, never `pass`. The first real failure ends the run. A suite that ran well on the same code
# is not run again: that run is taken and named, also a full verify of verify-apart.sh. A run on code
# that has a red one needs a written cause. The log .tmp/tas12/runs/accept-<time>.log holds
# `ACCEPT-HEAD <id> <commit>`, `ACCEPT-CODE <id> <hash>`, a line `SUITE <suite> <result> [<run>]` for each and,
# last, `ACCEPT-END <id> exit <n> in <s> s`; the whole output of a suite is in the folder beside it.
set -u
SELF=$(realpath "$0")
. "$(dirname "$SELF")/apart-lib.sh"
SUITES='check:selftest kpi:k2 kpi:k1 verify test:e2e'
WELL='(pass in|missed on time:) '

fresh() {
  pg_ctlcluster 16 main start 2> /dev/null
  su postgres -c 'dropdb --if-exists erp_test' && pnpm db:setup && pnpm db:migrate --target test
}
# earlier <suite> <commit>: the line of a run of it that went well on the code CODE, if there is one.
earlier() {
  local ID LINE S LIMIT
  for ID in $(runs_on_code accept | tac); do
    LINE=$(grep -aE "^SUITE $1 $WELL" "$RUNS/$ID.log") && { echo "$LINE"; return; }
  done
  [ "$1" = verify ] || return 1
  ID=$(runs_on_code verify | tail -n 1)
  [ -n "$ID" ] && ended_well VERIFY "$ID" || return 1
  S=$(end_of VERIFY "$ID" | sed -E 's/.* in ([0-9]+) s$/\1/')
  LIMIT=$(git show "$2:tools/accept/suites.json" |
    node -p 'JSON.parse(require("fs").readFileSync(0)).suites.find((s) => s.id === "verify").timeout')
  if [ "$S" -gt "$LIMIT" ]; then
    echo "SUITE verify missed on time: complete run without a failure in $S s, over its limit of $LIMIT s [$ID]"
  else echo "SUITE verify pass in $S s [$ID]"; fi
}

case ${1:-} in
  start)
    refuse_beside || exit 1
    code_now
    # The same content as the commit, or the run would prove what nobody has.
    git diff --quiet HEAD -- . ':!autobuild' ':!docs' &&
      [ -z "$(git ls-files --others --exclude-standard -- . ':!autobuild' ':!docs')" ] ||
      { echo 'refused: code is not committed'; exit 1; }
    CAUSE=
    [ "${2:-}" = --again ] && CAUSE=${3:?the cause}
    LAST=$(runs_on_code accept | tail -n 1)
    if [ -n "$LAST" ]; then
      ended_well ACCEPT "$LAST" && { echo "already passed on this code: $LAST"; exit 0; }
      [ -n "$CAUSE" ] || { echo "refused: $LAST ran on this code and did not pass; see autobuild/HANDOVER.md"; exit 1; }
    fi
    ID=$(new_id accept)
    {
      echo "ACCEPT-HEAD $ID $(git rev-parse HEAD)"
      echo "ACCEPT-CODE $ID $CODE"
      [ -z "$CAUSE" ] || echo "ACCEPT-CAUSE $ID after $LAST: $CAUSE"
    } > "$RUNS/$ID.log"
    launch "$ID" "$SELF" run "$ID" || { rm "$RUNS/$ID.log"; exit 1; }
    echo "started $ID; its log is $RUNS/$ID.log"
    ;;
  run)
    ID=$2
    LOG=$RUNS/$ID.log
    FROM=$(date +%s)
    HEAD_THEN=$(sed -n "s/^ACCEPT-HEAD $ID //p" "$LOG")
    CODE=$(sed -n "s/^ACCEPT-CODE $ID //p" "$LOG")
    mkdir -p "$RUNS/$ID"
    EXIT=0
    for SUITE in $SUITES; do
      [ $EXIT = 0 ] || { echo "SUITE $SUITE not run" >> "$LOG"; continue; }
      LINE=$(earlier "$SUITE" "$HEAD_THEN") && { echo "$LINE" >> "$LOG"; continue; }
      if [ "$SUITE" = kpi:k1 ] && ! fresh > "$RUNS/$ID/fresh.log" 2>&1; then
        RESULT='fail: no fresh test database, see fresh.log' EXIT=1
      else
        RESULT=$(node autobuild/checks/accept-suite.mjs "$SUITE" "$HEAD_THEN" "$RUNS/$ID" 2>> "$LOG") || EXIT=1
      fi
      # A later `verify --only` empties the folder of the reports.
      [ "$SUITE" = verify ] && cp -r .tmp/verify "$RUNS/$ID.reports"
      echo "SUITE $SUITE ${RESULT:-fail: no judgement, see above} [$ID]" >> "$LOG"
    done
    printf '\nACCEPT-END %s exit %s in %s s\n' "$ID" $EXIT $(($(date +%s) - FROM)) >> "$LOG"
    ;;
  wait)
    running | grep -q '^verify-' && { echo 'a verify runs, not the acceptance'; exit 1; }
    wait_for_end
    ID=$(ls "$RUNS" | grep '^accept-.*\.log$' | sort | tail -n 1 | sed 's/\.log$//')
    [ -n "$ID" ] || { echo 'no run'; exit 1; }
    grep -aE '^(ACCEPT|SUITE)' "$RUNS/$ID.log"
    ended_well ACCEPT "$ID" || { [ -n "$(end_of ACCEPT "$ID")" ] || echo "$ID died without an end"; exit 1; }
    ;;
  evidence)
    refuse_beside || exit 1
    code_now
    ID=$(runs_on_code accept | tail -n 1)
    [ -n "$ID" ] || { echo 'no acceptance run on the code as it is now'; exit 1; }
    ended_well ACCEPT "$ID" || { echo "$ID did not pass: $(end_of ACCEPT "$ID")"; exit 1; }
    for SUITE in $SUITES; do
      [ "$(grep -acE "^SUITE $SUITE " "$RUNS/$ID.log")" = 1 ] &&
        LINE=$(grep -aE "^SUITE $SUITE $WELL" "$RUNS/$ID.log") || { echo "$SUITE did not pass in $ID"; exit 1; }
      # The reading in autobuild/kpi.json is the one of that run.
      case $SUITE in kpi:*)
        KPI=${SUITE#kpi:} FROM_RUN=$(sed -E 's/.*\[(.*)\]$/\1/' <<< "$LINE")
        node -e 'const { readFileSync: r } = require("node:fs"); const [kpi, file] = process.argv.slice(1);
          process.exit(JSON.stringify(JSON.parse(r("autobuild/kpi.json"))[kpi]) === r(file, "utf8") ? 0 : 1)' \
          "${KPI^^}" "$RUNS/$FROM_RUN/${KPI^^}.json" 2> /dev/null ||
          { echo "autobuild/kpi.json does not hold the reading ${KPI^^} of $FROM_RUN"; exit 1; } ;;
      esac
    done
    ;;
  reports)
    # The folder with the reports of the tests of the run that passed: for the count of them.
    code_now
    ID=$(runs_on_code accept | tail -n 1)
    echo ".tmp/tas12/runs/$(sed -nE 's/^SUITE verify .*\[(.*)\]$/\1/p' "$RUNS/$ID.log").reports"
    ;;
  suites)
    code_now
    grep -aE '^SUITE ' "$RUNS/$(runs_on_code accept | tail -n 1).log"
    ;;
  stop) stop_run ;;
  runs) grep -aEh '^(ACCEPT-|SUITE )' "$RUNS"/accept-*.log ;;
  *)
    echo 'usage: accept-apart.sh start|wait|evidence|suites|reports|stop|runs'
    exit 2
    ;;
esac
