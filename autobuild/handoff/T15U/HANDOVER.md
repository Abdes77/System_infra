# T15U: hand-over, 25 December 2026, 21:26 UTC

- Branch `claude/final-build-t15u-f`. Merged: T15I `757f40282`, main `67c333883`; the merge review is approved
  (`autobuild/reports/T15Umerge3.review.md`). Seven of 19 steps are done. No full `pnpm verify` has finished on the merged head.
- `T15US05.draft.patch`: the builder's work on T15US05 (migrations 1540 and 1544, template fields, tests), made against
  `ad7087a1c5`. **Unreviewed, not gated, its full verify had not ended.** T15N must not build on it.
- If the branch has no `T15US05` commit: apply the patch (`git apply --index`), read the brief `autobuild/steps/T15US05.md`,
  let the step be finished, gated and independently reviewed (isolation and guards), then delete this directory.
- Then merge main `c235e15c79` or newer (T15D with TAS8: a new procedure needs its assistant rule row, docs/HOWTO.md),
  with an independent reading, and go on with T15US06 and T15US07.
- After T15US05, T15US07 and T15US09: one line with the head to the chain F session (T15N waits for them).
