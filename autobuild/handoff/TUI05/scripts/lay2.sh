# lay2.sh <wt from> <a> <b> <message> [author stays]: lays diff a..b of a worktree on the current one, DECISIONS lines appended
S=/tmp/claude-0/s/916307151214/scratchpad; EX=(':!docs/DECISIONS.md' ':!autobuild/steps' ':!autobuild/plan.json' ':!autobuild/state.json' ':!autobuild/ahead' ':!autobuild/handoff' ':!autobuild/FABLE_OWED.md')
git -C $S/$1 diff --binary $2 $3 -- . "${EX[@]}" | git apply --index -3 2>&1 | grep -iE "conflict|error"
git -C $S/$1 diff -U0 $2 $3 -- docs/DECISIONS.md | grep '^+- ' | sed 's/^+//' | while IFS= read -r l; do grep -qxF -- "$l" docs/DECISIONS.md || printf '%s\n' "$l" >> docs/DECISIONS.md; done
git add -A; git status --short | grep '^U' ; git commit -q --no-verify -m "local only: $4"; git log --oneline -1 | cat
