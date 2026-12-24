# TUI17: steps built ahead of their turn

`TUI17.tar.gz` keeps work that was built in side worktrees and waits for its gate and its review. It is not reviewed.

- `S<step>.patch`: one step each, made with `git diff --binary`. Order of the lines they were built in:
  S01 (in this branch), S02a, S02b, S03a, S05, S03b, S07, S08; S04, S13 after S05; S15a, S15b after S05; S06 after S03a and S05.
  They meet in `docs/DECISIONS.md`, the two locale files and `packages/runtime/test/inbox/provider.test.tsx`: keep both sides.
- `integrated.patch`: S02b to S15b with the reviews of S03a and S05 together, on the merge of main c61fee73c, conflicts settled, typecheck passes.
- `S<step>.review.patch`: repairs and report of an independent review made ahead.
- `briefs.py`: additions to the briefs in `autobuild/steps/`, applied once S01 is through its review, then `node autobuild/ab.mjs replan`.
- `ui-sideeffects/`: the bundle reports of orders 163 and 164; they go to `autobuild/archive/TUI17/reports/` at the closing.

The folder is deleted when the last of these steps is in.
