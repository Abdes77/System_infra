#!/bin/bash
# Samples for `ready` and `github` of autobuild/steps/t17o-checks.mjs, in a throw-away repository with a
# stand-in for `gh`. Every bad sample is refused. Those printed as `refused` pass once the one condition
# they are for is taken out of the check; those printed as `ok ... exit 1` are shown only as refused.
# Usage: bash autobuild/stack-check-t17o/ready-github-samples.sh   (from the repository; needs no database, no network)
R=$(git rev-parse --show-toplevel); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT; bad=0
cd "$D"; git init -q -b base; git config user.email t@example.invalid; git config user.name t; git config commit.gpgsign false
H=autobuild/steps/t17o-checks.mjs; mkdir -p autobuild/steps autobuild/reports .tmp docs tools/accept .github/workflows packages/server/src/invoicing; echo .tmp > .gitignore
cp "$R/tools/accept/suites.json" tools/accept/; cp "$R/.github/workflows/ci.yml" .github/workflows/; echo x > packages/server/src/invoicing/credit.ts
# The needs of a step are not tried here: each step waits for one file that is there.
sed -E "s/^  (T17OS[0-9a-z]+): (WRITES|ALL|D_TABLES|D_STORE|\[.*\]),$/  \1: ['invoicingCredit'],/" "$R/$H" > .tmp/good.mjs
echo '{"steps":[{"id":"T17OS04"},{"id":"T17OS08"},{"id":"T17OS21"}]}' > autobuild/plan.json
c() { echo "$1" > "$2"; git add -A; git commit -qm "$1"; git rev-parse HEAD; }
join() { git merge -q --no-ff -m "$1" "$2"; git rev-parse HEAD; } # a merge named $1 of $2
# main: M1, M2, M3 (T15I closed in it), and MN that is not merged here. T15I: I1, then I2 on M2, then I3.
M1=$(c m1 m)
git checkout -q -b t15i; I1=$(c i1 i)
git checkout -q -b main "$M1"; M2=$(c m2 m)
git checkout -q t15i; join "T15I merge: main $M2" main >/dev/null; I2=$(c i2 i); I3=$(c i3 i)
git checkout -q main; join "Merge pull request of T15I" "$I2" >/dev/null; mkdir -p autobuild/archive/T15I; M3=$(c m3 autobuild/archive/T15I/x)
MN=$(c mn m); git update-ref refs/remotes/origin/main "$MN"
git checkout -q -b line "$M1"; NONE=$(c "T17OS01: own" own)
FIRST=$(join "T17O: merge of T15I at ${I1:0:10}" "$I1"); LINE=$(join "T17O closing line: merge of T15I at ${I2:0:10}, as settled" "$I2")
STEP=$(c "T17OS04: a step" a); CLOSED=$(join "T17O: merge of main ${M3:0:10}" "$M3")
git checkout -q -b liar "$FIRST"; LIAR=$(join "T17O: merge of T15I at ${I1:0:10}" "$I2") # it holds I2 and says I1

mutate() { # takes the one line with $1 out of the check
  python3 - "$1" "$H" <<'P'
import sys
s=open(sys.argv[2]).read(); a=[l for l in s.split('\n') if sys.argv[1] in l]
assert len(a)==1, (sys.argv[1], len(a))
open(sys.argv[2],'w').write(s.replace(a[0]+'\n',''))
P
}
said() { tr '\n' ' ' < .tmp/out | cut -c1-230; }
# judge <wanted> <name> <condition whose absence lets it pass, or empty> <command that runs the sample; its word 1 is the condition>
judge() {
  local want=$1 name=$2 cond=$3; shift 3; "$@" ""; local r=$? s; s=$(said)
  if [ $r != "$want" ]; then echo "WRONG   $name: exit $r, wanted $want: $s"; bad=1; return; fi
  if [ -z "$cond" ]; then echo "ok      $name: exit $r"; echo "          $s"; return; fi
  "$@" "$cond"
  if [ $? = 0 ]; then echo "refused $name (passes without its condition)"; else echo "WRONG   $name: refused also without its condition: $(said)"; bad=1; fi
  echo "          $s"
}

