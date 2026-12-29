#!/usr/bin/env bash
# Helper of track TBLK1, run from anywhere. It drops, narrows or repeats nothing: it only starts
# commands that do not disturb each other at the same time.
#
#   bash autobuild/steps/tblk1.sh lanes '<commands>' '<commands>' ...
#       Starts every argument (one lane, its commands joined with &&) at the same time, waits for
#       each by its pid, prints the whole output of every lane, exits 1 when one of them failed.
#       Only for lanes that share no port, no browser database and no build output, and only one of
#       which runs `node tools/verify.mjs --only ...` (each call empties .tmp/verify).
#   bash autobuild/steps/tblk1.sh verify <step> [--new]
#       One full `pnpm verify` to its end in the background; waits up to 9.5 minutes. The same
#       command again only waits on, or shows the end. --new starts another run.
#   bash autobuild/steps/tblk1.sh verified <step>
#       Fails unless the report has its line `Verify: exit 0 in <n> s` and, until the review
#       report exists, that run was whole, ended with exit 0 and no code changed after its start.
cd "$(dirname "$0")/../.." || exit 1
what=$1; shift
dir=.tmp/tblk1; mkdir -p "$dir"

case "$what" in
  lanes)
    work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
    pids=(); n=0
    for lane in "$@"; do
      ( s=$(date +%s); bash -c "$lane"; c=$?; echo "lane $((n + 1)): exit $c in $(( $(date +%s) - s )) s"; exit $c ) \
        > "$work/$n" 2>&1 &
      pids+=($!); n=$((n + 1))
    done
    [ "$n" -gt 0 ] || { echo 'lanes: no command given'; exit 2; }
    bad=0; n=0; failed=()
    for lane in "$@"; do
      wait "${pids[$n]}" || { bad=1; failed+=("$n"); }
      printf '\n===== lane %s: %s\n' "$((n + 1))" "$lane"; cat "$work/$n"
      n=$((n + 1))
    done
    # The end of what failed once more, last, because the gate shows the end of the output.
    for n in "${failed[@]}"; do printf '\nFAILED lane %s\n' "$((n + 1))"; tail -n 60 "$work/$n"; done
    exit $bad
    ;;
  verify)
    step=$1; log=$dir/verify-$step.log; mark=$dir/verify-$step.start
    [ -n "$step" ] || { echo 'verify: which step?'; exit 2; }
    if [ "$2" = --new ] || [ ! -f "$log" ]; then
      if pgrep -f 'node tools/verify.mjs' > /dev/null; then echo 'another verify is running: wait for it'; exit 1; fi
      : > "$log"; touch "$mark"
      nohup setsid bash -c '
        s=$(date +%s); pnpm verify >> "$0" 2>&1; c=$?
        echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> "$0"' "$log" > /dev/null 2>&1 &
    fi
    timeout 570 bash -c "until grep -q '^VERIFY-END' '$log'; do sleep 5; done"
    grep -aE '^(verify: |VERIFY-END| *FAIL )' "$log" | tail -n 25
    grep -q '^VERIFY-END' "$log" || echo 'still running: give the same command again'
    ;;
  verified)
    step=$1; log=$dir/verify-$step.log; mark=$dir/verify-$step.start; bad=0
    grep -qE '^Verify: exit 0 in [0-9.]+ s' "autobuild/reports/$step.md" \
      || { echo "the report lacks the line: Verify: exit 0 in <n> s"; bad=1; }
    # The review comes later, perhaps in a new container without .tmp: the run was judged by then.
    [ -f "autobuild/reports/$step.review.md" ] && exit $bad
    grep -qaE '^VERIFY-END exit 0 in' "$log" || { echo "$log does not end with VERIFY-END exit 0"; bad=1; }
    grep -qaE '^verify: pnpm test ok in' "$log" || { echo "$log holds no whole run"; bad=1; }
    while IFS= read -r file; do
      if [ -f "$file" ] && [ "$file" -nt "$mark" ]; then
        echo "$file changed after the full verify started: run it again (--new)"; bad=1
      fi
    done < <(git -c core.quotepath=off ls-files -mo --exclude-standard -- . ':!docs' ':!autobuild')
    exit $bad
    ;;
  *) echo "unknown: $what"; exit 2 ;;
esac
