#!/bin/bash
# One full `pnpm verify` on a copy of the present content, in a git worktree of its own, so that no
# agent waits for it (TAS12). <run> is a step (TAS12S02) or, after its review, the step with an r.
#
#   verify-apart.sh start <run> [--again "<cause>"]  starts it detached and returns at once
#   verify-apart.sh wait <run>       the orchestrator: waits for the end, writes `Verify: …` into the report
#   verify-apart.sh evidence <step>  the first check of the gate: ended with 0, on the code as it is now
#   verify-apart.sh stop | runs      ends the run that goes on | lists every run with its end
#
# The log .tmp/tas12/runs/verify-<run>-<time>.log holds `VERIFY-CODE <id> <hash of the code>`, the whole
# output and, as its last line, `VERIFY-END <id> exit <n> in <s> s`. Nothing is committed on the branch: the
# copy is a loose commit of a second index. The test databases are shared, so nothing else may run
# tests meanwhile. Content that passed is not run again; content that did not needs a written cause.
set -u
SELF=$(realpath "$0")
. "$(dirname "$SELF")/apart-lib.sh"
MODE=${1:-}
RUN=${2:-}
case $MODE in start | wait | evidence)
  [[ $RUN =~ ^TAS12S[0-9]+[a-z]*$ ]] || { echo "no step: $RUN"; exit 2; } ;;
esac

case $MODE in
  start)
    refuse_beside || exit 1
    code_now
    CAUSE=
    [ "${3:-}" = --again ] && CAUSE=${4:?the cause}
    LAST=$(runs_on_code verify | tail -n 1)
    if [ -n "$LAST" ]; then
      ended_well VERIFY "$LAST" && { echo "already passed on this content: $LAST"; exit 0; }
      [ -n "$CAUSE" ] || { echo "refused: $LAST ran on this content and did not pass; see autobuild/HANDOVER.md"; exit 1; }
    fi
    ID=$(new_id "verify-$RUN")
    COMMIT=$(git commit-tree -p HEAD -m "$RUN: content of the full verify" \
      "$(GIT_INDEX_FILE=$INDEX git write-tree)") || exit 1
    {
      echo "VERIFY-CODE $ID $CODE"
      [ -z "$CAUSE" ] || echo "VERIFY-CAUSE $ID after $LAST: $CAUSE"
    } > "$RUNS/$ID.log"
    launch "$ID" "$SELF" run "$ID" "$COMMIT" || { rm "$RUNS/$ID.log"; exit 1; }
    echo "started $ID; its log is $RUNS/$ID.log"
    ;;
  run)
    ID=$2
    LOG=$RUNS/$ID.log
    # A short name: a log cleaner takes a long one with digits for a secret, and a test then finds the word.
    APART=${TMPDIR:-/tmp}/tas12-copy
    FROM=$(date +%s)
    {
      # What a run that died left behind; nothing else runs now.
      for OLD in "${TMPDIR:-/tmp}"/tas12-verify-* "$APART"; do
        [ -e "$OLD" ] && { git worktree remove --force "$OLD" || rm -rf "$OLD"; }
      done
      git worktree prune
      git worktree add --quiet --detach "$APART" "$3" && cd "$APART" &&
        pnpm install --frozen-lockfile --offline --silent &&
        { pg_ctlcluster 16 main start 2> /dev/null; pnpm verify; }
    } >> "$LOG" 2>&1
    EXIT=$?
    # Its reports of the tests, for the count of them; the copy itself goes.
    cp -r "$APART/.tmp/verify" "$RUNS/$ID.reports" 2> /dev/null
    cd "$TREE" && git worktree remove --force "$APART" 2> /dev/null
    printf '\nVERIFY-END %s exit %s in %s s\n' "$ID" $EXIT $(($(date +%s) - FROM)) >> "$LOG"
    ;;
  wait)
    running | grep -q '^accept-' && { echo 'the acceptance runs, not a verify'; exit 1; }
    wait_for_end
    code_now
    ID=$(runs_on_code verify | tail -n 1)
    [ -n "$ID" ] || { echo 'no full pnpm verify on the content as it is now'; exit 1; }
    END=$(end_of VERIFY "$ID")
    [ -n "$END" ] || { echo "$ID died without an end (the machine restarted?)"; exit 1; }
    REPORT=autobuild/reports/$RUN.md
    [ -f "$REPORT" ] || REPORT=autobuild/reports/${RUN%r}.review.md
    [ ! -f "$REPORT" ] || grep -qF "($ID)" "$REPORT" ||
      printf '\nVerify: %s (%s)\n' "${END#"VERIFY-END $ID "}" "$ID" >> "$REPORT"
    echo "$END"
    ended_well VERIFY "$ID"
    ;;
  evidence)
    refuse_beside || exit 1
    # One whole run per step, on the reviewed code (order 1031 of the board): the gate of the build says so
    # and goes on, the gate of the review demands the run. A step closes only after the latter.
    if [ "$(node -p 'require("./autobuild/state.json").current?.phase')" = build ]; then
      echo "the full verify of $RUN comes after the review, on the reviewed code"
      exit 0
    fi
    code_now
    ID=$(runs_on_code verify | tail -n 1)
    # No local run on this code: the step owes GitHub's whole run on its closing commit, and only one step
    # at a time may owe one (order 1031 of the board). A local run that ended red is never passed over.
    [ -n "$ID" ] || exec node autobuild/checks/whole-runs.mjs owed "$RUN"
    ended_well VERIFY "$ID" || {
      echo "$ID did not pass: $(end_of VERIFY "$ID"). Its log: $RUNS/$ID.log"
      grep -aE '^ *(FAIL|×|✗|AssertionError|Error:)|FAILED' "$RUNS/$ID.log" | sort -u | head -n 60
      exit 1
    }
    grep -qE '^Verify: exit 0 ' "autobuild/reports/$RUN.md" ||
      { echo 'the report lacks its line "Verify: exit 0 …": verify-apart.sh wait writes it'; exit 1; }
    echo "passed: $(end_of VERIFY "$ID")"
    ;;
  stop) stop_run ;;
  runs)
    grep -aEh '^VERIFY-(CODE|CAUSE|END) ' "$RUNS"/verify-*.log
    ;;
  *)
    echo 'usage: verify-apart.sh start|wait|evidence <step> | stop | runs'
    exit 2
    ;;
esac
