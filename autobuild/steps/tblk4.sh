#!/usr/bin/env bash
# Helper of track TBLK4. It drops, narrows and loosens nothing: it keeps long commands apart from the
# time one call may take and does not repeat what was green on exactly this code. Two prints name code:
# `fpd` every file but autobuild/, `fp` that without docs/. Every reuse asks for `fpd`, what `pnpm check`
# holds against main also for main's commit; only `share` and the runs of the acceptance ask for `fp`.
# For the plan's checks:
#   gate <paths...>     all tests under the paths, beside typecheck, lint and check; what was green on
#                       this very code, alone or in a whole run, is held
#   static              typecheck, lint and check alone
#   whole <step> [share]  a whole green `pnpm verify` of this code, here (`run whole 'pnpm verify'`) or on
#                       GitHub. Before the review of a step it only says that the run comes after it
#   green <step>        the code that step ended with had its whole green run
#   touched '<regex>'   the step in progress changed such a file (also 0 when that cannot be told)
#   shell               the client's first load: at most 2.0 kB over main's figure and never over 350
#   cases <file>        every test name the file had when the step began is still in it
#   judged              the newest report with `Reviewed: <commit>` passed, and no file of ACCESS changed since
#   accepted <ids...>   `pnpm accept:run` passed each suite on this code; one stopped on time alone counts
#                       with `run <id> ...` to its end
# For everybody: run <name> '<cmd>' (in the background; waits 9.5 minutes; 3: the same call again waits on)
# For the track session: lane | publish <step> | await | main-shell (after each merge of main)
cd "$(dirname "$0")/../.." || exit 1
D=.tmp/tblk4; mkdir -p "$D/ok"; B=claude/final-build-tblk4; O=Abdes77/System_infra; R=repos/$O
FIGURE=autobuild/steps/tblk4-main-shell
# What decides or carries who may read or write a setting, or who sees which page (PLAN_REVIEW C3).
ACCESS=(packages/module-registry/src/{catalogue.ts,catalogue-settings.ts,catalogue.json,settings}
  packages/settings-registry/src/{bound,define}.ts tools/modules/{catalogue,settings-entries}.ts tools/checks/module-catalogue.mjs
  apps/client/src/{module-call.ts,api.ts,device.ts,gate.ts,screens.tsx,page-data.ts,pages/index.ts,pages/module_settings.json}
  'apps/client/src/screens/settings.modules.$module.tsx' apps/client/src/views/settings/module-settings
  packages/runtime/src/data/{module-settings.ts,module-settings,modules.ts,modules,RuntimeDataProvider.tsx} packages/runtime/src/standard
  packages/runtime/src/render/{PageView,context}.tsx packages/blocks/src/{modules.ts,blocks/settings}
  packages/server/src/{settings-module,procedures/settings.ts,general-blocks.ts,config-edit-rules.ts,shell/settings.ts,personal/settings.ts}
  packages/builder/src/{standard-pages,forms/settings-pickers.tsx})
what=$1; shift

files() { # [commit]: mode, content and path of every file, tracked or new
  if [ -n "$1" ]; then git -c core.quotepath=off ls-tree -r "$1" | sed -E 's/^([0-9]+) [a-z]+ /\1 /'; return; fi
  local i; i=$(mktemp) || return 1
  cp "$(git rev-parse --git-path index)" "$i"; GIT_INDEX_FILE=$i git add -A 2> /dev/null
  GIT_INDEX_FILE=$i git -c core.quotepath=off ls-files -s | sed -E 's/^([0-9]+ [0-9a-f]+) 0\t/\1\t/'; rm -f "$i"
}
fp() { files "$1" | awk -F '\t' '$2 !~ /^(docs|autobuild)\//' | sha256sum | cut -c1-20; }
fpd() { files "$1" | awk -F '\t' '$2 !~ /^autobuild\//' | sha256sum | cut -c1-20; }
main() { git rev-parse -q --verify refs/remotes/origin/main; }
now() { node -e 'try{const c=JSON.parse(require("fs").readFileSync("autobuild/state.json","utf8")).current||{};process.stdout.write(String(c[process.argv[1]]||""))}catch{}' "$1"; }
reviewed() { node -e 'process.exit(JSON.parse(require("fs").readFileSync("autobuild/plan.json","utf8")).steps.find((s)=>s.id===process.argv[1])?.review?0:1)' "$1"; }
# origin/main as it is, without moving the name the checks compare with.
fetch() { git fetch -q --refmap= origin "+refs/heads/$1:refs/tblk4/${1##*/}"; }

