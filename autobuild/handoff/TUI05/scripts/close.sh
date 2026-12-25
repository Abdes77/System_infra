#!/bin/bash
# close.sh <worktree> <seconds> <proof dir> <Sxx>...: bring in, gate, file the review, gate; stops at the first deviation
S=/tmp/claude-0/s/916307151214/scratchpad; W=$1; sec=$2; P=$3; shift 3; cd /home/user/System_infra
want(){ grep -q "\"action\": \"$1\"" $S/gate.out && grep -q "\"id\": \"TUI05$2\"" $S/gate.out; }
pass(){ grep -q '"result": "pass"' $S/gate.out || { echo "STOP: gate of $1"; head -c 3000 $S/gate.out; exit 1; }; grep -E '"(progress|seconds|push|flaky_checks)"' $S/gate.out | head -4 | tr -d '\n'; echo; }
for n in "$@"; do
  node autobuild/ab.mjs next > $S/next.out 2>&1; grep -q "\"action\": \"build\"" $S/next.out && grep -q "\"id\": \"TUI05$n\"" $S/next.out || { echo "STOP: next is not the build of $n"; head -c 400 $S/next.out; exit 1; }
  echo "== $n build"; bash $S/bring.sh $n $W $sec $P || exit 1; bash $S/gate.sh >/dev/null; pass "$n build"
  node autobuild/ab.mjs next > $S/next.out 2>&1; grep -q '"action": "review"' $S/next.out || { echo "STOP: no review issued for $n"; head -c 400 $S/next.out; exit 1; }
  echo "== $n review"; bash $S/review-in.sh $n $W $(git -C $S/$W log --format=%H --grep="^local only: $n$" -1) || exit 1; [ "$n" = "${PAUSE:-}" ] && node autobuild/ab.mjs pause "merge of main" | head -c 200; bash $S/gate.sh >/dev/null; pass "$n review"
done
git status -sb | head -3; git log --oneline -8 | cat
