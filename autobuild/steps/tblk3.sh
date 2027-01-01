#!/usr/bin/env bash
# Helper of track TBLK3, run from anywhere; made from autobuild/archive/TBLK1/steps/tblk1.sh. It drops,
# narrows or loosens nothing: it starts commands that do not disturb each other at the same time, keeps
# long runs apart from the time one call may take, and reads the whole runs of GitHub.
#
# For everybody:
#   bash autobuild/steps/tblk3.sh static
#       pnpm typecheck, pnpm lint and pnpm check, whole, all three at the same time, each to its end.
#   bash autobuild/steps/tblk3.sh tests <path> ...
#       `pnpm test <paths>`, alone on the machine, every vitest project. When a green whole run holds
#       exactly this code (docs/ included), it says so and counts that run (board order 1031).
#   bash autobuild/steps/tblk3.sh shell
#       pnpm bundle:report, and the size of the first load: at most 2 kB over that of main, never over 350.
#   bash autobuild/steps/tblk3.sh browser
#       The browser suite of this track: green, and its cases at most 25 s together (design section 9).
#   bash autobuild/steps/tblk3.sh run <name> '<command>' [--new]
#       One long command to its end in the background; waits up to 9.5 minutes. The same call again
#       waits on, or shows the end. It starts another run by itself when the code changed since the
#       last one or the last one was cut off; --new starts one in any case.
#   bash autobuild/steps/tblk3.sh ran <name>
#       Fails unless that run ended with exit 0 on the code as it is now.
#
# For the gates:
#   bash autobuild/steps/tblk3.sh whole <carrier>
#       The whole run that <carrier> carries (plan.json, notes; any step with a review may carry one). In
#       the build phase of a step it only says that the run is asked for by the gate of the review. Then it
#       fails unless the run is green: for the carrier itself, and any step from TBLK3S11 on, on exactly
#       this code with docs/; for TBLK3S12 and TBLK3S13 on exactly this code, whichever step carried the
#       run; for the other steps on a commit that holds the carrier. Red, cut off, unfinished,
#       cancelled, skipped and missing all fail. A run here counts because it holds the browser suites
#       too, and never against a run of GitHub on the same code that is red or unfinished.
#   bash autobuild/steps/tblk3.sh reach
#       For a step that may repair any file (TBLK3S10, TBLK3S11): when it changed a package that
#       packages/server uses, the gate of its review also needs a green whole run of exactly its code,
#       because the tests of the server are then its own (order 1263): publish that step before the gate.
#   bash autobuild/steps/tblk3.sh late [<commit>]
#       For TBLK3S11, every repair step after it and TBLK3S12; for the closing with the commit before its
#       merge. Fails when a file that decides whether, how or for whom an operation runs (LATE below)
#       differs from the end of TBLK3S10, or a line `FABLE: <file>: <what>` stands in a report since,
#       until an autobuild/reports/<step>.fable.review.md says `Verdict: pass` and names the fingerprint
#       this command prints. `publish` of these steps asks it.
#   bash autobuild/steps/tblk3.sh accepted
#       Reads the records of the acceptance (TBLK3S12): every suite a pass on this code. A suite the
#       runner stopped on time alone counts only with a run of the same tests to their end.
#
# For the orchestrator (no agent of the track may be at work):
#   bash autobuild/steps/tblk3.sh checks <step>
#       Runs every check of that step in plan.json, as the gate would, each to its end. Before the gate
#       of a third review try it has to be green, because ab.mjs closes the step after a third red gate.
#   bash autobuild/steps/tblk3.sh main-shell
#       Builds the main this branch holds in a worktree and writes the size of its first load into
#       autobuild/steps/tblk3-main-shell, against which `shell` measures. publish does it after a merge.
#   bash autobuild/steps/tblk3.sh may-push
#       Exit 0 when a run may be started: no pull request of the lane waits for a machine and this
#       track has no run going. Says what it found; exit 2 when it could not be read.
#   bash autobuild/steps/tblk3.sh publish <carrier>
#       Asks may-push, commits what is not committed, merges main when the branch conflicts with it, adds
#       a line to autobuild/handoff/TBLK3/RUNS.md in a commit without `[skip ci]` and pushes: that starts
#       the one run. Exit 4: not now, ask again later or take the local way; 6: the merge needs a
#       hand (it says what), then the same command again; 7: `late` refuses; 0, 3 or 5: this code has
#       its run already.
#   bash autobuild/steps/tblk3.sh await <carrier>
#       Waits for the end of that run, here or on GitHub, at most 7,000 s, with a look every 90 s:
#       0 green, 1 red or none, 2 not read, 3 unfinished (the same again), 5: it has waited 20
#       minutes for a machine (then `cancel`, and later again or the local way). Give it as a background
#       command with a timeout of 7,200,000 ms. One that ended without its last line `AWAIT-END` was
#       cut off by the tool and says nothing: give it again.
#   bash autobuild/steps/tblk3.sh look <carrier>       one look at it, with the same exit codes
#   bash autobuild/steps/tblk3.sh start <carrier> [--new]
#       The local way: all that GitHub runs (the whole `pnpm verify`, the browser suite in its three parts,
#       the second-factor and the portal suite) in a git worktree of its own, in the background (over two hours). Nothing
#       heavy may run beside it: `static`, `tests` and `run` wait for its end by themselves.
#   bash autobuild/steps/tblk3.sh cancel     cancels the unfinished runs of this track's branch
cd "$(dirname "$0")/../.." || exit 1
what=$1; shift
dir=.tmp/tblk3; mkdir -p "$dir"

