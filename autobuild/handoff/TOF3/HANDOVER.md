# TOF3: hand-over

Chain E builds the whole track on `claude/final-build-tof3-e` (taken over from chain F's plan,
`abf9c8081d`). Base: TOF1S06aa, `fcc87d3c56`. Plan: `autobuild/plan.json`, briefs `autobuild/steps/TOF3S*.md`.
Migration `4201_offers.sql` was changed in place at the base: a local database made before is made anew.

| Step | State | Waits for |
| --- | --- | --- |
| S01 | **done**, reviewed, its gate green (`autobuild/reports/TOF3S01.md`) | nothing |
| S02 | waits | TOF1S08 (the page of offers with versions), which waits for TOF1S06b |
| S03 | cut in two: **a**, the database (`4242`), is being built; **b**, the server and KOF5, waits | b: TOF1S09a (the part with `signup.ts`), TOF2S06 (reviewed, on `claude/final-build-tof2-e`) |
| S04 to S08 | wait | the whole of TOF1 and TOF2 |
| S09 to S11 | wait | also the second part of TUI26 (S04b, S06) and TOF1's `5998`; the numbers 6190 to 6199 are given |
| S12 | waits | all |

Owed: one whole run over S01 and the next reviewed steps, on GitHub through the one draft pull request (order 1031). `running.test.ts` once more when 5990 and 5998 are in this branch.
