#!/usr/bin/env bash
# Helper of track TBLK1, run from anywhere. It drops, narrows or repeats nothing: it starts
# commands that do not disturb each other at the same time, and keeps long runs apart from the
# time a single call may take.
#
#   bash autobuild/steps/tblk1.sh lanes '<commands>' '<commands>' ...
#       Runs every argument (one lane, its commands joined with &&) to its end, one after the other,
#       prints the whole output of every lane, exits 1 when one of them failed.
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
#   Order 1031 (docs/DECISIONS.md): a GitHub run of the same code counts as that full verify. The
#   commits of ab.mjs carry `[skip ci]`, so only `publish` starts a run, one per step:
#   bash autobuild/steps/tblk1.sh may-push
#       Exit 0 when a run may be started: no pull request of the lane waits for a machine and this
#       track has no run going. Says what it found; exit 2 when it could not be read.
#   bash autobuild/steps/tblk1.sh publish <step>
#       After the review (TBLK1S09: after the build): asks may-push, commits the reviewed tree with
#       its report, pushes it. That starts the run. GitHub starts none on a conflict with main, so
#       main is merged then (docs/DECISIONS.md keeps both sides). Exit 4: not now, take the local
#       way; 6: the merge needs a hand (it says what), then the same command again.
#   bash autobuild/steps/tblk1.sh github <step>
#       One look at the run of the code as it is now: 0 green, 3 unfinished, 1 red or none, 2 not read.
#   bash autobuild/steps/tblk1.sh await <step>
#       Waits for the end of the step's run, here or on GitHub, at most 7,000 s, with a look every
#       90 s: as github; 5: it has waited 20 minutes for a machine (then `cancel`, and the local way).
#   bash autobuild/steps/tblk1.sh cancel     cancels the unfinished runs of this track's branch
#   While a local run goes, nothing else may use a test database, a browser, a port or many CPUs: the
#   worktrees share erp_test and the machine. `lanes` and `run` wait for its end by themselves.
#   bash autobuild/steps/tblk1.sh accepted
#       Reads the records of the acceptance (TBLK1S09): every suite a pass on this code. A suite the
#       runner stopped on time alone counts only with a run of the same tests to their end.
cd "$(dirname "$0")/../.." || exit 1
what=$1; shift
dir=.tmp/tblk1; mkdir -p "$dir"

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
  elif [ -f "autobuild/reports/$step.review.md" ] && [ "$want" != "$(fp)" ]; then
    # The first run begins after the review: it takes the code as reviewed.
    want=$(fp) || return 1; commit=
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

# ---------- the full verify on GitHub (order 1031) ----------

REPO=Abdes77/System_infra
BRANCH=claude/final-build-tblk1-f
JOBS='static tests_(1) tests_(2) tests_(3) tests_(4) tests_(5) tests_(6) tests_(7) tests_(8) verify browser_(1) browser_(2) browser_(3) second-factor e2e'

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
  # The steps before 31 December had their runs on chain A's branch, of which this one is a copy; a run counts by its code.
  runs=$(ci_runs "$BRANCH" && ci_runs "${BRANCH%-f}") || { echo 'the runs of GitHub could not be read'; return 2; }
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

