#!/bin/bash
# first.sh <id> <sha>: starts the local whole run beside GitHub's run on the commit; ends at the first green, or when both are red or gone.
cd /home/user/System_infra; S=/tmp/claude-0/s/549226444009/scratchpad; ID=$1; SHA=$2; R=repos/Abdes77/System_infra; LOG=/tmp/$ID-verify.log
pnpm exec tsx tools/db/prune-test-tenants.mjs --all 2>&1 | tail -1
[ "$3" = resume ] || rm -f $LOG; setsid node autobuild/steps/timpc-checks.mjs whole $ID $3 $4 > /dev/null 2>&1 & sleep 5
P=$(pgrep -f "[t]impc-checks.mjs whole $ID"); gh=open; queued=0
stoplocal() { [ -n "$P" ] && kill -0 $P 2>/dev/null && kill -TERM -- -$(ps -o pgid= $P | tr -d ' ') && echo "local run stopped"; }
while :; do
  if [ $gh = open ]; then
    j=$(gh api "$R/commits/$SHA/check-runs?per_page=100" --jq '[.check_runs[]|select(.app.slug=="github-actions" and .name!="deploy" and .name!="migrate")]|"\(length) \([.[]|select(.status!="completed")]|length) \([.[]|select(.status=="completed" and .conclusion!="success")]|length) \([.[]|select(.status=="in_progress" or .status=="completed")]|length)"' 2>/dev/null)
    read -r n o bad began <<< "$j"
    if [ -n "$began" ]; then
      if [ "$bad" -gt 0 ]; then gh=red; echo "GITHUB RED"; gh api "$R/commits/$SHA/check-runs?per_page=100" --jq '.check_runs[]|select(.conclusion!="success" and .status=="completed")|[.id,.name,.conclusion]|@tsv'
      elif [ "$n" -ge 15 ] && [ "$o" = 0 ]; then echo "GITHUB GREEN"; stoplocal; exit 0
      elif [ "$began" = 0 ]; then queued=$((queued+1)); fi
      if [ $gh = open ]; then
        w=$(sed 's/^wait) for i in $(seq 90)/wait) for i in 1/; s/sleep 60; done/done/' $S/lane.sh | bash -s wait)
        if [ "$w" != clear ] || [ $queued -ge 20 ]; then $S/cancel.sh; gh=gone; echo "own GitHub run given up (lane: $w, minutes queued: $queued)"; fi
      fi
    fi
  fi
  if ! kill -0 $P 2>/dev/null; then
    [ "$(tail -n1 $LOG)" = "exit 0" ] && { echo "LOCAL GREEN"; grep -E "^(part .*again|RED|seconds)" $LOG; $S/cancel.sh; exit 0; }
    grep -E "^(start|part|RED|seconds|exit)" $LOG; [ $gh != open ] && { echo "BOTH RED OR GONE"; exit 1; }
  fi
  sleep 60
done