# The first load of the main this branch holds, in kB, built the same way (`main-shell` writes it).
# The file holds the figure and the commit of main it was measured on.
read -r SHELL_MAIN_KB SHELL_MAIN_AT < autobuild/steps/tblk3-main-shell
# What decides whether, how and for whom an operation runs: read on Fable whenever it changes late.
LATE='packages/runtime/src/AppRuntime.tsx apps/client/src/api.ts
packages/runtime/src/render/page-of.ts packages/runtime/src/render/OperationForm.tsx
packages/runtime/src/data/modules-run.ts packages/runtime/src/data/modules-operations.ts
packages/runtime/src/render/once.ts packages/runtime/src/render/OperationsProvider.tsx
packages/runtime/src/render/OperationQuestion.tsx packages/runtime/src/render/OpenPageProvider.tsx
packages/runtime/src/render/BlockTree.tsx packages/runtime/src/actions.ts
packages/builder/src/preview/Preview.tsx packages/builder/src/views-editor/ViewPreview.tsx
apps/client/src/module-call.ts packages/module-registry/src/operation.ts
packages/module-registry/src/modules/members-operations.ts
packages/server/src/operation-actions.ts packages/server/src/config-edit-rules.ts'

# The content of all code, tracked or new, not its times: a deleted file changes it, `touch` does not.
# Without an argument that of this tree, with a commit that of the commit; the two compare.
fp() { listing "$1" | awk -F '\t' '$2 == "autobuild/coord.mjs" || $2 !~ /^(docs|autobuild)\//' | sum; }
# The same with docs/: what a run on GitHub must have had (order 1031).
fpd() { listing "$1" | awk -F '\t' '$2 == "autobuild/coord.mjs" || $2 !~ /^autobuild\//' | sum; }
sum() { local all; all=$(cat); [ -n "$all" ] || return 1; printf '%s\n' "$all" | sha256sum; }
listing() {
  local index
  if [ -n "$1" ]; then
    git -c core.quotepath=off ls-tree -r "$1" | sed -E 's/^([0-9]+) [a-z]+ /\1 /'
  else
    index=$(tree_index) || return 1
    GIT_INDEX_FILE=$index git -c core.quotepath=off ls-files -s | sed -E 's/^([0-9]+ [0-9a-f]+) 0\t/\1\t/'
    rm -f "$index"
  fi
}
tree_index() { # an index of this tree as it is now, beside git's own, which stays as it is
  local index; index=$(mktemp) || return 1
  cp "$(git rev-parse --git-path index)" "$index" && GIT_INDEX_FILE=$index git add -A 2> /dev/null \
    && echo "$index" || { rm -f "$index"; return 1; }
}
same() { [ -f "$dir/$1.start" ] && [ "$(fp)" = "$(cat "$dir/$1.start")" ]; }
alive() { # <name>: its run is still going (the name in the command line tells it from a reused pid)
  local pid; pid=$(cat "$dir/$1.pid" 2> /dev/null) || return 1
  [ -n "$pid" ] && [ -r "/proc/$pid/cmdline" ] && tr '\0' ' ' < "/proc/$pid/cmdline" 2> /dev/null | grep -qF "tblk3-run:$1 "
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
        echo $$ > "$2"; s=$(date +%s); TBLK3_RUN=${0#tblk3-run:} bash -c "$4" >> "$1" 2>&1; c=$?
        echo "$3 exit $c in $(( $(date +%s) - s )) s" >> "$1"; exit $c' \
        "tblk3-run:$name" "$log" "$dir/$name.pid" "$word" "$command" > /dev/null 2>&1 &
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

# ---------- the steps and their whole runs ----------

now() { # <key>: id, phase, ... of the step in progress; nothing between two steps
  node -e 'const c=JSON.parse(require("fs").readFileSync("autobuild/state.json","utf8")).current;process.stdout.write(String((c&&c[process.argv[1]])||""))' "$1"
}
# Every step of plan.json that has a review may carry a whole run, a repair step like TBLK3S11r too.
carrier() {
  node -e 'const s=JSON.parse(require("fs").readFileSync("autobuild/plan.json","utf8")).steps.find((x)=>x.id===process.argv[1]);process.exit(s&&s.review?0:1)' "$1"
}
from11() { # [<step>]: the ids of the plan from TBLK3S11 on; with a step, whether it is one of them
  node -e 'const ids=JSON.parse(require("fs").readFileSync("autobuild/plan.json","utf8")).steps.map((x)=>x.id);const i=ids.findIndex((x)=>x.startsWith("TBLK3S11"));const late=i<0?[]:ids.slice(i);if(process.argv[1])process.exit(late.includes(process.argv[1])?0:1);console.log(late.join("\n"))' "$1"
}
# The commit that started the newest whole run of a carrier.
RUNS='^TBLK3S[0-9]+[a-z0-9]* reviewed: the code for its whole run'
published() { local at; at=$(git log -1 --format=%H --grep="^$1 reviewed: the code for its whole run"); [ -n "$at" ] && echo "$at"; }
quiet() { # no agent is at work: between two steps, or the agent of the review has ended
  local id; id=$(now id)
  [ -z "$id" ] && return 0
  [ "$(now phase)" = review ] && [ -s "autobuild/reports/$id.review.md" ] && return 0
  echo "$id is at work: this comes between two steps, or after the report of its review"; return 1
}
green() { # <carrier>: the last run here was whole and ended with exit 0
  ! alive "whole-$1" && grep -qaE '^RUN-END exit 0 in' "$dir/whole-$1.log" 2> /dev/null \
    && grep -qaE '^verify: pnpm test ok in' "$dir/whole-$1.log" && grep -qx 'WHOLE browser suites ok' "$dir/whole-$1.log"
}
# How the code is compared: `all` with docs/, for a carrier itself; `code` without, for TBLK3S12 and
# S13, which write docs/ only; `holds`: a commit that has the carrier in it, for a later step.
here() { # <carrier> <all, code or holds> [<commit that was red on GitHub>]: a green whole run here
  local f name commit code last
  if [ "$2" = all ]; then code=$(fpd); else code=$(fp); fi
  [ -n "$code" ] || return 1
  last=$(git log -1 --format=%H --grep="^$1: ")
  for f in "$dir"/whole-*.commit; do
    [ -f "$f" ] || continue
    name=$(basename "$f" .commit); name=${name#whole-}; commit=$(cat "$f")
    green "$name" || continue
    # Not the code GitHub found red, but one repaired after it.
    if [ -n "$3" ]; then [ "$(fp "$commit")" != "$(fp "$3")" ] && git merge-base --is-ancestor "$3" "$commit" || continue; fi
    case "$2" in
      all) [ "$(fpd "$commit")" = "$code" ] ;;
      code) [ "$(fp "$commit")" = "$code" ] ;;
      *) false ;;
    esac
    if [ $? = 0 ] || { [ "$2" = holds ] && [ -n "$last" ] && git merge-base --is-ancestor "$last" "$commit"; }; then
      echo "whole run here, browser suites included, green on $commit: $(grep -a '^RUN-END' "$dir/whole-$name.log")"; return 0
    fi
  done
  return 1
}

