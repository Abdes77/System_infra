# TADQ: Google Business Profile, facts for plans

Branch `claude/final-build-tadq`, from main 2e056ed73. Reports to the chain session of chain E, since 25 December 11:16 UTC session_01LiNex3EWvEKm6pVDSwp3dq (board lines 878, 888). No pull request from here.
Where the run stands is `autobuild/state.json` (`node autobuild/ab.mjs status`); each step has its report in `autobuild/reports/`.

## How to go on

- A new session on this branch: `node autobuild/ab.mjs takeover`, then `autobuild/ORCHESTRATOR.md` from "Start".
- Free steps, main alone: S01, S02, S03a, S03b, S04, S05, S06. S06's gate issues nothing: run
  `node autobuild/ab.mjs pause "waits for TADS in main"`, never `next`. A wrongly issued S07 uses up its only rescue.
- When main has `autobuild/archive/TADS/`: merge main, resume; S07 corrects the briefs of S08 to S15.
- Correct the plan or a brief only while no step is issued: `pause` before the gate of a review, then change, commit, `replan`,
  `resume`. A commit made while a step is issued counts as that step's change and fails its gate (S01, attempt 1).
- No build runs on Fable; where the tool offers it, use opus at high. Fable is for S12 only.
- A full verify takes 46 to 49 minutes here, and needs the container to itself.

## Where it stands (parked 25 December 2026, 15:00 UTC)

- Closed, reviewed and pushed: S01, S02, S03a, S03b, S04, S05 (6 of 16).
- **S06 is built and pushed** (full verify exit 0, 106,720 tests, its gate passed), and **its review is not closed**. The review found one serious fault and
  repaired it: a profile of a trial closed by the billing could reach 30 days and 2 hours, over Google's limit; now at most 29 days 11 hours.
  The repair is **not in the branch's code**: it is `S06.patch` beside this file, and the review's draft is `S06.review.draft.md`.
- Tested with the patch: the step's tests (415), `packages/server-admin` (2,085 passed, 8 skipped), typecheck, lint, check, scope. The full run was **red**: 1 failed,
  106,660 passed, `packages/server/test/isolation/experiments.test.ts` "TAB1 attack 6", a known chance red of main (board, order 741); alone it passed 3 of 3.

## To close S06

1. New container: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`. New session: `node autobuild/ab.mjs takeover`.
2. `git apply autobuild/handoff/TADQ/S06.patch`. Commit nothing by hand: the review's gate does.
3. `node autobuild/steps/tadq-checks.mjs full TADQS06` (about 50 minutes, nothing beside it) until it is green without any change to a test; put its line `Verify: exit 0 in <s> s`
   into `autobuild/reports/TADQS06.md` in place of the old one.
4. The final `autobuild/reports/TADQS06.review.md` from the draft, by the reviewer or a fresh one on opus at high.
5. `node autobuild/ab.mjs gate --wait 540` while the run is still paused; it closes S06 and issues nothing. (To run an agent for the review first, `resume` and `next`.)
6. Then the pause's reason is "waits for TADS in main". Send the chain session the line "For the screens:" of `autobuild/reports/TADQS06.md`; it is owed.

## Corrections of the plan that wait (only when no step is issued, then `replan`)

- From S06's report, "Plan changes needed:": corrections for S08, S09 and S14.
- From S06's review, not repaired: when an **open** tenant's daily clean run is lost for a whole day, its row reaches day 30. To decide before S07 (proposal: the clean job
  runs twice a day, with a test of one lost run); read from the code, not tested.

## Known


- The state rules are section 3 of `autobuild/steps/TADQ-common.md`; 196 frozen cases in
  `packages/server/test/advertising/business-profile/cases/`.
- The two keeper test files (9bd16328a) were taken in S03a after its first full run met the time-out of `store-answer.test.ts`.
  Main has the keeper's repairs 5 since f4948a84c: at the merge take main's files.
- `defineJob({ account })` is not in the main this branch stands on: the clean job wants `records`, the reading job `waits` (S07 sets them).
- No screen and no row in `autobuild/UI_DEFERRED.md`: the line "For the screens:" of S06's report goes to the chain session.
- The hourly check-in of the first session is `trig_018KL9CpXbTmffkXhB7KNGCE`, disabled while parked.
- The board tool of this branch fails (its file is over 1 MiB); main has the repair since pull request 237.
