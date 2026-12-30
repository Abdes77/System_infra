# T15U: hand-over, chain A, 30 December 2026, 04:25 UTC

- Session `016VpDmo9WGWiaf1V2PbLP4o`, branch `claude/final-build-t15u-f-a`. Push only there.
- 9 of 20 steps done. T15US05a (the job gate, repair of KINB9) is a step of its own since the replan of 29 December.
- Merged: T15I `faa02365d`, main `287ac68c80` (merge 5, head `5b83abce39`; `autobuild/reports/T15Umerge5.md`, `.review.md`). Tested by folder, green; its whole run comes with the GitHub run of T15US06.
- Going on: `node autobuild/ab.mjs start`. T15US06 and T15US07 have finished drafts in `autobuild/wip/T15U` (their briefs say how to take them).
- Gates (board order 1031): the build's gate commits and pushes; then every job of the draft pull request must be green on that commit; the line `Verify: GitHub, every job green on <40-digit sha>` goes into the step's `.review.md`; then the review's gate.
  At most one run per track; a run that waits over 20 minutes for a machine is cancelled and the verify runs locally.
- Open: findings T15U-F1 (T15I) and T15U-F2 (KINB9: measure over the next runs) in `autobuild/FINDINGS.md`.
- Chain C's T15R and chain A's T15N wait for this track (T15US05, 07, 09).