# Begins the whole verify on this machine; does not wait for its end.
TREE=${TBLK3_WORKTREE:-/home/user/tblk3-verify}
start() { # <carrier> [--new]
  local name=whole-$1 log=$dir/whole-$1.log commit code index n=1
  if alive "$name"; then echo "it is running already: $(cat "$dir/$name.commit")"; return 0; fi
  quiet || return 1
  code=$(fp) || return 1
  github > /dev/null
  [ $? = 1 ] && [ -n "$RUN" ] && { echo "GitHub's run $RUN of this very code is red: repair it, a run here does not count against it"; return 1; }
  if ended "$name" && [ "$(fpd "$(cat "$dir/$name.commit" 2> /dev/null)")" = "$(fpd)" ] && [ "$2" != --new ]; then
    green "$1" && { echo 'green on this code already'; return 0; }
    echo 'red on this very code: repair it first (--new runs it again all the same)'; return 1
  fi
  idle || return 1
  if pgrep -f 'vitest\.mjs run|node tools/verify\.mjs|playwright.* test' > /dev/null; then echo 'tests are running: wait for their end, then give the same command again'; return 1; fi
  commit=$(git rev-parse HEAD)
  if [ "$(fpd)" != "$(fpd HEAD)" ]; then
    # The tree as it is now, as a commit no branch holds.
    index=$(tree_index) || return 1
    commit=$(git commit-tree "$(GIT_INDEX_FILE=$index git write-tree)" -p HEAD -m "$1: the code for its whole verify")
    rm -f "$index"; [ -n "$commit" ] || return 1
  fi
  if [ -f "$log" ]; then while [ -e "$log.$n" ]; do n=$((n + 1)); done; mv "$log" "$log.$n"; fi
  git worktree remove --force "$TREE" 2> /dev/null; git worktree prune
  [ -e "$TREE" ] && { echo "$TREE is there and is no worktree of this repository: not touched"; return 1; }
  git worktree add -q --detach "$TREE" "$commit" || return 1
  : > "$dir/$name.pid"; : > "$log"; echo "$code" > "$dir/$name.start"; echo "$commit" > "$dir/$name.commit"
  nohup setsid bash -c '
    echo $$ > "$2"; s=$(date +%s); cd "$3" || exit 1
    { pnpm install --offline --frozen-lockfile && pnpm verify \
        && node tools/e2e/shard.mjs 1/3 && node tools/e2e/shard.mjs 2/3 && node tools/e2e/shard.mjs 3/3 \
        && pnpm test:second-factor && pnpm test:portal && echo "WHOLE browser suites ok"; } >> "$1" 2>&1; c=$?
    echo "RUN-END exit $c in $(( $(date +%s) - s )) s" >> "$1"; exit $c' \
    "tblk3-run:$name" "$PWD/$log" "$PWD/$dir/$name.pid" "$TREE" > /dev/null 2>&1 &
  for _ in 1 2 3 4 5 6 7 8 9 10; do [ -s "$dir/$name.pid" ] && break; sleep 0.5; done
  echo "the whole verify of $1 runs in $TREE on $commit"
}

ran() { # <name>
  local bad=0 log=$dir/$1.log
  grep -qaE '^RUN-END exit 0 in' "$log" 2> /dev/null || { echo "$log does not end with exit 0"; bad=1; }
  same "$1" || { echo "the code changed after $1 started: run it again"; bad=1; }
  return $bad
}

# ---------- the whole run on GitHub (board order 1031) ----------

REPO=Abdes77/System_infra
BRANCH=claude/final-build-tblk3
JOBS='static tests_(1) tests_(2) tests_(3) tests_(4) tests_(5) tests_(6) tests_(7) tests_(8) verify browser_(1) browser_(2) browser_(3) second-factor portal e2e'