# ---------- ready ----------
rdy() { # <commit checked out> <step> <text after "Refreshed against: "> <condition>
  git checkout -q -f "$1"; mkdir -p autobuild/steps; cp .tmp/good.mjs $H; [ -n "$4" ] && mutate "$4"
  printf '# a brief\n\nRefreshed against: %s\n' "$3" > "autobuild/steps/$2.md"
  node $H ready "$2" > .tmp/out 2>&1; local r=$?; git clean -qfd; return $r
}
N='the newest merged here is ${newest}: compare'; O="'--is-ancestor', sha, 'origin/main'"; A='does not hold T15I ${newest}'; X='T15I is closed in the main merged here'
judge 0 "ready: the newest T15I and a merged main" "" rdy "$LINE" T17OS08 "T15I ${I2:0:10} (main ${M2:0:10})"
judge 0 "ready: the same, own commits after the merge" "" rdy "$STEP" T17OS08 "T15I $I2 (main $M2)"
judge 0 "ready: a main that holds the newest T15I" "" rdy "$CLOSED" T17OS08 "main $M3"
judge 0 "ready: T17OS04 on an older T15I that is merged" "" rdy "$STEP" T17OS04 "T15I $I1 (main $M1)"
judge 0 "ready: T17OS21 on a main with T15I archived" "" rdy "$CLOSED" T17OS21 "main $M3"
judge 1 "ready: an older T15I that is merged too" "$N" rdy "$LINE" T17OS08 "T15I ${I1:0:10} (main ${M2:0:10})"
judge 1 "ready: a newer T15I that is not merged" "" rdy "$LINE" T17OS08 "T15I $I3 (main $M2)"
judge 1 "ready: an own commit in the place of T15I's" "$N" rdy "$STEP" T17OS08 "T15I $STEP (main $M2)"
git update-ref refs/remotes/origin/main "$M2" # as long as T15I is not in main
judge 1 "ready: T15I's commit in the place of main's" "$O" rdy "$LINE" T17OS08 "T15I $I2 (main $I1)"
git update-ref refs/remotes/origin/main "$MN"
judge 1 "ready: an own commit in the place of main's" "$O" rdy "$LINE" T17OS08 "T15I $I2 (main $NONE)"
judge 1 "ready: the two swapped" "" rdy "$LINE" T17OS08 "T15I $M2 (main $I2)"
judge 1 "ready: a main that is not merged" "" rdy "$LINE" T17OS08 "T15I $I2 (main $MN)"
judge 1 "ready: a main from before the newest T15I, T15I not named" "$A" rdy "$LINE" T17OS08 "main $M2"
judge 1 "ready: T15I named though the merged main holds it closed" "$X" rdy "$CLOSED" T17OS08 "T15I $I2 (main $M2)"
judge 1 "ready: no merge of T15I" "" rdy "$NONE" T17OS08 "T15I $I2 (main $M1)"
judge 1 "ready: a merge that names another commit than it holds" "" rdy "$LIAR" T17OS08 "T15I $I1 (main $M2)"
judge 1 "ready: T17OS04 on a main that is none" "$O" rdy "$LINE" T17OS04 "T15I $I2 (main $NONE)"
git checkout -q -f "$CLOSED"; git checkout -q -b own; OWN=$(c "own commit with the archive" a)
judge 1 "ready: T17OS21 on an own commit that has the archive" "$O" rdy "$OWN" T17OS21 "main $OWN"
judge 1 "ready: not refreshed" "" rdy "$LINE" T17OS08 "not yet"
git update-ref -d refs/remotes/origin/main
judge 1 "ready: origin/main is not fetched" "" rdy "$LINE" T17OS08 "T15I $I2 (main $M2)"
git update-ref refs/remotes/origin/main "$MN"

