#!/bin/bash
# One full `pnpm verify` on a copy of the present content, in a git worktree of its own, so that no
# agent waits for it and the main tree stays free (TAS12; tried once by the planner).
#
#   verify-apart.sh start <step>     starts it detached and returns at once
#   verify-apart.sh evidence <step>  the gate: ended with 0, and on the code as it is now
#
# The log .tmp/tas12/verify-<step>.log begins with `VERIFY-CODE <hash of the code>` and ends with
# `VERIFY-END exit <n> in <s> s`. Nothing is committed on the branch: the copy is a loose commit of a
# second index. The test databases are shared, so nothing else may run tests meanwhile. A run is not
# repeated on content that passed.
set -u
SELF=$(realpath "$0")
TREE=$(git rev-parse --show-toplevel) || exit 1
APART=${TMPDIR:-/tmp}/tas12-verify
MODE=${1:-}
STEP=${2:?the step id}
OUT=$TREE/.tmp/tas12
LOG=$OUT/verify-$STEP.log
INDEX=$OUT/index-$STEP
cd "$TREE" && mkdir -p "$OUT" || exit 1

# The whole content into a second index; the first is only copied, for its times of files.
index() {
  cp "$(git rev-parse --git-path index)" "$INDEX" && GIT_INDEX_FILE=$INDEX git add -A
}
# The hash of what the tests, the types and the build read. Documents and reports may change after.
code() {
  GIT_INDEX_FILE=$INDEX git ls-files -s -- packages apps e2e templates tools contracts patches \
    ':(top,glob)*.json' ':(top,glob)*.ts' ':(top,glob)*.yaml' ':(top,glob).*' \
    ':!tools/accept/suites.json' ':!tools/test/count-baseline.json' | git hash-object --stdin
}

case $MODE in
  start)
    index || exit 1
    CODE=$(code)
    if grep -qs "^VERIFY-CODE $CODE\$" "$LOG" && grep -qs '^VERIFY-END exit 0' "$LOG"; then
      echo "already passed on this content: $LOG"
      exit 0
    fi
    COMMIT=$(git commit-tree -p HEAD -m "$STEP: content of the full verify" \
      "$(GIT_INDEX_FILE=$INDEX git write-tree)") || exit 1
    rm -f "$INDEX"
    git worktree remove --force "$APART" 2>/dev/null
    rm -rf "$APART"
    git worktree prune
    echo "VERIFY-CODE $CODE" > "$LOG"
    setsid nohup bash "$SELF" run "$STEP" "$COMMIT" > /dev/null 2>&1 &
    echo "started; the log is $LOG"
    ;;
  run)
    FROM=$(date +%s)
    {
      git worktree add --quiet --detach "$APART" "$3" && cd "$APART" &&
        pnpm install --frozen-lockfile --offline --silent &&
        { pg_ctlcluster 16 main start 2>/dev/null; pnpm verify; }
    } >> "$LOG" 2>&1
    EXIT=$?
    echo "VERIFY-END exit $EXIT in $(($(date +%s) - FROM)) s" >> "$LOG"
    # Its reports of the tests, for the count of them; the copy itself goes.
    rm -rf "$OUT/reports-$STEP" && cp -r "$APART/.tmp/verify" "$OUT/reports-$STEP" 2>/dev/null
    cd "$TREE" && git worktree remove --force "$APART"
    ;;
  evidence)
    grep -qE '^Verify: exit 0' "autobuild/reports/$STEP.md" ||
      { echo "the report lacks its line \"Verify: exit 0 in <n> s\""; exit 1; }
    # A review may repair; the next full verify (the next step's, or the acceptance) proves that.
    [ -s "autobuild/reports/$STEP.review.md" ] && exit 0
    grep -qs '^VERIFY-END exit 0' "$LOG" || { echo "no full pnpm verify with exit 0 in $LOG"; exit 1; }
    index || exit 1
    CODE=$(code)
    rm -f "$INDEX"
    grep -qs "^VERIFY-CODE $CODE\$" "$LOG" || { echo 'code changed after the full verify'; exit 1; }
    ;;
  *)
    echo 'usage: verify-apart.sh start|evidence <step>'
    exit 2
    ;;
esac