# The runs of `ci` for pull requests from a branch, newest first: id, commit, status, result, begin.
ci_runs() { # <branch>
  gh api "repos/$REPO/actions/runs?branch=$1&event=pull_request&per_page=100" --jq '.workflow_runs[]
    | select(.path == ".github/workflows/ci.yml" and .head_repository.full_name == "'"$REPO"'")
    | [.id, .head_sha, .status, (.conclusion // "-"), .created_at] | @tsv'
}
ci_jobs() { # <run id>: name, status, result, job id
  gh api "repos/$REPO/actions/runs/$1/jobs?filter=latest&per_page=100" \
    --jq '.jobs[] | [(.name | gsub(" "; "_")), .status, (.conclusion // "-"), .id] | @tsv'
}

# One look at a run. 0: every job ended in success; 3: unfinished; 5: unfinished and no job has a
# machine after 20 minutes; 1: a job red, cancelled, skipped or missing; 2: not read.
judge() { # <run id> <status> <begin>
  local jobs name status result id bad=0 seen=' ' started=0 age
  jobs=$(ci_jobs "$1") || { echo "run $1: its jobs could not be read"; return 2; }
  while IFS=$'\t' read -r name status result id; do
    [ -n "$name" ] || continue
    seen="$seen$name "
    # These two are main's alone; in a pull request they are skipped.
    case "$name" in migrate | deploy) [ "$result" = failure ] || continue ;; esac
    [ "$status" = queued ] || [ "$status" = waiting ] || [ "$status" = pending ] || started=1
    if [ "$status" = completed ]; then
      [ "$result" = success ] || { bad=1; echo "run $1: ${name//_/ } $result, job $id"; }
    fi
  done <<< "$jobs"
  if [ "$2" != completed ]; then
    age=$(( ($(date +%s) - $(date -d "$3" +%s)) / 60 ))
    echo "run $1: $2, begun $age minutes ago, $(printf '%s\n' "$jobs" | awk -F '\t' '$2 == "completed"' | wc -l) jobs ended"
    # A red job decides at once, but its log is whole only when the run has ended.
    [ $started = 0 ] && [ "$age" -ge 20 ] && { echo "run $1 has waited $age minutes for a machine"; return 5; }
    return 3
  fi
  for name in $JOBS; do
    case "$seen" in *" $name "*) ;; *) echo "run $1: the job ${name//_/ } is missing"; bad=1 ;; esac
  done
  [ $bad = 0 ] && echo "run $1: every job ended in success"
  return $bad
}
red_logs() { # <run id>: the end of the log of each job that failed by itself
  local name status result id
  while IFS=$'\t' read -r name status result id; do
    [ "$result" = failure ] && [ "$name" != verify ] && [ "$name" != e2e ] || continue
    printf '\n===== %s, job %s\n' "${name//_/ }" "$id"
    gh api "repos/$REPO/actions/jobs/$id/logs" 2> /dev/null | sed -E 's/^[0-9T:.-]+Z //; s/\x1b\[[0-9;]*m//g' > "$dir/job-$id.log"
    # GitHub prints the server's log after the tests: what failed is looked up, then the end of the step.
    { grep -aE '^ *×|verify: FAILED|##\[error\]|^ *[0-9]+\) \[' "$dir/job-$id.log" | awk '!seen[$0]++' | head -n 25
      grep -aE -A 9 '^ *FAIL ' "$dir/job-$id.log" | head -n 50; }
    echo "whole log: $dir/job-$id.log"
  done <<< "$(ci_jobs "$1")"
}

# The newest run of the code (docs/ included) of this tree, or of a commit; a cancelled one is none.
github() { # [commit]
  local want runs id sha status result begin
  want=$(fpd "$1") || return 2
  runs=$(ci_runs "$BRANCH") || { echo 'the runs of GitHub could not be read'; return 2; }
  while IFS=$'\t' read -r id sha status result begin; do
    [ -n "$id" ] && [ "$result" != cancelled ] || continue
    git cat-file -e "$sha^{commit}" 2> /dev/null || continue
    [ "$(fpd "$sha")" = "$want" ] || continue
    RUN=$id; echo "GitHub's run $id on $sha"
    judge "$id" "$status" "$begin"; return
  done <<< "$runs"
  RUN=
  echo "no run of GitHub on this code (docs/ included) that was not cancelled"
  gh api "repos/$REPO/pulls?state=open&head=${REPO%%/*}:$BRANCH" --jq '.[].number' 2> /dev/null | while read -r id; do
    echo "pull request $id: $(gh api "repos/$REPO/pulls/$id" --jq .mergeable_state) (dirty: a conflict with main, and GitHub starts no run)"
  done
  return 1
}

