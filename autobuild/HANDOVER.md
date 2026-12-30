# TS6B: hand-over (chain A, 29 December 2026)

Chain A runs this track on claude/final-build-ts6b-f-a (a copy of chain F's branch), session_016VpDmp4CZjarB4QvfcVe9H, check-in trig_01ETatC7oaAka9Kx1CdorHN3 (minute 15).

- Done and reviewed: TS6BS01 to TS6BS14c (22 of 25 steps); draft pull request 303 (GitHub's run takes the place of the local full verify, order 1031; cancel own runs that are not needed).
- Main 5067f0a71, 13d894911, 79c123d8e and e7da8fba1 are joined (autobuild/reports/TS6BmergeMain*.md). The loop goes on at TS6BS14d. Merge main only while the run is paused between two steps: the merge brings plan files, which the gate guards during a step.
- The briefs, plan.json and the check `suites` already fit the joined tree (briefs-6 is in).
- The security review is owed on Fable before the track lands (FABLE_OWED.md), over the whole track with TS6BS14c, TS6BS14d and the merge.
- Order and traps: autobuild/steps/ORCHESTRATOR_NOTES.md. Not yet deployed anywhere.
- K1 and K2 may miss their suite's time with every case passed: order 327 holds.
