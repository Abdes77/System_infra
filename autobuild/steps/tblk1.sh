#!/usr/bin/env bash
# Helper of track TBLK1, run from anywhere. It drops, narrows or repeats nothing: it starts
# commands that do not disturb each other at the same time, and keeps long runs apart from the
# time a single call may take.
#
#   bash autobuild/steps/tblk1.sh lanes '<commands>' '<commands>' ...
#       Starts every argument (one lane, its commands joined with &&) at the same time, waits for
#       each by its pid, prints the whole output of every lane, exits 1 when one of them failed.
#       Only for lanes that share no port, no browser database and no build output, and only one of
#       which runs `node tools/verify.mjs --only ...` (each call empties .tmp/verify).
#   bash autobuild/steps/tblk1.sh run <name> '<command>' [--new]
#       One long command to its end in the background; waits up to 9.5 minutes. The same call again
#       waits on, or shows the end. It starts another run by itself when the code changed since the
#       last one or the last one was cut off; --new starts one in any case.
#   bash autobuild/steps/tblk1.sh ran <name>
#       Fails unless that run ended with exit 0 on the code as it is now.
#   bash autobuild/steps/tblk1.sh verify <step> [--new]    the same as run, for `pnpm verify`
#   bash autobuild/steps/tblk1.sh verified <step>
#       Fails unless the report has its line `Verify: exit 0 in <n> s` and, until the review
#       report exists, that run was whole, ended with exit 0 and the code is still the same.
#   bash autobuild/steps/tblk1.sh accepted
#       Reads the records of the acceptance (TBLK1S09): every suite a pass on this code. A suite the
#       runner stopped on time alone counts only with a run of the same tests to their end.
cd "$(dirname "$0")/../.." || exit 1
what=$1; shift
dir=.tmp/tblk1; mkdir -p "$dir"

# The content of all code, tracked or new, not its times: a deleted file changes it, `touch` does not.
fp() {
  { git -c core.quotepath=off ls-files -z -co --exclude-standard -- . ':!docs' ':!autobuild'
    printf 'autobuild/coord.mjs\0'; } | xargs -0 sha256sum 2> /dev/null | sha256sum
}
same() { [ -f "$dir/$1.start" ] && [ "$(fp)" = "$(cat "$dir/$1.start")" ]; }
alive() { # <name>: its run is still going (the name in the command line tells it from a reused pid)
  local pid; pid=$(cat "$dir/$1.pid" 2> /dev/null) || return 1
  [ -n "$pid" ] && [ -r "/proc/$pid/cmdline" ] && tr '\0' ' ' < "/proc/$pid/cmdline" 2> /dev/null | grep -qF "tblk1-run:$1 "
}
ended() { grep -qaE '^(VERIFY|RUN)-END exit' "$dir/$1.log" 2> /dev/null; }