may_push() {
  local lane pr branch id sha status result begin waits bad=0 runs jobs
  git fetch -q origin claude/coord || { echo 'the board could not be read'; return 2; }
  lane=$(git show FETCH_HEAD:state.json | node -e '
    let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
      const lane = JSON.parse(s).lane; if (!Array.isArray(lane)) process.exit(1);
      for (const l of lane) console.log(`${l.pr}\t${l.branch || "-"}`); });') || { echo 'the lane could not be read'; return 2; }
  while IFS=$'\t' read -r pr branch; do
    [ -n "$pr" ] || continue
    [ "$branch" != - ] || branch=$(gh api "repos/$REPO/pulls/$pr" --jq .head.ref) || return 2
    [ "$branch" = "$BRANCH" ] && continue
    runs=$(ci_runs "$branch") || { echo "the runs of $branch could not be read"; return 2; }
    # The newest run of the pull request: an older one is superseded and holds nobody back.
    IFS=$'\t' read -r id sha status result begin <<< "$runs"
    if [ -z "$id" ] || [ "$status" = completed ]; then echo "lane: $pr waits for no machine"; continue; fi
    jobs=$(ci_jobs "$id") || { echo "the jobs of run $id could not be read"; return 2; }
    waits=$(printf '%s\n' "$jobs" | awk -F '\t' '$2 == "queued" || $2 == "waiting" || $2 == "pending"' | wc -l)
    if [ "$waits" -gt 0 ] || [ "$status" != in_progress ]; then
      echo "lane: $pr waits for a machine (run $id, $waits jobs)"; bad=1
    else echo "lane: $pr runs and waits for no machine"; fi
  done <<< "$lane"
  runs=$(ci_runs "$BRANCH") || { echo "the runs of $BRANCH could not be read"; return 2; }
  while IFS=$'\t' read -r id sha status result begin; do
    [ -n "$id" ] && [ "$status" != completed ] && { echo "this track's run $id on $sha is $status"; bad=1; }
  done <<< "$runs"
  [ $bad = 0 ] && echo 'a run may be started'
  return $bad
}

with_main() { # <trailer>: merges main when the branch conflicts with it, and looks at what that brought
  local attributes had
  git fetch -q origin main:refs/remotes/origin/main || { echo 'main could not be read'; return 1; }
  git merge-tree --write-tree origin/main HEAD > /dev/null 2>&1 && return 0
  echo 'the branch conflicts with main: merging main'
  # Both sides of the list of decisions are kept (autobuild/CHAIN.md, rule 4); a local setting, for this merge only.
  attributes=$(git rev-parse --git-path info/attributes); mkdir -p "$(dirname "$attributes")"
  had=$(cat "$attributes" 2> /dev/null); printf '%s\ndocs/DECISIONS.md merge=union\n' "$had" > "$attributes"
  git merge -q --no-ff -m "Merge main into $BRANCH" -m "$1" origin/main > /dev/null 2>&1; local code=$?
  if [ -n "$had" ]; then printf '%s\n' "$had" > "$attributes"; else rm -f "$attributes"; fi
  if [ $code != 0 ]; then
    echo 'these files need a hand (autobuild/CHAIN.md, "Rules that keep parallel tracks from colliding"):'; git diff --name-only --diff-filter=U
    git merge --abort; echo 'the merge was taken back; nothing was pushed'; return 1
  fi
  pnpm install --frozen-lockfile > "$dir/install.log" 2>&1 || { echo "pnpm install failed after the merge: $dir/install.log; nothing was pushed"; return 1; }
  # What main brings most often: a coded screen without its line, a frozen file recorded by both.
  node tools/checks/blocks-first.mjs && node tools/checks/frozen.mjs || { echo 'the merge is committed here and not pushed: repair this, then publish again'; return 1; }
}