alive() { local p; p=$(cat "$D/$1.pid" 2> /dev/null) && [ -n "$p" ] && { tr '\0' ' ' < "/proc/$p/cmdline"; } 2> /dev/null | grep -qF "tblk4-run:$1 "; }
ended() { grep -qa '^RUN-END exit' "$D/$1.log" 2> /dev/null; }
same() { [ "$(cat "$D/$1.fp" 2> /dev/null)" = "$(fp)" ]; }
ran() { ended "$1" && same "$1" && grep -qax 'RUN-END exit 0' "$D/$1.log"; }
run() { # <name> <command>
  local until=$(( $(date +%s) + 560 )) other
  if ! alive "$1" && ! { ended "$1" && same "$1" && { [ "$1" != whole ] || [ "$(cat "$D/whole.fpd")" = "$(fpd)" ]; }; }; then
    for other in "$D"/*.pid; do other=$(basename "$other" .pid); alive "$other" && { echo "$other is running: wait for its end"; return 3; }; done
    fp > "$D/$1.fp"; fpd > "$D/$1.fpd"; main > "$D/$1.main"; : > "$D/$1.log"; : > "$D/$1.pid"
    nohup setsid bash -c 'echo $$ > "$2"; bash -c "$3" >> "$1" 2>&1; echo "RUN-END exit $?" >> "$1"' \
      "tblk4-run:$1" "$D/$1.log" "$D/$1.pid" "$2" > /dev/null 2>&1 &
    sleep 1
  fi
  while alive "$1" && [ "$(date +%s)" -lt "$until" ]; do sleep 3; done
  tail -n 25 "$D/$1.log"; echo "whole log: $D/$1.log"
  alive "$1" && { echo 'still running: give the same command again'; return 3; }
  ran "$1"
}

runs() { # <branch>: its runs of ci for pull requests, newest first: id, commit, status, result, begin
  gh api "$R/actions/runs?branch=$1&event=pull_request&per_page=50" --jq '.workflow_runs[]
    | select(.path == ".github/workflows/ci.yml" and .head_repository.full_name == "'$O'")
    | [.id, .head_sha, .status, (.conclusion // "-"), .created_at] | @tsv'
}
jobs() { gh api "$R/actions/runs/$1/jobs?filter=latest&per_page=100" --jq '.jobs[] | [.name, .status, (.conclusion // "-"), .id] | @tsv'; }
hub() { # [share] [commit]. 0: green; 1: red; 3: unfinished; 5: no machine after 20 minutes; 2: none, or not read
  local of=fpd want id sha status result begin list all; [ "$1" = share ] && of=fp; want=$($of "$2")
  all=$(runs "$B") || { echo 'the runs of GitHub could not be read'; return 2; }
  while IFS=$'\t' read -r id sha status result begin; do
    [ -n "$id" ] && [ "$result" != cancelled ] && git cat-file -e "$sha^{commit}" 2> /dev/null && [ "$($of "$sha")" = "$want" ] || continue
    # GitHub tests the merge with the main of that moment: only a commit that held it was tested itself.
    fetch main && TESTED=$(git rev-list -1 --first-parent --before="$begin" refs/tblk4/main) && [ -n "$TESTED" ] \
      && git merge-base --is-ancestor "$TESTED" "$sha" || { echo "run $id tested a main that $sha does not hold: it does not count"; continue; }
    list=$(jobs "$id") || return 2
    echo "GitHub's run $id on $sha: $status $result"
    if [ "$status" != completed ]; then
      printf '%s\n' "$list" | grep -qE $'\t(in_progress|completed)\t' || [ $(( $(date +%s) - $(date -d "$begin" +%s) )) -lt 1200 ] \
        || { echo 'it has waited 20 minutes for a machine'; return 5; }
      return 3
    fi
    # `verify` and `e2e` are green only when every job they stand for is.
    [ "$(printf '%s\n' "$list" | grep -cE $'^(verify|e2e)\tcompleted\tsuccess\t')" = 2 ] && return 0
    printf '%s\n' "$list" | grep -vE $'\t(success|skipped)\t'; echo "a log: gh api $R/actions/jobs/<id>/logs"; return 1
  done <<< "$all"
  echo 'GitHub has no run of this code that counts'; return 2
}
whole() { # [share]: as `hub`, by either way; a green one is remembered
  local c print; print=$(fpd); TESTED=
  [ -e "$D/ok/whole.$print" ] && { echo 'whole run green on this very code'; return 0; }
  [ "$1" = share ] && [ -e "$D/ok/share.$(fp)" ] && { echo 'whole run green on this code; docs/ alone changed since'; return 0; }
  if ended whole && [ "$(cat "$D/whole.fpd")" = "$print" ]; then
    # Red here on this very code is not passed over because GitHub was green.
    ran whole || { echo "red here on this very code: $D/whole.log"; return 1; }
    TESTED=$(cat "$D/whole.main"); c=0; echo 'whole run green here'
  else hub "$1"; c=$?; fi
  if [ $c = 0 ]; then
    : > "$D/ok/share.$(fp)"
    [ "$1" = share ] || : > "$D/ok/whole.$print"
    [ "$1" = share ] || : > "$D/ok/static.$print.$TESTED"
  fi
  return $c
}

static() {
  local key; key=$D/ok/static.$(fpd).$(main); [ -e "$key" ] && { echo 'typecheck, lint and check: green on this very code and main'; return 0; }
  if (pnpm typecheck && pnpm lint && pnpm check) > "$D/static.log" 2>&1; then : > "$key"; echo 'typecheck, lint and check: green'
  else grep -aE 'error|✗|×|FAIL|:[0-9]+:' "$D/static.log" | head -n 30; tail -n 40 "$D/static.log"; echo "typecheck, lint or check is red: $D/static.log"; return 1; fi
}
tests() { # <log> <workers, or empty for the repository's own number> <paths...>
  local log=$D/$1.log w=$2 key; shift 2; [ $# -gt 0 ] || return 0
  key=$D/ok/tests.$(printf '%s\n' "$(fpd)" "$@" | sha256sum | cut -c1-20); [ -e "$key" ] && { echo "tests green on this very code: $*"; return 0; }
  # Cases that met their 5 s here once get two workers from then on; no limit changes.
  [ -e "$D/two" ] && w=2
  if env ${w:+VITEST_MAX_WORKERS=$w} pnpm test "$@" > "$log" 2>&1; then : > "$key"; tail -n 6 "$log"
  else grep -qa 'timed out in' "$log" && : > "$D/two"; grep -aE -A 12 '^ *FAIL ' "$log" | head -n 80; tail -n 8 "$log"; echo "tests are red: $log"; return 1; fi
}

lane() { # 0: no pull request of the lane waits for a machine; 1: one does; 2: not read
  local list pr br id sha status rest all waits bad=0
  fetch claude/coord && list=$(git show refs/tblk4/coord:state.json | node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>{for(const l of JSON.parse(s).lane.filter((x)=>x.pr))console.log(l.pr,l.branch||"-")})') || { echo 'the lane could not be read'; return 2; }
  while read -r pr br; do
    [ -n "$pr" ] && [ "$br" != "$B" ] || continue
    [ "$br" != - ] || br=$(gh api "$R/pulls/$pr" --jq .head.ref) || return 2
    all=$(runs "$br") || return 2; IFS=$'\t' read -r id sha status rest <<< "$all"
    [ -n "$id" ] && [ "$status" != completed ] || continue
    waits=$(jobs "$id") || return 2; waits=$(printf '%s\n' "$waits" | grep -cE $'\t(queued|waiting|pending)\t')
    [ "$waits" = 0 ] && [ "$status" = in_progress ] || { echo "lane: pull request $pr waits for a machine (run $id)"; bad=1; }
  done <<< "$list"
  return $bad
}
publish() { # <step>. 0: pushed, or has its run; 1: red or refused; 4: take the local way; 6: merge main first
  local report=autobuild/reports/$1.md id status rest c; reviewed "$1" && report=autobuild/reports/$1.review.md
  [ "$(git branch --show-current)" = "$B" ] && [ -s "$report" ] || { echo "not on $B, or $report is missing"; return 1; }
  whole; c=$?; case $c in
    0 | 3) echo 'this code has its run'; return 0 ;; 5) return 4 ;;
    1) echo 'red on this very code: repair it, or run its failed jobs once more; the same code gets no second run'; return 1 ;;
  esac
  [ -n "$(gh api "$R/pulls?state=open&base=main&head=${O%%/*}:$B" --jq '.[].number')" ] || { echo 'no open pull request of this branch into main'; return 4; }
  lane || return 4
  git add -A; git diff --cached --quiet || git commit -q -m "$1 reviewed: the code for its whole run" -m "$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync("autobuild/plan.json","utf8")).commit_trailer.replace("[skip ci]","").trim())')" || return 1
  fetch main && git merge-base --is-ancestor refs/tblk4/main HEAD || { echo 'committed here, not pushed: main is not in HEAD; merge it (plan note MERGING MAIN), then publish again'; return 6; }
  case "$(git log -1 --format=%B)" in *'[skip ci]'*) echo 'the last commit says [skip ci] and nothing is new: no run would start'; return 1 ;; esac
  while IFS=$'\t' read -r id _ status rest; do
    [ -n "$id" ] && [ "$status" != completed ] && gh api -X POST "$R/actions/runs/$id/cancel" > /dev/null && echo "cancelled this branch's older run $id"
  done <<< "$(runs "$B")"
  git push -q origin "HEAD:refs/heads/$B" && echo "pushed $(git rev-parse HEAD); next: await"
}

case $what in
  static) static ;;
  gate)
    whole > /dev/null 2>&1 && { echo 'the tests are held by a whole green run of this very code'; static; exit; }
    node tools/db/ensure.mjs > /dev/null || exit 1
    early=(); late=()
    for p in "$@"; do case $p in packages/server* | packages/api-contract* | packages/permissions* | tools/*) late+=("$p") ;; *) early+=("$p") ;; esac; done
    static > "$D/static.out" 2>&1 & lane=$!
    tests browser 2 "${early[@]}"; a=$?
    wait $lane; b=$?; cat "$D/static.out"
    tests server '' "${late[@]}"; c=$?
    [ $a = 0 ] && [ $b = 0 ] && [ $c = 0 ] ;;
  whole)
    [ "$(now id)" = "$1" ] && [ "$(now phase)" = build ] && reviewed "$1" && { echo "the whole run of $1 comes after its review, before the gate of the review"; exit 0; }
    whole "$2" ;;
  green)
    c=$(git log -1 --format=%H --grep="^$1: "); [ -n "$c" ] || { echo "$1 has no commit"; exit 1; }
    [ -e "$D/ok/whole.$(fpd "$c")" ] && { echo "$1 ended with a whole green run"; exit 0; }
    hub '' "$c" && : > "$D/ok/whole.$(fpd "$c")" ;;
  touched)
    base=$(now base); [ -n "$base" ] && git cat-file -e "$base^{commit}" 2> /dev/null || exit 0
    { git diff --name-only "$base"; git ls-files -o --exclude-standard; } | grep -qE "$1" ;;
  base) now base ;;
  shell)
    read -r at kb < "$FIGURE"; [ "$at" = "$(git merge-base origin/main HEAD)" ] || { echo "$FIGURE is not of the main this branch holds: the track session renews it (main-shell)"; exit 1; }
    pnpm bundle:report > "$D/bundle.log" 2>&1 || { tail -n 20 "$D/bundle.log"; exit 1; }
    node -e 'const r=JSON.parse(require("fs").readFileSync("apps/client/dist/bundle-report.json","utf8"));const m=Number(process.argv[1]);const over=Math.round((r.shellKb-m)*100)/100;console.log(`shell ${r.shellKb} kB, main ${m}: ${over} over it; at most 2.0, and never over 350`);process.exit(r.pass&&m>0&&over<=2&&r.shellKb<=350?0:1)' "$kb" ;;
  main-shell)
    at=$(git merge-base origin/main HEAD); t=$(mktemp -d) && git worktree add -q --detach "$t/main" "$at" || exit 1
    (cd "$t/main" && pnpm install --offline --frozen-lockfile && pnpm bundle:report) > "$D/bundle.log" 2>&1 \
      && kb=$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).shellKb))' "$t/main/apps/client/dist/bundle-report.json")
    git worktree remove --force "$t/main"; [ -n "$kb" ] && echo "$at $kb" | tee "$FIGURE" ;;
  cases)
    git show "$(now base):$1" | node -e '
      const names=(s)=>[...s.matchAll(/\b(?:it|test)(?:\.each\([\s\S]*?\))?\(\s*(["\x27`])((?:\\.|(?!\1)[\s\S])*?)\1/g)].map((m)=>m[2]);
      const fs=require("fs");const was=names(fs.readFileSync(0,"utf8"));const is=new Set(names(fs.readFileSync(process.argv[1],"utf8")));
      const gone=was.filter((n)=>!is.has(n));console.log(`${was.length} cases, ${gone.length} gone`);gone.forEach((n)=>console.log("gone: "+n));process.exit(was.length&&!gone.length?0:1)' "$1" ;;
  judged)
    f=$(grep -lE '^Reviewed: [0-9a-f]{40}' autobuild/reports/TBLK4S12*.md 2> /dev/null | sort | tail -n 1)
    [ -n "$f" ] || { echo 'nobody has written `Reviewed: <commit>`: the review on Fable is missing'; exit 1; }
    c=$(sed -nE 's/^Reviewed: ([0-9a-f]{40}).*/\1/p' "$f" | head -n 1); grep -q '^Verdict: pass' "$f" && git cat-file -e "$c^{commit}" || { echo "$f does not say Verdict: pass on a commit that is here"; exit 1; }
    d=$(git diff --name-only "$c" -- "${ACCESS[@]}"; git ls-files -o --exclude-standard -- "${ACCESS[@]}")
    [ -z "$d" ] && { echo "$f holds for this code"; exit 0; }
    printf 'changed since %s, to be read on Fable before the merge:\n%s\n' "$c" "$d"; exit 1 ;;
  access) printf '%s\n' "${ACCESS[@]}" ;;
  accepted)
    code=$(git log -1 --format=%ct HEAD -- packages apps tools e2e templates package.json pnpm-lock.yaml); bad=0
    for id in "$@"; do
      said=$(node -e 'const [id,t]=process.argv.slice(1);const r=JSON.parse(require("fs").readFileSync("docs/acceptance/suites.json","utf8")).find((s)=>s.id===id);process.stdout.write(!r||Date.parse(r.at)<1000*t?"old":r.result==="pass"?"pass":r.timedOut?"time":"fail")' "$id" "$code")
      if [ "$said" = time ]; then
        if [ "$id" = test:e2e ]; then ran e2e-1 && ran e2e-2 && ran e2e-3; else ran "${id//:/-}"; fi && said='pass (alone, to its end)'
      fi
      echo "$id: $said"; case $said in pass*) ;; *) bad=1 ;; esac
    done
    exit $bad ;;
  run) run "$1" "$2" ;;
  lane) lane && echo 'nobody of the lane waits for a machine' ;;
  publish) publish "$1" ;;
  await)
    until=$(( $(date +%s) + 6600 )); misses=0
    while :; do
      # A run appears some seconds after the push, and GitHub may not answer now and then.
      whole; c=$?; if [ $c = 2 ]; then misses=$((misses + 1)); [ $misses -lt 5 ] && c=3; else misses=0; fi
      [ $c = 3 ] && [ "$(date +%s)" -lt $until ] || break; sleep "${TBLK4_LOOK:-90}"
    done
    [ $c = 5 ] && echo 'the local way: cancel that run, then run whole'; exit $c ;;
  *) echo "unknown: $what"; exit 2 ;;
esac
