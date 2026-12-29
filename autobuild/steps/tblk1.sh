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
#   bash autobuild/steps/tblk1.sh start <step>
#       Begins the step's one full `pnpm verify` and comes back: in a git worktree of its own (a
#       fresh checkout of the commit), so that this tree can be read and edited meanwhile. In the
#       review of a step it runs on the commit the build gate made.
#   bash autobuild/steps/tblk1.sh verify <step> [--new]
#       Waits up to 9.5 minutes for that run and shows its end; begins it when there is none or it
#       was cut off. After a red run it takes the code as it is in this tree now, once that was
#       repaired; on unchanged code only --new runs again. Earlier logs are kept beside it.
#   bash autobuild/steps/tblk1.sh verified <step>
#       While a step is built: says that the full verify follows (TBLK1S09 has no review and needs
#       it at once). In its review: fails unless the last run was whole, ended with exit 0 and its
#       code is the step's built code, or the code as the reviewer repaired it. Red, cut off,
#       unfinished and missing all fail.
#   While that run goes, nothing else may use a test database, a browser, a port or many CPUs: the
#   worktrees share erp_test and the machine. `lanes` and `run` wait for its end by themselves.
#   bash autobuild/steps/tblk1.sh accepted
#       Reads the records of the acceptance (TBLK1S09): every suite a pass on this code. A suite the
#       runner stopped on time alone counts only with a run of the same tests to their end.
cd "$(dirname "$0")/../.." || exit 1
what=$1; shift
dir=.tmp/tblk1; mkdir -p "$dir"

# The content of all code, tracked or new, not its times: a deleted file changes it, `touch` does not.
# Without an argument that of this tree, with a commit that of the commit; the two compare.
fp() {
  local index list
  if [ -n "$1" ]; then
    list=$(git -c core.quotepath=off ls-tree -r "$1" | sed -E 's/^([0-9]+) [a-z]+ /\1 /')
  else
    index=$(tree_index) || return 1
    list=$(GIT_INDEX_FILE=$index git -c core.quotepath=off ls-files -s | sed -E 's/^([0-9]+ [0-9a-f]+) 0\t/\1\t/')
    rm -f "$index"
  fi
  [ -n "$list" ] || return 1
  printf '%s\n' "$list" | awk -F '\t' '$2 == "autobuild/coord.mjs" || $2 !~ /^(docs|autobuild)\//' | sha256sum
}
tree_index() { # an index of this tree as it is now, beside git's own, which stays as it is
  local index; index=$(mktemp) || return 1
  cp "$(git rev-parse --git-path index)" "$index" && GIT_INDEX_FILE=$index git add -A 2> /dev/null \
    && echo "$index" || { rm -f "$index"; return 1; }
}
same() { [ -f "$dir/$1.start" ] && [ "$(fp)" = "$(cat "$dir/$1.start")" ]; }
alive() { # <name>: its run is still going (the name in the command line tells it from a reused pid)
  local pid; pid=$(cat "$dir/$1.pid" 2> /dev/null) || return 1
  [ -n "$pid" ] && [ -r "/proc/$pid/cmdline" ] && tr '\0' ' ' < "/proc/$pid/cmdline" 2> /dev/null | grep -qF "tblk1-run:$1 "
}
ended() { grep -qaE '^(VERIFY|RUN)-END exit' "$dir/$1.log" 2> /dev/null; }