publish() { # <carrier>
  local step=$1 trailer code file=autobuild/handoff/TBLK3/RUNS.md
  quiet || return 1
  [ -s "autobuild/reports/$step.review.md" ] || { echo "autobuild/reports/$step.review.md is missing: publish comes after the review"; return 1; }
  [ "$(git branch --show-current)" = "$BRANCH" ] || { echo "not on $BRANCH"; return 1; }
  [ -e "$(git rev-parse --git-path MERGE_HEAD)" ] && { echo 'a merge is open: end it first'; return 6; }
  alive "whole-$step" && { echo "the whole run of $step goes here: one is enough"; return 1; }
  [ -n "$(gh api "repos/$REPO/pulls?state=open&base=main&head=${REPO%%/*}:$BRANCH" --jq '.[].number')" ] \
    || { echo 'the draft pull request of this branch into main is not open'; return 1; }
  if from11 "$step"; then late || return 7; fi
  github; code=$?
  case $code in 0 | 3 | 5) echo 'this code has its run already: nothing is started'; return $code ;; 2) return 2 ;; esac
  [ -z "$RUN" ] || { echo 'this code was red there: repair it, or re-run the failed jobs once; the same code gets no second run'; return 1; }
  may_push; code=$?
  [ $code = 0 ] || { echo 'no run is started now'; [ $code = 2 ] && return 2; return 4; }
  trailer=$(node -e 'const t=JSON.parse(require("fs").readFileSync("autobuild/plan.json","utf8")).commit_trailer||"";process.stdout.write(t.split("\n").filter((l)=>!l.includes("[skip ci]")).join("\n").trim())')
  git add -A
  git diff --cached --quiet || git commit -q -m "$step: what is run whole" -m "$trailer" || { git reset -q; return 1; }
  with_main "$trailer" || return 6
  if [ "$(git merge-base HEAD origin/main)" != "$SHELL_MAIN_AT" ]; then
    echo 'main was merged: its first load is measured'; main_shell || return 6
    git add autobuild/steps/tblk3-main-shell
    # What the merge brought into the files that decide about a run is read like any late change.
    if from11 "$step"; then late || { git diff --cached --quiet || git commit -q -m "$step: the first load of main" -m "$trailer"; return 7; }; fi
  fi
  mkdir -p "$(dirname "$file")"
  [ -f "$file" ] || printf '# Whole runs of track TBLK3 on GitHub\n\n' > "$file"
  echo "- $(date -u +%FT%H:%MZ) $step: the code of $(git rev-parse HEAD)" >> "$file"
  # The last commit of the push, and the only one without [skip ci]: GitHub reads that one.
  git add "$file" && git commit -q -m "$step reviewed: the code for its whole run on GitHub" -m "$trailer" || return 1
  git push -q origin "HEAD:refs/heads/$BRANCH" || { echo 'the push failed: git push, by hand, then await'; return 1; }
  echo "pushed $(git rev-parse HEAD): GitHub's run begins; later: tblk3.sh await $step"
}

look() { # <carrier>
  local at
  at=$(published "$1") || { echo "no whole run of $1 was started on GitHub"; return 1; }
  github "$at"
}

await() { local c; await_ "$1"; c=$?; echo "AWAIT-END $c"; return $c; }
await_() { # <carrier>
  local name=whole-$1 log=$dir/whole-$1.log until=$(( $(date +%s) + 7000 )) code out at misses=0
  # The run here, when it is the newer of the two.
  if alive "$name" || { ended "$name" && { ! published "$1" > /dev/null || [ "$(stat -c %Y "$log")" -gt "$(git log -1 --format=%ct "$(published "$1")")" ]; }; }; then
    while alive "$name" && [ "$(date +%s)" -lt "$until" ]; do sleep 15; done
    sleep 1
    grep -aE '^(verify: FAILED|RUN-END| *FAIL )' "$log" | awk '!seen[$0]++' | head -n 30
    alive "$name" && { echo 'still running here: give the same command again'; return 3; }
    green "$1"; return
  fi
  while :; do
    out=$(look "$1"); code=$?
    # A run appears some seconds after the push, and GitHub may not answer now and then.
    if [ $code = 2 ] || { [ $code = 1 ] && [[ $out == *'no run of GitHub'* ]]; }; then misses=$((misses + 1)); [ $misses -lt 4 ] && code=3; else misses=0; fi
    [ $code = 3 ] && [ "$(date +%s)" -lt "$until" ] || break
    sleep 90
  done
  printf '%s\n' "$out"
  at=$(printf '%s\n' "$out" | sed -nE "s/^GitHub's run ([0-9]+) .*/\1/p" | head -n 1)
  [ $code = 1 ] && [ -n "$at" ] && red_logs "$at" 2> /dev/null
  return $code
}

whole() { # <carrier>
  local at found= code id how=holds
  id=$(now id)
  case "$id" in "$1") how=all ;; TBLK3S12 | TBLK3S13) how=code ;; *) [ -n "$id" ] && from11 "$id" && how=all ;; esac
  if [ "$(now phase)" = build ] && [ $how != code ]; then echo "the whole run of $1 is asked for by the gate of the review of $id"; return 0; fi
  if [ $how = holds ]; then found=$(published "$1")
  else
    # The newest run of exactly this code, whichever step carried it (a repair step after S11 too).
    # What TBLK3S12 and S13 write into docs/ is read by `pnpm check` in their own gates.
    for at in $(git log --format=%H -E --grep="$RUNS"); do
      if [ $how = all ]; then [ "$(fpd "$at")" = "$(fpd)" ]; else [ "$(fp "$at")" = "$(fp)" ]; fi && { found=$at; break; }
    done
  fi
  if [ -n "$found" ]; then
    # GitHub's word on this code comes first. Only when it has no run of it, or a cancelled one, a run
    # here is asked; red, unfinished or not read is never outvoted.
    github "$found"; code=$?
    [ $code = 0 ] && return 0
    if [ $code = 1 ] && [ -n "$RUN" ]; then
      [ $how = holds ] && here "$1" holds "$found" && return 0
      red_logs "$RUN"; return 1
    fi
    [ $code = 1 ] || return $code
  fi
  here "$1" $how && return 0
  if [ $how = holds ]; then echo "no whole run of $1 was started, or it was cancelled: tblk3.sh publish $1"
  else echo "no whole run holds the code as it is now: tblk3.sh publish <the step that changed it last>"; fi
  return 1
}

# Everything from TBLK3S11 on is late: the last reading on Fable before it is the review of TBLK3S10.
late() { # [<commit>]
  local base=$1 hash changed said files id file
  if [ -z "$base" ]; then
    base=$(git log -1 --format=%H -E --grep='^TBLK3S10[a-z0-9]*: review$')
    [ -n "$base" ] || { echo 'late: TBLK3S10 has not closed yet; or name the commit it was before'; return 2; }
  fi
  said=$(for id in $(from11); do cat "autobuild/reports/$id.md" "autobuild/reports/$id.review.md" 2> /dev/null; done | grep '^FABLE:')
  # A file a report names is held by the fingerprint like the others.
  files="$LATE $(printf '%s\n' "$said" | sed -nE 's/^FABLE: *`?([A-Za-z0-9_.@$/-]*[A-Za-z0-9_@$/-]).*/\1/p')"
  hash=$(listing | awk -F '\t' -v files="$(echo $files)" 'BEGIN { n = split(files, a, / +/); for (i = 1; i <= n; i++) in_[a[i]] = 1 } $2 in in_' | sha256sum | cut -c1-16)
  changed=$( { git diff --name-only "$base" -- $files; git ls-files --others --exclude-standard -- $files; } | sort -u)
  [ -z "$changed$said" ] && { echo 'nothing that decides about a run was changed late'; return 0; }
  printf 'to be read on Fable (fingerprint %s):\n%s\n%s\n' "$hash" "$changed" "$said"
  [ -z "$1" ] && [ "$(now phase)" = build ] && [ "$(now id)" != TBLK3S12 ] && { echo 'the gate of the review asks for that reading'; return 0; }
  for file in autobuild/reports/TBLK3S1*.fable.review.md; do
    grep -qx 'Verdict: pass' "$file" 2> /dev/null && grep -qx "Reviewed: $hash" "$file" && { echo "read: $file"; return 0; }
  done
  echo "no autobuild/reports/<step>.fable.review.md says 'Verdict: pass' and 'Reviewed: $hash'"; return 1
}

