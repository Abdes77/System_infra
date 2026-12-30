#!/bin/bash
# Samples for the stack rule of autobuild/steps/t17o-checks.mjs `verified`, in a throw-away repository.
# Every bad sample is refused. Those printed as `refused` pass once the one condition they are for is taken
# out of the check; those printed as `ok ... exit 1` are shown only as refused.
# Usage: bash autobuild/stack-check-t17o/samples.sh   (from the root of the repository; needs no database)
R=$(git rev-parse --show-toplevel); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT; bad=0
cd "$D"; git init -q -b line; git config user.email t@example.invalid; git config user.name t; git config commit.gpgsign false
mkdir -p autobuild/steps autobuild/reports autobuild/reviews-pending .tmp docs tools/accept; echo .tmp > .gitignore
cp "$R/tools/accept/suites.json" tools/accept/; cp "$R/autobuild/plan.json" autobuild/; cp "$R/autobuild/steps/t17o-checks.mjs" "$D/.tmp/good.mjs"
c() { echo "$1" > "$2"; git add -A; git commit -qm "$1"; git rev-parse HEAD; }
mkdir -p docs/contracts; echo c > docs/contracts/x.md; echo b > autobuild/steps/T17OS08.md
BASE=$(c base a); A=$(c "T17OS08: a" a); P=$(c "T17O closing line: p" p); B=$(c "T17OS10: b" b); C=$(c "T17OS11: c" c)
git checkout -q -b other "$A"; X=$(c "T17OS08: x" x); git checkout -q -b repaired "$C"; REP=$(c "repair of T17OS08" c2)
git checkout -q -b hidden "$C"; HI=$(c "T17O closing line: hidden repair" a); git checkout -q -b twice "$C"; TW=$(c "T17OS08: repair" c2); git checkout -q -b reverted "$C"; git revert --no-edit "$A" >/dev/null; RV=$(git rev-parse HEAD)
git checkout -q -b merged "$B"; git merge -q --no-ff -m "T17O closing line: merge" other; ME=$(c "T17OS11: after" d); git checkout -q line
tree() { GIT_INDEX_FILE=.tmp/i git read-tree "$1"; GIT_INDEX_FILE=.tmp/i git rm -rqf --cached --ignore-unmatch autobuild docs; GIT_INDEX_FILE=.tmp/i git write-tree; rm -f .tmp/i; }
# sample <wanted> <name> <commit checked out> <tree of the run> <end of the log> <Stack> <Step commit> <review> [dirty] [mutation of the check]
one() { # answers the exit code of the check
  git checkout -q "$3"; printf 'tree %s\nx\n%s\n' "$4" "$5" > .tmp/T17OS08-verify.log
  { echo "STATUS: DONE"; echo "Verify: exit 0 in 5 s"; [ -n "$6" ] && echo "Stack: $6"; [ -n "$7" ] && echo "Step commit: $7"; } > autobuild/reports/T17OS08.md
  [ "$8" = none ] || printf "$8" > autobuild/reviews-pending/T17OS08.review.md
  if [ -n "$TOP" ]; then git update-ref refs/stack/t17o "$TOP"; elif [ -n "$6" ] && [ "$TOP" != "" -o -z "$NOREF" ]; then git update-ref refs/stack/t17o "$(git rev-parse -q --verify "${6%%$'\n'*}^{commit}" || echo "$C")"; else git update-ref -d refs/stack/t17o; fi
  case "$9" in code) echo dirty >> a;; contract) echo dirty >> docs/contracts/x.md;; newcontract) echo n > docs/contracts/new.md;; brief) echo dirty >> autobuild/steps/T17OS08.md;; list) echo dirty >> docs/list.md;;
    second) echo no > autobuild/reviews-pending/T17OS08.repair.review.md;;
    oldred) printf 'tree %s\nx\nexit 1 in 7 s\n' "$(tree "$3")" > .tmp/T17OS08-verify-red1.log;;
    red) printf 'tree %s\nx\nexit 1 in 7 s\n' "$(tree "$3")" > .tmp/T17OS10-verify.log;; esac
  cp .tmp/good.mjs autobuild/steps/t17o-checks.mjs
  if [ -n "${10}" ]; then python3 - "${10}" <<'P'
