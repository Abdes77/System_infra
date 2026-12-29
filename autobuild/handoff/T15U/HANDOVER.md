# T15U: hand-over, chain A, 29 December 2026, 20:30 UTC

- Session `016VpDmo9WGWiaf1V2PbLP4o`, branch `claude/final-build-t15u-f-a`. Push only there.
- Merged: main `5067f0a71` (reviewed, `autobuild/reports/T15Umerge4.review.md`). T15US05 is built, gated and reviewed (8 of 19 steps done).
- Going on: `node autobuild/ab.mjs start` prints the next action (T15US06, then 07 and 08).
- Before T15US09: merge T15I's reviewed head (branch `claude/final-build-t15i-f-a`; T15IS09 is there since b2340ae49) and current main, with an
  independent review of the merge. T15US11 waits for T15IS13, T15US12 for T15IS12 (`node autobuild/steps/t15u-checks.mjs waits <step>`).
- Open: findings T15U-F1 and T15U-F2 in `autobuild/FINDINGS.md`, both for T15I and told to its session.
- A full verify takes about 70 minutes here.
- Chain C's T15R waits for this track.