publish() { # <step>
  local step=$1 phase report subject trailer code
  subject="$step reviewed: the code for its full verify on GitHub"
  phase=$(current "$step" phase)
  if [ "$step" = TBLK1S09 ] && [ "$phase" = build ]; then report=$step.md; subject="$step measured: the code and its readings for the full verify on GitHub"
  elif [ "$phase" = review ]; then report=$step.review.md
  else echo "$step is not in review"; return 1; fi
  [ -s "autobuild/reports/$report" ] || { echo "autobuild/reports/$report is missing: publish comes after it"; return 1; }
  [ "$(git branch --show-current)" = "$BRANCH" ] || { echo "not on $BRANCH"; return 1; }
  alive "verify-$step" && { echo "the full verify of $step runs here: one is enough"; return 1; }
  [ -n "$(gh api "repos/$REPO/pulls?state=open&base=main&head=${REPO%%/*}:$BRANCH" --jq '.[].number')" ] \
    || { echo 'the pull request of this branch into main is not open'; return 1; }
  github; code=$?
  case $code in 0 | 3 | 5) echo 'this code has its run already: nothing is started'; return $code ;; 2) return 2 ;; esac
  [ -z "$RUN" ] || { echo 'this code was red there: repair it, or re-run the failed jobs once; the same code gets no second run'; return 1; }
  may_push; code=$?
  [ $code = 0 ] || { echo 'no run is started now: take the local way, or ask again later'; [ $code = 2 ] && return 2; return 4; }
  if [ "$step" = TBLK1S09 ]; then
    # Main brings other code, and the readings of the acceptance hold for this code only.
    git fetch -q origin main:refs/remotes/origin/main && git merge-tree --write-tree origin/main HEAD > /dev/null 2>&1 \
      || { echo 'the branch conflicts with main, so GitHub starts no run, and main is not merged after the measuring: take the local way'; return 4; }
  fi
  trailer=$(node -e 'const t=JSON.parse(require("fs").readFileSync("autobuild/plan.json","utf8")).commit_trailer||"";process.stdout.write(t.split("\n").filter((l)=>!l.includes("[skip ci]")).join("\n").trim())')
  [ ! -e "$(git rev-parse --git-path MERGE_HEAD)" ] || { echo 'a merge is open: end it first'; return 6; }
  git add -A
  if git diff --cached --quiet; then
    # Never an empty commit to start a run. Only what was committed here and not yet pushed goes out.
    git log --format=%s "origin/$BRANCH..HEAD" | grep -qF "$subject" \
      || { echo 'nothing new to commit: a red run is repaired, or its failed jobs are re-run once'; return 1; }
  else
    git commit -q -m "$subject" -m "$trailer" || { git reset -q; return 1; }
  fi
  with_main "$trailer" || return 6
  case "$(git log -1 --format=%B)" in *'[skip ci]'*) echo 'the last commit says [skip ci], so its push starts no run'; return 1 ;; esac
  git push -q origin "HEAD:refs/heads/$BRANCH" || { echo 'the push failed: give the same command again'; return 1; }
  echo "pushed $(git rev-parse HEAD): GitHub's run begins; next: tblk1.sh await $step"
}

await() { # <step>
  local name=verify-$1 log=$dir/verify-$1.log until=$(( $(date +%s) + 7000 )) code out misses=0 at built
  # A run here that goes, or that has ended on this code, is the one meant.
  at=$(cat "$dir/$name.start" 2> /dev/null); built=$(current "$1" built)
  if alive "$name" || { [ -n "$at" ] && { [ "$at" = "$(fp)" ] || [ "$at" = "$(fp "${built:-HEAD}")" ]; }; }; then
    while ! ended "$name" && alive "$name" && [ "$(date +%s)" -lt "$until" ]; do sleep 15; done
    sleep 1
    grep -aE '^(verify: FAILED|VERIFY-END| *FAIL )' "$log" | awk '!seen[$0]++' | head -n 30
    if ended "$name"; then green "$1"; return; fi
    alive "$name" && { echo 'still running here: give the same command again'; return 3; }
    echo 'the run here was cut off'; return 1
  fi
  while :; do
    out=$(github); code=$?
    # A run appears some seconds after the push, and GitHub may not answer now and then.
    if [ $code = 2 ] || { [ $code = 1 ] && [[ $out == *'no run of GitHub'* ]]; }; then misses=$((misses + 1)); [ $misses -lt 4 ] && code=3; else misses=0; fi
    [ $code = 3 ] && [ "$(date +%s)" -lt "$until" ] || break
    sleep 90
  done
  printf '%s\n' "$out"
  [ $code = 1 ] && red_logs "$(printf '%s\n' "$out" | sed -nE "s/^GitHub's run ([0-9]+) .*/\1/p" | head -n 1)" 2> /dev/null
  return $code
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
  lanes)
    # One lane after the other since 30 December: main now gives the tests all CPUs but one on a
    # session's machine, and beside a second lane 148 cases of 8,820 ran out of time that GitHub
    # had just passed on the same code. The tests get half of the CPUs, as on GitHub; every
    # command, test and limit is the same, and every lane runs to its end.
    idle || exit 75
    export VITEST_MAX_WORKERS=2
    work=$(mktemp -d) || exit 1
    bad=0; n=0; failed=()
    for lane in "$@"; do
      s=$(date +%s); bash -c "$lane" > "$work/$n" 2>&1; c=$?
      echo "lane $((n + 1)): exit $c in $(( $(date +%s) - s )) s" >> "$work/$n"
      [ $c = 0 ] || { bad=1; failed+=("$n"); }
      printf '\n===== lane %s: %s\n' "$((n + 1))" "$lane"; cat "$work/$n"
      n=$((n + 1))
    done
    [ "$n" -gt 0 ] || { echo 'lanes: no command given'; exit 2; }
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
  may-push) may_push ;;
  publish | await)
    [ -n "$1" ] || { echo "$what: which step?"; exit 2; }
    "$what" "$1"
    ;;
  github)
    [ -n "$1" ] || { echo 'github: which step?'; exit 2; }
    [ -n "$(current "$1" phase)" ] || { echo "$1 is not the step in progress"; exit 2; }
    github; code=$?
    [ $code = 5 ] && code=3
    [ $code = 1 ] && [ -n "$RUN" ] && red_logs "$RUN"
    exit $code
    ;;
  cancel) cancel ;;
  verified)
    [ -n "$1" ] || { echo 'verified: which step?'; exit 2; }
    if [ "$(current "$1" phase)" = build ] && [ "$1" != TBLK1S09 ]; then
      # ab.mjs keeps a build whose review failed three times and goes on: without its green run, not here.
      kept=$(node -e 'const s=JSON.parse(require("fs").readFileSync("autobuild/state.json","utf8")).steps;process.stdout.write(Object.keys(s).filter((k)=>s[k].review==="dropped"&&k!=="TBLK1S01").join(" "))') || exit 1
      for k in $kept; do
        green "$k" && ! alive "verify-$k" && continue
        at=$(git log -1 --format=%H --grep="^$k: review")
        [ -n "$at" ] && github "$at" || { echo "$k was kept without a passed review and has no green full verify: nothing is built on it"; exit 1; }
      done
      echo "The full verify of $1 comes after this gate, on GitHub or here. The gate of the review asks for its end."
      exit 0
    fi
    bad=0; name=verify-$1; at=$(cat "$dir/$name.start" 2> /dev/null)
    built=$(current "$1" built); [ "$1" = TBLK1S09 ] && built=HEAD
    if alive "$name"; then echo "the full verify of $1 runs here and has not finished"; bad=1
    elif [ -z "$at" ] || { [ "$at" != "$(fp "${built:-HEAD}")" ] && [ "$at" != "$(fp)" ]; }; then echo "no full verify of the code of $1 was run here"; bad=1
    elif ! green "$1"; then
      echo "the full verify here did not end with exit 0: $dir/$name.log"; bad=1
      grep -aE '^(verify: FAILED|VERIFY-END| *FAIL )' "$dir/$name.log" 2> /dev/null | head -n 40
      # Red here on this very code is not passed over because GitHub was green; one cut off is no result.
      ended "$name" && exit 1
    else echo "full verify of $1 green on $(cat "$dir/$name.commit"): $(grep -a '^VERIFY-END' "$dir/$name.log")"; exit 0; fi
    github; code=$?
    [ $code = 0 ] && exit 0
    [ $code = 1 ] && [ -n "$RUN" ] && red_logs "$RUN"
    # TBLK1S09 measures and changes no code: orders 159 and 1123 let it share the one whole run of
    # TBLK1S08b, only while every file of the code is the same. What it writes in docs/ is read by the
    # phase `check`, which its gate runs beside this.
    if [ "$1" = TBLK1S09 ] && [ "$(fp)" = "$(fp HEAD)" ]; then
      if green TBLK1S08b && ! alive verify-TBLK1S08b && [ "$(cat "$dir/verify-TBLK1S08b.start" 2> /dev/null)" = "$(fp)" ]; then
        echo "the green full verify of TBLK1S08b here is one of this very code: shared"; exit 0
      fi
      for at in $(git log -30 --format=%H --grep='^TBLK1S08b reviewed: the code'); do
        [ "$(fp "$at")" = "$(fp)" ] || continue
        github "$at" && { echo "the green full verify of TBLK1S08b on GitHub is one of this very code: shared"; exit 0; }
      done
    fi
    echo "$1 has no green full verify of its code, neither here nor on GitHub"
    exit 1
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
say(kpi.K6?.value?.shellKb <= 350, `shell ${kpi.K6?.value?.shellKb} kB, at most 350`);
process.exit(bad);
JS
    ;;
  *) echo "unknown: $what"; exit 2 ;;
esac
