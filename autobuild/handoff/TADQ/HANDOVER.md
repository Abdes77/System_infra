# TADQ: Google Business Profile, facts for plans

Branch `claude/final-build-tadq-d` (a copy of `claude/final-build-tadq` from 3e0c037c9; the old one gets no push), from main 2e056ed73. Taken over by chain D on 29 December; reports to session_01Mqro99bdfY6PbkSeyZdbo5. No pull request from here.
Where the run stands is `autobuild/state.json` (`node autobuild/ab.mjs status`); each step has its report in `autobuild/reports/`.

## How to go on

- A new session on this branch: `node autobuild/ab.mjs takeover`, then `autobuild/ORCHESTRATOR.md` from "Start".
- The run is paused with "waits for TADS in main". Never `next` before that: a wrongly issued S07 uses up its only rescue.
- When main has `autobuild/archive/TADS/`: merge main, resume; S07 corrects the briefs of S08 to S15.
- Correct the plan or a brief only while no step is issued: `pause` before the gate of a review, then change, commit, `replan`,
  `resume`. A commit made while a step is issued counts as that step's change and fails its gate (S01, attempt 1).
- No build runs on Fable; where the tool offers it, use opus at high. Fable is for S12 only.
- A full verify takes 46 to 49 minutes here, and needs the container to itself.

## Where it stands (parked 29 December 2026, waits for TADS)

- Closed, reviewed and pushed: S01, S02, S03a, S03b, S04, S05, S06 (7 of 16). The free half is done.
- S06 closed with its review's repair in the code: full run exit 0 in 2829 s, 106,661 passed, 63 skipped, no test changed. The final review is
  `autobuild/reports/TADQS06.review.md`; its findings are low and none is repaired. `S06.patch` and `S06.review.draft.md` beside this file are history.
- The plan was corrected after S06 (no step was issued): the clean job runs every 12 hours instead of once a day (TADQS08 builds it, with the tests of a lost run and of a lost
  day; KAD47 allows 15,000 scheduled runs), and the corrections S06 asked for in the briefs of S08, S09 and S14. S10 has the new figure too. Reason in `docs/DECISIONS.md`.
- `main` is not merged: its `4117a9995` was the head on 29 December and has no `autobuild/archive/TADS/`.
- Next: when TADS is in `main`, merge `main`, `resume`, `next` (S07). Not before.

## Known


- The state rules are section 3 of `autobuild/steps/TADQ-common.md`; 196 frozen cases in
  `packages/server/test/advertising/business-profile/cases/`.
- The two keeper test files (9bd16328a) were taken in S03a after its first full run met the time-out of `store-answer.test.ts`.
  Main has the keeper's repairs 5 since f4948a84c: at the merge take main's files.
- `defineJob({ account })` is not in the main this branch stands on: the clean job wants `records`, the reading job `waits` (S07 sets them).
- No screen and no row in `autobuild/UI_DEFERRED.md`: the line "For the screens:" of S06's report was sent to the chain session on 29 December.
- The hourly check-in is `trig_01WpEomipYqGZyMfvgaQYa39`, switched off while parked (the first session's was `trig_018KL9CpXbTmffkXhB7KNGCE`).
- The board tool of this branch fails (its file is over 1 MiB); main has the repair since pull request 237.