run() { # <name> <command> [--new]
  local name=$1 command=$2 new=$3 log=$dir/$1.log other word=RUN-END
  case "$name" in verify-*) word=VERIFY-END ;; esac
  if alive "$name"; then
    [ "$new" = --new ] && { echo "$name is still running: wait for its end"; return 1; }
  else
    if [ -f "$log" ] && ! ended "$name"; then echo "the last run of $name was cut off: starting another"; new=--new; fi
    if [ -f "$log" ] && ended "$name" && ! same "$name"; then echo "the code changed since the last run of $name: starting another"; new=--new; fi
    if [ "$new" = --new ] || [ ! -f "$log" ]; then
      for other in "$dir"/*.pid; do
        other=$(basename "$other" .pid)
        if alive "$other"; then echo "$other is running: nothing runs beside it, wait for its end"; return 1; fi
      done
      if pgrep -f 'node tools/verify.mjs' > /dev/null; then echo 'a verify is running: wait for its end'; return 1; fi
      : > "$dir/$name.pid"; : > "$log"; fp > "$dir/$name.start"
      nohup setsid bash -c '
        echo $$ > "$2"; s=$(date +%s); bash -c "$4" >> "$1" 2>&1; c=$?
        echo "$3 exit $c in $(( $(date +%s) - s )) s" >> "$1"; exit $c' \
        "tblk1-run:$name" "$log" "$dir/$name.pid" "$word" "$command" > /dev/null 2>&1 &
      for _ in 1 2 3 4 5 6 7 8 9 10; do [ -s "$dir/$name.pid" ] && break; sleep 0.5; done
    fi
  fi
  local until=$(( $(date +%s) + 560 ))
  while ! ended "$name" && alive "$name" && [ "$(date +%s)" -lt "$until" ]; do sleep 3; done
  if [ "$word" = VERIFY-END ]; then grep -aE '^(verify: |VERIFY-END| *FAIL )' "$log" | tail -n 25; else tail -n 25 "$log"; fi
  echo "whole log: $log"
  if ended "$name"; then
    same "$name" || echo 'the code changed while it ran: give the same command again for a new run'
  elif alive "$name"; then echo 'still running: give the same command again'
  else echo 'the run was cut off: give the same command again for a new run'; return 1; fi
}

ran() { # <name>
  local bad=0 log=$dir/$1.log
  grep -qaE '^(VERIFY|RUN)-END exit 0 in' "$log" 2> /dev/null || { echo "$log does not end with exit 0"; bad=1; }
  same "$1" || { echo "the code changed after $1 started: run it again"; bad=1; }
  return $bad
}

case "$what" in
  lanes)
    work=$(mktemp -d) || exit 1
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
  run)
    [ -n "$2" ] || { echo "run: a name and a command, please"; exit 2; }
    run "$1" "$2" "$3"
    ;;
  ran) ran "$1" ;;
  verify)
    [ -n "$1" ] || { echo 'verify: which step?'; exit 2; }
    run "verify-$1" 'pnpm verify' "$2"
    ;;
  verified)
    bad=0
    grep -qE '^Verify: exit 0 in [0-9.]+ s' "autobuild/reports/$1.md" \
      || { echo "the report lacks the line: Verify: exit 0 in <n> s"; bad=1; }
    # The review comes later, perhaps in a new container without .tmp: the run was judged by then.
    [ -f "autobuild/reports/$1.review.md" ] && exit $bad
    ran "verify-$1" || bad=1
    grep -qaE '^verify: pnpm test ok in' "$dir/verify-$1.log" 2> /dev/null || { echo "$dir/verify-$1.log holds no whole run"; bad=1; }
    exit $bad
    ;;
  accepted)
    node - "$dir" <<'JS'
const { readFileSync } = require('node:fs');
const { execSync, spawnSync } = require('node:child_process');
const dir = process.argv[2];
const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
const code = 1000 * Number(String(execSync('git log -1 --format=%ct HEAD -- packages apps tools e2e templates package.json pnpm-lock.yaml')));
const records = json('docs/acceptance/suites.json');
const list = json('tools/accept/suites.json').suites;
const kpi = json('autobuild/kpi.json');
const ran = (name) => spawnSync('bash', ['autobuild/steps/tblk1.sh', 'ran', name], { stdio: 'inherit' }).status === 0;
let bad = 0;
const say = (ok, text) => { console.log(`${ok ? 'ok ' : 'NOT'} ${text}`); if (!ok) bad = 1; };
// The three parts are the whole browser suite (tools/test/e2e-shards.test.ts proves it).
function shards(min) {
  const parts = ['e2e-1', 'e2e-2', 'e2e-3'];
  if (!parts.map(ran).every(Boolean)) return false;
  const count = { passed: 0, other: 0 };
  for (const p of parts)
    for (const m of readFileSync(`${dir}/${p}.log`, 'utf8').replace(/\x1b\[[0-9;]*m/g, '').matchAll(/^\s*(\d+) (passed|failed|flaky|skipped|did not run)\b/gm))
      count[m[2] === 'passed' ? 'passed' : 'other'] += Number(m[1]);
  console.log(`browser suite in three parts: ${count.passed} passed (at least ${min}), ${count.other} not`);
  return count.passed >= min && count.other === 0;
}
for (const id of ['test:e2e', 'test:a11y', 'check:selftest', 'frozen:reviewed', 'e2e-gate:reviewed', 'kpi:k1', 'kpi:k2', 'kpi:k3', 'kpi:k4', 'kpi:k6', 'kpi:k7']) {
  const r = records.find((s) => s.id === id);
  const fresh = !!r && Date.parse(r.at) >= code;
  let ok = fresh && r.result === 'pass';
  let how = '';
  if (fresh && !ok && r.timedOut) {
    how = ', stopped on time; ';
    if (id === 'test:e2e') { ok = shards(list.find((s) => s.id === id).minPassed); how += 'in three parts to their ends'; }
    else if (id.startsWith('kpi:')) { ok = ran(id.replace(':', '-')); how += 'alone to its end'; }
  }
  say(ok, `${id} ${r?.result} ${r?.at}${how}`);
}
for (const k of ['K1', 'K2', 'K3', 'K4', 'K6', 'K7']) say(kpi[k]?.pass === true, `${k} ${JSON.stringify(kpi[k]?.value)}`);
say(kpi.K6?.value?.shellKb <= 346.25, `shell ${kpi.K6?.value?.shellKb} kB, at most 346.25`);
process.exit(bad);
JS
    ;;
  *) echo "unknown: $what"; exit 2 ;;
esac
