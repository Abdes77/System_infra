# TADQ: Google Business Profile, facts for plans

Branch `claude/final-build-tadq`, from main 2e056ed73. Reports to the chain session of chain E. No pull request from here.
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

## Known

- The state rules are section 3 of `autobuild/steps/TADQ-common.md`; 196 frozen cases in
  `packages/server/test/advertising/business-profile/cases/`.
- The two keeper test files (9bd16328a) were taken in S03a after its first full run met the time-out of `store-answer.test.ts`.
  Main has the keeper's repairs 5 since f4948a84c: at the merge take main's files.
- `defineJob({ account })` is not in the main this branch stands on: the clean job wants `records`, the reading job `waits` (S07 sets them).
- No screen and no row in `autobuild/UI_DEFERRED.md`: the line "For the screens:" of S06's report goes to the chain session.