import sys
p='autobuild/steps/t17o-checks.mjs'; s=open(p).read(); a=[l for l in s.split('\n') if sys.argv[1] in l]
assert len(a)==1, (sys.argv[1], len(a))
open(p,'w').write(s.replace(a[0]+'\n',''))
P
  fi
  node autobuild/steps/t17o-checks.mjs verified T17OS08 > .tmp/out 2>&1; r=$?
  git checkout -q -- .; rm -f .tmp/T17OS10-verify.log .tmp/T17OS08-verify-red1.log autobuild/reviews-pending/T17OS08.repair.review.md docs/contracts/new.md docs/list.md autobuild/reports/T17OS08.md autobuild/reviews-pending/T17OS08.review.md autobuild/steps/t17o-checks.mjs; return $r
}
sample() { # as `one`, the wanted code first; the last word names the condition whose absence lets it pass
  local want=$1; one "" "$2" "$3" "$4" "$5" "$6" "$7" "$8" "$9"; local r=$?
  local said; said=$(sed 's/; \.tmp\/T17OS08-review.*//' .tmp/out | cut -c1-190)
  if [ $r != "$want" ]; then echo "WRONG   $2: exit $r, wanted $want: $said"; bad=1; return; fi
  if [ -z "${10}" ]; then echo "ok      $2: exit $r"; echo "          $said"; return; fi
  one "" "$2" "$3" "$4" "$5" "$6" "$7" "$8" "$9" "${10}"; local m=$?
  if [ $m = 0 ]; then echo "refused $2 (passes without its condition)"; else echo "WRONG   $2: refused also without its condition: $(cut -c1-190 .tmp/out)"; bad=1; fi
  echo "          $said"
}
E0="exit 0 in 5 s"; TC=$(tree "$C"); OKA="Verdict: approved. No must.\nReviewed: $A approved\n"; V='last "Reviewed:" line of'; T="the stack's last commit is now"; N="above \${step} there is more"; K="contracts or briefs differ"
sample 0 "the step's own run, no stack" "$C" "$TC" "$E0" "" "" none
sample 0 "a step of a stack, reviewed" "$A" "$TC" "$E0" "$C" "$A" "$OKA"
sample 0 "changes asked for, then repaired and approved" "$A" "$TC" "$E0" "$C" "$A" "Reviewed: $B changes needed\n$OKA"
sample 0 "a shared list that differs" "$A" "$TC" "$E0" "$C" "$A" "$OKA" list
sample 1 "no Stack line" "$A" "$TC" "$E0" "" "" "$OKA"
sample 1 "a red run" "$A" "$TC" "exit 1 in 5 s" "$C" "$A" "$OKA"
sample 1 "a run stopped half-way" "$A" "$TC" "verify: pnpm test" "$C" "$A" "$OKA"
sample 1 "a stack that does not hold the step" "$X" "$TC" "$E0" "$C" "$X" "Reviewed: $X approved\n"
sample 1 "a merge between step and stack" "$A" "$(tree "$ME")" "$E0" "$ME" "$A" "$OKA" "" "something is merged between"
TOP=$REP; sample 1 "a repair above the named commit" "$A" "$TC" "$E0" "$C" "$A" "$OKA" "" "$T"
TOP=$ME; sample 1 "a stack made anew, the old one named" "$A" "$TC" "$E0" "$C" "$A" "$OKA" "" "$T"
TOP=; NOREF=1; sample 1 "no ref of the stack" "$A" "$TC" "$E0" "$C" "$A" "$OKA" "" "$T"; NOREF=
sample 1 "a repair on top instead of in its step" "$A" "$(tree "$REP")" "$E0" "$REP" "$A" "$OKA" "" "$N"
sample 1 "two commits for one step" "$A" "$(tree "$TW")" "$E0" "$TW" "$A" "$OKA" "" "$N"
sample 1 "a step reverted above" "$A" "$(tree "$RV")" "$E0" "$RV" "$A" "$OKA" "" "$N"
sample 1 "the commit of another step" "$B" "$TC" "$E0" "$C" "$B" "Reviewed: $B approved\n" "" 'is not named "'
sample 1 "a run made before the last repair" "$A" "$(tree "$B")" "$E0" "$C" "$A" "$OKA" "" "the run is not one of the code of"
sample 1 "code changed since the step's commit" "$A" "$TC" "$E0" "$C" "$A" "$OKA" code "the code is not that of the step"
sample 1 "the code of another commit of the stack" "$B" "$TC" "$E0" "$C" "$A" "$OKA" "" "the code is not that of the step"
sample 1 "a contract changed after the review" "$A" "$TC" "$E0" "$C" "$A" "$OKA" contract "$K"
sample 1 "a new contract document" "$A" "$TC" "$E0" "$C" "$A" "$OKA" newcontract "$K"
sample 1 "a changed brief" "$A" "$TC" "$E0" "$C" "$A" "$OKA" brief "$K"
sample 1 "a red run of the step's own code" "$A" "$TC" "$E0" "$C" "$A" "$OKA" red "own code was red"
sample 1 "a red run under another name" "$A" "$TC" "$E0" "$C" "$A" "$OKA" oldred "own code was red"
sample 1 "a repair named as a closing line" "$A" "$(tree "$HI")" "$E0" "$HI" "$A" "$OKA" "" "a closing line above"
sample 1 "a verdict after the approval" "$A" "$TC" "$E0" "$C" "$A" "$OKA\n**Verdict: withdrawn**\n" "" 'has a verdict after its last'
sample 1 "a later line Reviewed again" "$A" "$TC" "$E0" "$C" "$A" "$OKA\nReviewed again: changes needed\n" "" "$V"
sample 1 "a second review in a file of its own" "$A" "$TC" "$E0" "$C" "$A" "$OKA" second "is a second review"
sample 1 "no review" "$A" "$TC" "$E0" "$C" "$A" none
sample 1 "approved, then changes asked for" "$A" "$TC" "$E0" "$C" "$A" "$OKA\nVerdict: changes needed\nReviewed: $A changes needed\n" "" "$V"
sample 1 "approved, then withdrawn in bold" "$A" "$TC" "$E0" "$C" "$A" "$OKA\n**Reviewed: $A withdrawn**\n" "" "$V"
sample 1 "approved on a condition" "$A" "$TC" "$E0" "$C" "$A" "Reviewed: $A approved after the two musts are repaired\n" "" "$V"
sample 1 "a preliminary review" "$A" "$TC" "$E0" "$C" "$A" "Verdict: preliminary, approved by reading\n"
sample 1 "a preliminary word on the right commit" "$A" "$TC" "$E0" "$C" "$A" "Reviewed: $A preliminary, approved by reading\n" "" "$V"
sample 1 "a review of another commit" "$A" "$TC" "$E0" "$C" "$A" "Reviewed: $B approved\n" "" "$V"
sample 1 "two Stack lines" "$A" "$TC" "$E0" "$C
Stack: $B" "$A" "$OKA"
sample 1 "a short commit id" "$A" "$TC" "$E0" "${C:0:12}" "$A" "$OKA"
sample 1 "an unknown commit" "$A" "$TC" "$E0" 0123456789012345678901234567890123456789 "$A" "$OKA"
sed -i "s/'T17OS08', 'T17OS10'/'T17OS10'/" .tmp/good.mjs
sample 1 "a step that is not on the list" "$A" "$TC" "$E0" "$C" "$A" "$OKA"
[ $bad = 0 ] && echo "samples ok" || { echo "samples: some are wrong"; exit 1; }
