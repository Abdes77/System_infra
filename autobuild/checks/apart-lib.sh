# Sourced by verify-apart.sh and accept-apart.sh: one detached run of TAS12 at a time. `running` names
# it by its process, the start time of that process (a number may be used again) and its run id. Each
# run has a log of its own under .tmp/tas12/runs, which nothing ever overwrites.
TREE=$(git rev-parse --show-toplevel) || exit 1
OUT=$TREE/.tmp/tas12
RUNS=$OUT/runs
cd "$TREE" && mkdir -p "$RUNS" || exit 1

started_at() { sed 's/.*) //' "/proc/$1/stat" 2>/dev/null | cut -d' ' -f20; }

# Prints "<run id> <process>" of the run that goes on; fails when there is none.
running() {
  local PID AT ID
  read -r PID AT ID 2>/dev/null < "$OUT/running" || return 1
  [ -n "$AT" ] && [ "$(started_at "$PID")" = "$AT" ] && echo "$ID $PID"
}
refuse_beside() {
  local NOW
  NOW=$(running) || return 0
  echo "refused: a detached run goes on ($NOW); wait for its end, or stop it"
  return 1
}
# launch <run id> <script> <arguments…>
launch() {
  local ID=$1 PID
  shift
  (
    flock -n 9 && refuse_beside || exit 1
    setsid nohup bash "$@" < /dev/null > /dev/null 2>&1 9>&- &
    PID=$!
    echo "$PID $(started_at "$PID") $ID" > "$OUT/running"
  ) 9> "$OUT/lock"
}
# Ends the run that `launch` started, and whatever its session holds; its log says so.
stop_run() {
  local ID PID KIND
  read -r ID PID <<< "$(running)"
  [ -n "$PID" ] || { echo 'nothing runs'; return 1; }
  pkill -TERM -s "$PID"
  for _ in $(seq 20); do pgrep -s "$PID" > /dev/null || break; sleep 1; done
  pkill -KILL -s "$PID"
  KIND=${ID%%-*}
  printf '\n%s-END %s stopped\n' "${KIND^^}" "$ID" >> "$RUNS/$ID.log"
  git worktree remove --force "${TMPDIR:-/tmp}/tas12-copy" 2> /dev/null
  echo "stopped $ID"
}
# Waits while a run goes on.
wait_for_end() { while running > /dev/null; do sleep 5; done; }

# Ended with 0: exactly one line of an end, its own, and the last one. `ended_well <word> <run id>`
ended_well() {
  local LOG=$RUNS/$2.log
  [ "$(grep -ac "^$1-END " "$LOG")" = 1 ] && tail -n 1 "$LOG" | grep -aq "^$1-END $2 exit 0 "
}
end_of() { grep -a "^$1-END $2 " "$RUNS/$2.log" | tail -n 1; }

# The hash of what the tests, the types and the build read, as the files are now. Documents, reports
# and the baseline of the count (TAS12S05 writes it) may change after a run. It leaves the content in
# a second index, INDEX.
code_now() {
  INDEX=$OUT/index
  cp "$(git rev-parse --git-path index)" "$INDEX" && GIT_INDEX_FILE=$INDEX git add -A || exit 1
  CODE=$(GIT_INDEX_FILE=$INDEX git ls-files -s -- packages apps e2e templates tools contracts patches \
    ':(top,glob)*.json' ':(top,glob)*.ts' ':(top,glob)*.yaml' ':(top,glob).*' \
    ':!tools/test/count-baseline.json' | git hash-object --stdin)
}
# The ids of the runs of a kind (verify, accept) on the code CODE, the oldest first.
runs_on_code() {
  local WORD=${1^^}
  grep -lsa "^$WORD-CODE [^ ]* $CODE\$" "$RUNS/$1"-*.log | sed 's#.*/##; s#\.log$##' |
    while read -r ID; do echo "${ID##*-} $ID"; done | sort | cut -d' ' -f2
}
new_id() { echo "$1-$(date -u +%Y%m%dT%H%M%S%3N)"; }