# Waits until no other long run goes (up to 9.3 minutes); fails when one still does.
idle() { # [the name that may go on]
  local until=$(( $(date +%s) + 560 )) other busy
  while :; do
    busy=
    for other in "$dir"/*.pid; do
      other=$(basename "$other" .pid)
      [ "$other" != "$1" ] && alive "$other" && busy=$other
    done
    [ -z "$busy" ] && return 0
    [ "$(date +%s)" -ge "$until" ] && { echo "$busy is still running, and nothing heavy runs beside it: give the same command again"; return 1; }
    sleep 3
  done
}

run() { # <name> <command> [--new]
  local name=$1 command=$2 new=$3 log=$dir/$1.log word=RUN-END
  if alive "$name"; then
    [ "$new" = --new ] && { echo "$name is still running: wait for its end"; return 1; }
  else
    if [ -f "$log" ] && ! ended "$name"; then echo "the last run of $name was cut off: starting another"; new=--new; fi
    if [ -f "$log" ] && ended "$name" && ! same "$name"; then echo "the code changed since the last run of $name: starting another"; new=--new; fi
    if [ "$new" = --new ] || [ ! -f "$log" ]; then
      idle "$name" || return 1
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
  tail -n 25 "$log"
  echo "whole log: $log"
  if ended "$name"; then
    same "$name" || echo 'the code changed while it ran: give the same command again for a new run'
  elif alive "$name"; then echo 'still running: give the same command again'
  else echo 'the run was cut off: give the same command again for a new run'; return 1; fi
}

# ---------- the full verify of a step, in a worktree of its own ----------

TREE=${TBLK1_WORKTREE:-/home/user/tblk1-verify}
current() { # <key>: phase or built, of the step in progress when it is <step>
  node -e 'const c=JSON.parse(require("fs").readFileSync("autobuild/state.json","utf8")).current;process.stdout.write(String((c&&c.id===process.argv[1]&&c[process.argv[2]])||""))' "$1" "$2"
}
green() { # <step>: the last run was whole and ended with exit 0
  grep -qaE '^VERIFY-END exit 0 in' "$dir/verify-$1.log" 2> /dev/null && grep -qaE '^verify: pnpm test ok in' "$dir/verify-$1.log"
}

# Begins the full verify when it is needed; does not wait for its end.
start() { # <step> [--new]
  local step=$1 name=verify-$1 new=$2 log=$dir/verify-$1.log phase built commit want last n=1 index
  if alive "$name"; then echo "the full verify of $step is running: $(cat "$dir/$name.commit")"; return 0; fi
  phase=$(current "$step" phase)
  if [ "$step" = TBLK1S09 ]; then built=HEAD
  elif [ "$phase" = review ]; then built=$(current "$step" built); [ -n "$built" ] || built=HEAD
  else echo "$step is not in review: its full verify begins when the gate has committed what was built"; return 1; fi
  last=$(cat "$dir/$name.start" 2> /dev/null)
  want=$(fp "$built") || return 1; commit=$built
  if [ -n "$last" ] && ended "$name"; then
    if green "$step"; then
      # A green run of the built code, or of the code as repaired, stands.
      if [ "$last" = "$want" ] || [ "$last" = "$(fp)" ]; then [ "$new" = --new ] || return 0; fi
    else
      # After a red one what is in this tree now is judged: the repair, or the same code again.
      want=$(fp) || return 1
      if [ "$last" = "$want" ] && [ "$new" != --new ]; then return 0; fi
      if [ "$want" != "$(fp "$built")" ]; then commit=; fi
    fi
  elif [ -f "$log" ]; then
    echo "the last full verify of $step was cut off: starting another"
    # It ran on the repaired code: the next one does too.
    if [ -n "$last" ] && [ "$last" != "$want" ]; then want=$(fp) || return 1; commit=; fi
  fi
  if [ "$step" = TBLK1S09 ] && [ "$(fp)" != "$(fp HEAD)" ]; then echo 'TBLK1S09 changes no code, but the code of this tree differs from the last commit'; return 1; fi
  idle || return 1
  if pgrep -f 'vitest\.mjs run|node tools/verify\.mjs|playwright.* test' > /dev/null; then echo 'tests are running: wait for their end, then give the same command again'; return 1; fi
  if [ -z "$commit" ]; then
    # The tree as it is now, as a commit no branch holds.
    index=$(tree_index) || return 1
    commit=$(git commit-tree "$(GIT_INDEX_FILE=$index git write-tree)" -p HEAD -m "$step: the repaired code, for its full verify")
    rm -f "$index"; [ -n "$commit" ] || return 1
  fi
  commit=$(git rev-parse "$commit") || return 1
  [ "$(fp "$commit")" = "$want" ] || { echo 'the code changed just now: give the same command again'; return 1; }
  if [ -f "$log" ]; then while [ -e "$log.$n" ]; do n=$((n + 1)); done; mv "$log" "$log.$n"; fi
  git worktree remove --force "$TREE" 2> /dev/null; git worktree prune
  [ -e "$TREE" ] && { echo "$TREE is there and is no worktree of this repository: not touched"; return 1; }
  git worktree add -q --detach "$TREE" "$commit" || return 1
  : > "$dir/$name.pid"; : > "$log"; echo "$want" > "$dir/$name.start"; echo "$commit" > "$dir/$name.commit"
  nohup setsid bash -c '
    echo $$ > "$2"; s=$(date +%s); cd "$3" || exit 1
    { pnpm install --offline --frozen-lockfile && pnpm verify; } >> "$1" 2>&1; c=$?
    echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> "$1"; exit $c' \
    "tblk1-run:$name" "$PWD/$log" "$PWD/$dir/$name.pid" "$TREE" > /dev/null 2>&1 &
  for _ in 1 2 3 4 5 6 7 8 9 10; do [ -s "$dir/$name.pid" ] && break; sleep 0.5; done
  echo "the full verify of $step runs in $TREE on $commit"
}

verify() { # <step> [--new]
  local name=verify-$1 log=$dir/verify-$1.log until=$(( $(date +%s) + 560 ))
  start "$1" "$2" || return 1
  while ! ended "$name" && alive "$name" && [ "$(date +%s)" -lt "$until" ]; do sleep 3; done
  grep -aE '^(verify: |VERIFY-END| *FAIL )' "$log" | tail -n 25
  echo "test files done: $(sed 's/\x1b\[[0-9;]*m//g' "$log" | grep -acE '^ *(✓|❯|×) .*\.test\.tsx? \('); whole log: $log"
  if ended "$name"; then green "$1"
  elif alive "$name"; then echo 'still running: give the same command again'; return 3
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
    idle || exit 75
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
  start | verify)
    [ -n "$1" ] || { echo "$what: which step?"; exit 2; }
    "$what" "$1" "$2"
    ;;
  verified)
    [ -n "$1" ] || { echo 'verified: which step?'; exit 2; }
    if [ "$(current "$1" phase)" = build ] && [ "$1" != TBLK1S09 ]; then
      # ab.mjs keeps a build whose review failed three times and goes on: without its green run, not here.
      kept=$(node -e 'const s=JSON.parse(require("fs").readFileSync("autobuild/state.json","utf8")).steps;process.stdout.write(Object.keys(s).filter((k)=>s[k].review==="dropped"&&k!=="TBLK1S01").join(" "))') || exit 1
      for k in $kept; do
        green "$k" && ! alive "verify-$k" || { echo "$k was kept without a passed review and has no green full verify: nothing is built on it"; exit 1; }
      done
      echo "The full verify of $1 begins when this gate has committed it: tblk1.sh start $1. The gate of the review asks for its end."
      exit 0
    fi
    bad=0; name=verify-$1; at=$(cat "$dir/$name.start" 2> /dev/null)
    alive "$name" && { echo "the full verify of $1 has not finished"; bad=1; }
    green "$1" || { echo "no whole full verify of $1 with exit 0: $dir/$name.log"; grep -aE '^(verify: FAILED|VERIFY-END| *FAIL )' "$dir/$name.log" 2> /dev/null | head -n 40; bad=1; }
    built=$(current "$1" built); [ "$1" = TBLK1S09 ] && built=HEAD
    if [ -z "$at" ] || { [ "$at" != "$(fp "${built:-HEAD}")" ] && [ "$at" != "$(fp)" ]; }; then
      echo "the last full verify is not one of the code of $1"; bad=1
    fi
    [ $bad = 0 ] && echo "full verify of $1 green on $(cat "$dir/$name.commit"): $(grep -a '^VERIFY-END' "$dir/$name.log")"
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