# ---------- github ----------
git checkout -q -f "$STEP"; SHA=$STEP; mkdir -p .tmp/bin; export PATH="$D/.tmp/bin:$PATH" GH_DIR="$D/.tmp"
cat > .tmp/bin/gh <<'G'
#!/bin/bash
case "$2" in */runs\?*) cat "$GH_DIR/runs.json";; */logs) cat "$GH_DIR/log";; */jobs\?*) cat "$GH_DIR/jobs.json";; *) echo "unknown $2" >&2; exit 1;; esac
G
chmod +x .tmp/bin/gh
GREEN="static tests_(1) tests_(2) tests_(3) tests_(4) tests_(5) tests_(6) tests_(7) tests_(8) verify browser_(1) browser_(2) browser_(3) second-factor e2e migrate=skipped deploy=skipped"
tree() { GIT_INDEX_FILE=.tmp/i git read-tree "$1"; GIT_INDEX_FILE=.tmp/i git rm -rqf --cached --ignore-unmatch autobuild docs; GIT_INDEX_FILE=.tmp/i git write-tree; rm -f .tmp/i; }
TREE=$(tree "$SHA")
hub() { # <runs, the newest last: conclusion[:attempt]> <jobs> <words> <what else> <condition>
  git checkout -q -f "$SHA"; rm -rf .tmp/*.log .tmp/verify-counts; mkdir -p autobuild/steps .tmp/verify-counts; echo old > .tmp/verify-counts/x; cp .tmp/good.mjs $H
  python3 - "$1" "$2" <<'P'
import json,sys
runs=[]
for n,word in enumerate(sys.argv[1].split(),1):
    end,_,attempt=word.partition(':')
    done=end!='pending'
    runs.append(dict(id=100+n,run_number=n,status='completed' if done else 'in_progress',conclusion=end if done else None,run_attempt=int(attempt or 1),run_started_at='2026-12-30T10:00:00Z',updated_at='2026-12-30T10:20:00Z'))
jobs=[]
for n,word in enumerate(sys.argv[2].split()):
    name,_,end=word.partition('=')
    jobs.append(dict(id=n+1,name=name.replace('_',' '),conclusion=end or 'success'))
json.dump(dict(workflow_runs=runs),open('.tmp/runs.json','w')); json.dump(dict(jobs=jobs,total_count=len(jobs)),open('.tmp/jobs.json','w'))
P
  echo "HEAD is now at Merge $SHA into $M1" > .tmp/log
  case "$4" in
    red) printf 'tree %s\nx\nexit 1 in 7 s\n' "$TREE" > .tmp/T17OS08-verify.log;;
    otherred) printf 'tree %s\nx\nexit 1 in 7 s\n' "$TREE" > .tmp/T17OS10-verify-red1.log;;
    elsewhere) printf 'tree %s\nx\nexit 1 in 7 s\n' "$(tree "$M1")" > .tmp/T17OS08-verify.log;;
    newjob) printf '  extra:\n    runs-on: ubuntu-24.04\n' >> .github/workflows/ci.yml; git add -A .github; git commit -qm ci;;
    twolists) sed -i 's/^        shard: \[1, 2, 3\]$/&\n        os: [a, b]/' .github/workflows/ci.yml; git add -A .github; git commit -qm ci;;
  esac
  local was=$SHA; if [ "$4" = newjob ] || [ "$4" = twolists ]; then sed -i "s/$was/$(git rev-parse HEAD)/" .tmp/log; fi
  [ -n "$5" ] && mutate "$5"
  node $H github T17OS08 $3 > .tmp/out 2>&1; local r=$?
  if [ $r = 0 ] && [ -e .tmp/verify-counts ]; then echo "the counts of an earlier step are still there" > .tmp/out; r=3; fi
  if [ $r = 0 ]; then
    [ "$(head -1 .tmp/T17OS08-verify.log)" = "tree $TREE" ] || [ "$4" = newjob ] || r=4
    mkdir -p autobuild/reports; printf 'STATUS: DONE\nVerify: exit 0 in 1200 s\n' > autobuild/reports/T17OS08.md
    node $H verified T17OS08 >> .tmp/out 2>&1 || r=5
  fi
  git clean -qfd; return $r
}
L='`the local run in ${file}`'; G='...older.filter('; J='the run has no job'
judge 0 "github: every job green" "" hub success "$GREEN" "" ""
judge 0 "github: a green run before it" "" hub "success success" "$GREEN" "" ""
judge 0 "github: a red local run of other content" "" hub success "$GREEN" "" elsewhere
judge 0 "github: an older red run, and again" "" hub "failure success" "$GREEN" again ""
judge 0 "github: a red local run, and again" "" hub success "$GREEN" again red
judge 1 "github: the job second-factor is not there" "$J" hub success "${GREEN/second-factor /}" "" ""
judge 1 "github: the job second-factor is red" "" hub success "${GREEN/second-factor/second-factor=failure}" "" ""
judge 1 "github: the job second-factor is skipped" "" hub success "${GREEN/second-factor/second-factor=skipped}" "" ""
judge 1 "github: one part of the tests is not there" "$J" hub success "${GREEN/tests_(8) /}" "" ""
judge 1 "github: a job that is new in ci.yml is not there" "$J" hub success "$GREEN" "" newjob
judge 0 "github: a job that is new in ci.yml is green" "" hub success "$GREEN extra" "" newjob
judge 1 "github: a list in ci.yml it cannot read" "" hub success "$GREEN" "" twolists
judge 1 "github: an older red run of the same commit" "$G" hub "failure success" "$GREEN" "" ""
judge 1 "github: an older run that was cancelled" "$G" hub "success cancelled success" "$GREEN" "" ""
judge 1 "github: a red local run of the same content" "$L" hub success "$GREEN" "" red
judge 1 "github: the same under another name" "$L" hub success "$GREEN" "" otherred
judge 1 "github: a newer red run, and again" "" hub "success failure" "$GREEN" again ""
judge 1 "github: a run still going, and again" "" hub "success pending" "$GREEN" again ""
judge 1 "github: a second attempt, and again" "" hub "success:2" "$GREEN" again ""
judge 1 "github: no run" "" hub "" "$GREEN" "" ""
judge 1 "github: a word it does not know" "" hub success "$GREEN" anew ""
judge 3 "github: without its line the old counts stay" "" hub success "$GREEN" "" "" "rmSync(join(root, COUNTS)"
[ $bad = 0 ] && echo "samples ok" || { echo "samples: some are wrong"; exit 1; }
