# T15U: hand-over, 25 December 2026, 21:26 UTC

- Branch `claude/final-build-t15u-f`. Merged: T15I `757f40282`, main `67c333883`; the merge review is approved
  (`autobuild/reports/T15Umerge3.review.md`). Seven of 19 steps are done. No full `pnpm verify` has finished on the merged head.
- The draft of T15US05 (first saved as a patch in 951ab66edc): the builder's work on T15US05 (migrations 1540 and 1544, template fields, tests), made against
  `ad7087a1c5`. **Unreviewed.** T15N must not build on it.
- 21:56 UTC: the builder finished, its full verify ended with exit 0 (6703 s). The gate then **failed attempt 1**: the builder had
  changed `tools/seed/template-intake.test.ts`, which is protected for the step (`City` now matches the new company field
  `city`; the edit is in local commit `5d9a81e3b3` and is one line: `['City', 'text', null]` to `['City', 'text', 'city']`).
  The gate put the file back, so that test is red with the draft. Attempt 2 is issued, not started. Settle by the rules of
  `autobuild/PLANNING.md` on `protect` (a reviewer may correct a protected file, named in the report).
- If the branch has no `T15US05` commit: apply the patch (`git apply --index`), read the brief `autobuild/steps/T15US05.md`,
  let the step be finished, gated and independently reviewed (isolation and guards), then delete this directory.
- Then merge main `c235e15c79` or newer (T15D with TAS8: a new procedure needs its assistant rule row, docs/HOWTO.md),
  with an independent reading, and go on with T15US06 and T15US07.
- After T15US05, T15US07 and T15US09: one line with the head to the chain F session (T15N waits for them).
- The draft is now also on the branch itself, in the commit "T15US05 draft, NOT reviewed": do not apply the patch again. The step's
  diff for the gate and the reviewer starts at `ad7087a1c`. The branch is red on `tools/seed/template-intake.test.ts` until the chain F
  session has decided about that protected test (asked at 21:57 UTC); attempt 2 is not started.
- **For the coordinator (track session) only, not for a builder:** chain F's session decided at 21:57 UTC that T15US05's protected files leave out exactly that one
  test. `replan` is refused while attempt 2 is open, and the gate undoes a plan changed in the middle of a step. So `T15US05-replan.patch`
  (plan, brief with chain F's conditions, DECISIONS line) is applied only when attempt 2 has ended BLOCKED or failed into the rescue phase:
  `git apply` it, `node autobuild/ab.mjs validate`, commit, `node autobuild/ab.mjs replan`, `next`. Until then nothing is exempted.