main_shell() {
  local tree=${TBLK3_WORKTREE:-/home/user/tblk3-verify}-main at kb
  at=$(git merge-base HEAD origin/main) || return 1
  git worktree remove --force "$tree" 2> /dev/null; git worktree prune
  git worktree add -q --detach "$tree" "$at" || return 1
  kb=$(cd "$tree" && pnpm install --offline --frozen-lockfile > /dev/null 2>&1 && pnpm bundle:report > /dev/null 2>&1 \
    && node -p 'JSON.parse(require("fs").readFileSync("apps/client/dist/bundle-report.json","utf8")).shellKb')
  git worktree remove --force "$tree"
  [[ $kb =~ ^[0-9.]+$ ]] || { echo "the first load of main $at could not be measured"; return 1; }
  echo "$kb $at" > autobuild/steps/tblk3-main-shell; echo "first load of main $at: $kb kB"
}

# A green whole run of exactly this code, here or on GitHub, holds every single test.
covered() {
  local f name at code
  code=$(fpd) || return 1
  for at in $(git log -5 --format=%H -E --grep="$RUNS"); do
    [ "$(fpd "$at")" = "$code" ] || continue
    github "$at" && return 0
    # Red or unfinished there: no run here speaks against it, and the tests are run.
    [ -z "$RUN" ] || return 1
  done
  for f in "$dir"/whole-*.commit; do
    [ -f "$f" ] || continue
    name=$(basename "$f" .commit); name=${name#whole-}
    green "$name" && [ "$(fpd "$(cat "$f")")" = "$code" ] && { echo "the whole run here on $(cat "$f")"; return 0; }
  done
  return 1
}

cancel() {
  local id sha status result begin runs
  runs=$(ci_runs "$BRANCH") || return 2
  while IFS=$'\t' read -r id sha status result begin; do
    [ -n "$id" ] && [ "$status" != completed ] || continue
    gh api -X POST "repos/$REPO/actions/runs/$id/cancel" > /dev/null && echo "cancelled this track's run $id on $sha"
  done <<< "$runs"
}

case "$what" in
  static)
    # Three commands that share no file, port or database row, on four CPUs. verify.mjs --only would run
    # the same three, but each call empties .tmp/verify, so they could only go one after another.
    # check works on one CPU at a time and ends last, so the other two leave it the way.
    idle "$TBLK3_RUN" || exit 75
    node tools/db/ensure.mjs || exit 1
    work=$(mktemp -d) || exit 1
    bad=0; failed=(); names=(typecheck lint check); pids=()
    for name in "${names[@]}"; do
      ( s=$(date +%s); [ "$name" = check ] || renice -n 10 -p "$BASHPID" > /dev/null
        pnpm "$name" > "$work/$name" 2>&1; c=$?; echo "pnpm $name: exit $c in $(( $(date +%s) - s )) s" >> "$work/$name"; exit $c ) &
      pids+=($!)
    done
    for n in 0 1 2; do
      wait "${pids[$n]}" || { bad=1; failed+=("${names[$n]}"); }
      tail -n 1 "$work/${names[$n]}"
    done
    # What failed, last, because the gate shows the end of the output.
    for name in "${failed[@]}"; do printf '\nFAILED pnpm %s\n' "$name"; tail -n 60 "$work/$name"; done
    exit $bad
    ;;
  tests)
    [ -n "$1" ] || { echo 'tests: which paths?'; exit 2; }
    for path in "$@"; do [ -e "$path" ] || { echo "tests: there is no $path"; exit 2; }; done
    if [ -z "$TBLK3_FRESH" ] && out=$(covered); then printf '%s\nit holds exactly this code, and every test of: %s\n' "$out" "$*"; exit 0; fi
    idle "$TBLK3_RUN" || exit 75
    node tools/db/ensure.mjs || exit 1
    pnpm test "$@"
    ;;
  shell)
    [ "$(git merge-base HEAD origin/main)" = "$SHELL_MAIN_AT" ] || { echo 'main was merged since its first load was measured: the orchestrator gives `tblk3.sh main-shell` first'; exit 1; }
    pnpm bundle:report && node -e '
      const kb = JSON.parse(require("fs").readFileSync("apps/client/dist/bundle-report.json", "utf8"));
      const most = Math.min(350, Number(process.argv[1]) + 2);
      console.log(`shell ${kb.shellKb} kB, at most ${most} (main ${process.argv[1]} + 2, never over 350)`);
      process.exit(kb.pass && kb.shellKb <= most ? 0 : 1);' "${SHELL_MAIN_KB}"
    ;;
  browser)
    idle "$TBLK3_RUN" || exit 75
    json=$PWD/$dir/browser.json; rm -f "$json"
    PLAYWRIGHT_JSON_OUTPUT_NAME=$json PLAYWRIGHT_JSON_OUTPUT_FILE=$json \
      pnpm test:e2e e2e/blocks-operations.spec.ts e2e/a11y/operations.spec.ts --reporter=list,json || exit 1
    node -e '
      const report = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      const cases = [];
      const names = [];
      const walk = (suite) => {
        for (const spec of suite.specs ?? []) { names.push(spec.file + " " + spec.title); for (const t of spec.tests) for (const r of t.results) cases.push(r); }
        for (const inner of suite.suites ?? []) walk(inner);
      };
      report.suites.forEach(walk);
      const seconds = cases.reduce((sum, r) => sum + r.duration, 0) / 1000;
      const passed = cases.filter((r) => r.status === "passed").length;
      console.log(`${passed} of ${cases.length} cases passed in ${seconds.toFixed(1)} s, at most 25`);
      const missing = ["ask", "confirm", "refuse", "secret", "phone"].filter((w) => !names.some((n) => new RegExp("blocks-operations\\.spec\\.ts " + w + "\\b").test(n)));
      if (!names.some((n) => n.includes("a11y/operations.spec.ts "))) missing.push("the accessibility scan");
      if (missing.length) console.log("missing: " + missing.join(", "));
      process.exit(!missing.length && passed === cases.length && seconds <= 25 ? 0 : 1);' "$json"
    ;;
  run)
    [ -n "$2" ] || { echo "run: a name and a command, please"; exit 2; }
    run "$1" "$2" "$3"
    ;;
  ran) ran "$1" ;;
  may-push) may_push ;;
  late) late "$1" ;;
  main-shell) main_shell ;;
  checks)
    [ -n "$1" ] || { echo 'checks: which step?'; exit 2; }
    bad=0; n=0
    while IFS= read -r -d '' cmd; do
      n=$((n + 1)); printf '\n== %s\n' "$cmd"
      bash -c "$cmd" < /dev/null || { echo "CHECK FAILED: $cmd"; bad=1; }
    done < <(node -e 'const s=JSON.parse(require("fs").readFileSync("autobuild/plan.json","utf8")).steps.find((x)=>x.id===process.argv[1]);for(const c of (s&&s.checks)||[])process.stdout.write((c.cmd||c)+"\0")' "$1")
    [ $n -gt 0 ] || { echo "checks: $1 has none in plan.json"; exit 2; }
    [ $bad = 0 ] && echo "all $n checks of $1 are green"
    exit $bad
    ;;
  reach)
    base=$(now base); [ -n "$base" ] || { echo 'reach: no step is in progress'; exit 2; }
    touched=$({ git diff --name-only "$base" && git ls-files --others --exclude-standard; } \
      | grep -E '^packages/(server|server-admin|config|api-contract|permissions|records|db|formula|workflow|money|jobs|settings-registry|module-registry|api-contract-admin)/') \
      || { echo 'nothing that packages/server or packages/server-admin use was changed'; exit 0; }
    printf 'changed, and used by packages/server or packages/server-admin:\n%s\n' "$touched"
    [ "$(now phase)" = build ] && { echo 'the gate of the review asks for a whole run of this code'; exit 0; }
    covered || { echo "no green whole run holds exactly this code: tblk3.sh publish $(now id), await, then the gate"; exit 1; }
    ;;
  start | publish | await | look | whole)
    # The plan names the carriers (S01, S03, S09, S08, S11); S10 when `reach` asks, a repair step always.
    carrier "$1" || { echo "$what: a step of plan.json that has a review, please"; exit 2; }
    "$what" "$1" "$2"
    ;;
  cancel) cancel ;;
  accepted)
    # The browser suites, with those of accessibility and the second factor, are in the whole run, on
    # GitHub or here: without its green end nothing is accepted.
    whole TBLK3S11 || { echo 'the whole run on this code is not green, so nothing is accepted'; exit 1; }
    node - "$dir" "$SHELL_MAIN_KB" <<'JS'
