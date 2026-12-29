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
- 22:09 UTC: attempt 2 ended BLOCKED on the contradiction; the plan was then changed by `replan` as chain F's session decided. T15US05 is
  issued again with that one test exempted; its brief says how. After it: gate, independent review from `ad7087a1c`, one line to chain F.

## Paused 25 December 2026, 22:12 UTC, for the weekly limit (goes on by itself after 31 December, 13:00 UTC)

- Chain F's session: no agent, builder or review before then; an hourly check-in is answered with one word.
- T15US05 is issued (attempt 1 after the replan). The builder was stopped on purpose, after it had made the one allowed edit in
  `tools/seed/template-intake.test.ts`; its closing checks had not ended and it had written no report. **Not gated, not reviewed.**
- The full verify of attempt 1 ran on this same code tree (checked at 22:11 UTC). Its log `.tmp/T15US05-verify.log` is not in git; from it:

```
tree 788436f68b2c2653581ae05b3fa22c5a5a2ee998
 Test Files  3142 passed | 37 skipped (3179)
      Tests  141123 passed | 84 skipped (141207)
   Duration  6698.95s (tests 77%, import 21%, environment 1%, transform 1%)
exit 0 in 6703 s
```

- To go on: `node autobuild/ab.mjs resume`, `next`, start the printed builder (it finds the edit made, and still owes the brief's checks and the report; earlier
  reports: `git show cacff8fe7:autobuild/reports/T15US05.md`). When the container is new, `.tmp` is gone and the full verify has to run
  again: it took 6703 s here against 1756 s for T15US04, for a reason nobody has looked into.
- Then: gate, the one independent review from `ad7087a1c` (isolation and guards), the head to chain F, the merge of main (`c235e15c79` or newer),
  T15US06, T15US07.

## Chain A, 29 December 2026, 12:25 UTC (the pause above is over)

- Session `016VpDmo9WGWiaf1V2PbLP4o` on branch `claude/final-build-t15u-f-a`. Push only there.
- Order of work: merge main `5067f0a71` first (START_29DEC, point 3) while the run is still `paused`, with its independent review; then
  `node autobuild/ab.mjs resume`, `next`: T15US05 (its one full verify runs on the merged head), its review, T15US06 and on.
- T15US09, 11 and 12 wait for T15IS09, T15IS13 and T15IS12 of track T15I (branch `claude/final-build-t15i-f-a`).
