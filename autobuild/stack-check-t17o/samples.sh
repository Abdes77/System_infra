#!/bin/bash
# Samples for the stack rule of autobuild/steps/t17o-checks.mjs `verified`, in a throw-away repository.
# Each bad sample is refused by the check, and passes (so the sample is real) once its condition is taken out.
# Usage: bash autobuild/stack-check-t17o/samples.sh   (from the root of the repository; needs no database)
R=$(git rev-parse --show-toplevel); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT; bad=0
cd "$D"; git init -q -b line; git config user.email t@example.invalid; git config user.name t; git config commit.gpgsign false
mkdir -p autobuild/steps autobuild/reports autobuild/reviews-pending .tmp docs tools/accept; echo .tmp > .gitignore
cp "$R/tools/accept/suites.json" tools/accept/; cp "$R/autobuild/plan.json" autobuild/; cp "$R/autobuild/steps/t17o-checks.mjs" "$D/.tmp/good.mjs"
c() { echo "$1" > "$2"; git add -A; git commit -qm "$1"; git rev-parse HEAD; }
BASE=$(c base a); A=$(c step8 a); B=$(c step10 b); C=$(c step11 c)
git checkout -q -b other "$A"; X=$(c x x); git checkout -q -b repaired "$B"; REP=$(c repair c2)
git checkout -q -b merged "$B"; git merge -q --no-ff -m merge other; ME=$(c after d); git checkout -q line
tree() { GIT_INDEX_FILE=.tmp/i git read-tree "$1"; GIT_INDEX_FILE=.tmp/i git rm -rqf --cached --ignore-unmatch autobuild docs; GIT_INDEX_FILE=.tmp/i git write-tree; rm -f .tmp/i; }
# sample <wanted> <name> <commit checked out> <tree of the run> <end of the log> <Stack> <Step commit> <review> [dirty] [mutation of the check]
one() { # answers the exit code of the check
  git checkout -q "$3"; printf 'tree %s\nx\n%s\n' "$4" "$5" > .tmp/T17OS08-verify.log
  { echo "STATUS: DONE"; echo "Verify: exit 0 in 5 s"; [ -n "$6" ] && echo "Stack: $6"; [ -n "$7" ] && echo "Step commit: $7"; } > autobuild/reports/T17OS08.md
  [ "$8" = none ] || printf "$8" > autobuild/reviews-pending/T17OS08.review.md
  [ -n "$9" ] && echo dirty >> a
  cp .tmp/good.mjs autobuild/steps/t17o-checks.mjs
  if [ -n "${10}" ]; then python3 - "${10}" <<'P'
import sys
p='autobuild/steps/t17o-checks.mjs'; s=open(p).read(); a=[l for l in s.split('\n') if sys.argv[1] in l]
assert len(a)==1, (sys.argv[1], len(a))
open(p,'w').write(s.replace(a[0]+'\n',''))
P
  fi
  node autobuild/steps/t17o-checks.mjs verified T17OS08 > .tmp/out 2>&1; r=$?
  git checkout -q -- .; rm -f autobuild/reports/T17OS08.md autobuild/reviews-pending/T17OS08.review.md autobuild/steps/t17o-checks.mjs; return $r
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
E0="exit 0 in 5 s"; TC=$(tree "$C"); OKA="Verdict: approved. No must.\nReviewed: $A\n"
sample 0 "the step's own run, no stack" "$C" "$TC" "$E0" "" "" none
sample 0 "a step of a stack, reviewed" "$A" "$TC" "$E0" "$C" "$A" "$OKA"
sample 1 "no Stack line" "$A" "$TC" "$E0" "" "" "$OKA"
sample 1 "a red run" "$A" "$TC" "exit 1 in 5 s" "$C" "$A" "$OKA"
sample 1 "a run stopped half-way" "$A" "$TC" "verify: pnpm test" "$C" "$A" "$OKA"
sample 1 "a stack that does not hold the step" "$X" "$TC" "$E0" "$C" "$X" "Verdict: approved\nReviewed: $X\n" "" "is not a commit the stack"
sample 1 "a merge between step and stack" "$A" "$(tree "$ME")" "$E0" "$ME" "$A" "$OKA" "" "something is merged between"
sample 1 "a run made before the last repair" "$A" "$(tree "$B")" "$E0" "$REP" "$A" "$OKA" "" "the run is not one of the code of"
sample 1 "a run of other code than the named commit" "$A" "$TC" "$E0" "$B" "$A" "$OKA" "" "the run is not one of the code of"
sample 1 "a file changed since the step's commit" "$A" "$TC" "$E0" "$C" "$A" "$OKA" dirty "the code is not that of the step"
sample 1 "the code of another commit of the stack" "$B" "$TC" "$E0" "$C" "$A" "$OKA" "" "the code is not that of the step"
sample 1 "no review" "$A" "$TC" "$E0" "$C" "$A" none
sample 1 "a review that asks for changes" "$A" "$TC" "$E0" "$C" "$A" "Verdict: changes needed\nReviewed: $A\n" "" 'has no line "Verdict: approved"'
sample 1 "a preliminary review" "$A" "$TC" "$E0" "$C" "$A" "Verdict: preliminary, approved by reading\nReviewed: $A\n" "" 'has no line "Verdict: approved"'
sample 1 "a review of another commit" "$A" "$TC" "$E0" "$C" "$A" "Verdict: approved\nReviewed: $B\n" "" "does not say \"Reviewed:"
sample 1 "two Stack lines" "$A" "$TC" "$E0" "$C
Stack: $B" "$A" "$OKA"
sample 1 "a short commit id" "$A" "$TC" "$E0" "${C:0:12}" "$A" "$OKA"
sample 1 "an unknown commit" "$A" "$TC" "$E0" 0123456789012345678901234567890123456789 "$A" "$OKA"
[ $bad = 0 ] && echo "samples ok" || { echo "samples: some are wrong"; exit 1; }