const { readFileSync } = require('node:fs');
const { execSync, spawnSync } = require('node:child_process');
const dir = process.argv[2];
const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
const code = 1000 * Number(String(execSync('git log -1 --format=%ct HEAD -- packages apps tools e2e templates package.json pnpm-lock.yaml')));
const records = json('docs/acceptance/suites.json');
const kpi = json('autobuild/kpi.json');
const ran = (name) => spawnSync('bash', ['autobuild/steps/tblk3.sh', 'ran', name], { stdio: 'inherit' }).status === 0;
let bad = 0;
const say = (ok, text) => { console.log(`${ok ? 'ok ' : 'NOT'} ${text}`); if (!ok) bad = 1; };
for (const id of ['check:selftest', 'frozen:reviewed', 'e2e-gate:reviewed', 'kpi:k1', 'kpi:k2', 'kpi:k3', 'kpi:k4', 'kpi:k6', 'kpi:k7']) {
  const r = records.find((s) => s.id === id);
  const fresh = !!r && Date.parse(r.at) >= code;
  let ok = fresh && r.result === 'pass';
  let how = '';
  if (fresh && !ok && r.timedOut) {
    how = ', stopped on time; ';
    if (id.startsWith('kpi:')) { ok = ran(id.replace(':', '-')); how += 'alone to its end'; }
  }
  say(ok, `${id} ${r?.result} ${r?.at}${how}`);
}
for (const k of ['K1', 'K2', 'K3', 'K4', 'K6', 'K7']) say(kpi[k]?.pass === true, `${k} ${JSON.stringify(kpi[k]?.value)}`);
say(kpi.K6?.value?.shellKb <= Math.min(350, Number(process.argv[3]) + 2), `shell ${kpi.K6?.value?.shellKb} kB, main ${process.argv[3]} + 2, at most 350`);
process.exit(bad);
JS
    ;;
  *) echo "unknown: $what"; exit 2 ;;
esac
