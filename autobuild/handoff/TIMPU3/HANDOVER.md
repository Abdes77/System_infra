# TIMPU3: where it rests (30 December 2026)

6 of 8 steps are closed, reviewed and pushed (TIMPU3S01 to TIMPU3S05B). The run is paused. This folder is deleted when the track closes.

## Next

1. The run is between two steps: merge main now, if there is a newer one, never in an open step (order 1199). Then `pnpm install`, and `node autobuild/ab.mjs resume`.
2. In autobuild/steps/TIMPU3S07.md add, then `replan`: no check covers `measureBands`, so the sizes command (`intake-extract-picture-sizes.ts`) is run once on the stand-in in the acceptance, and before a paid live run (review of TIMPU3S05B).
3. `node autobuild/ab.mjs next` gives TIMPU3S06. Its unproven draft: `git apply --3way autobuild/handoff/TIMPU3/TIMPU3S06.patch && git reset -q`; add the lines for docs/DECISIONS.md and autobuild/FABLE_OWED.md out of TIMPU3S06-NOTES.md. Give its builder those notes: findings, probes, what was not run. Still due there: attack 3 by the letter of the brief (model-unchanged.test.ts against the old code). No vitest has run on the draft.
4. Then TIMPU3S07, and the closing by CHAIN.md, step 6.

## Waiting for others

- `hiddenText`: do not switch it live until chain D's session says that the last repair is in main.
- Band overlap of 150 rows: commit 0561ce59a9 of claude/final-build-timpur. In the merge that brings it: `LIMITS.bandOverlapRows` = 150, and `expect.lost` out of picture-scan-03 and picture-scan-11. Until then a live run fails both whatever the model does.
- A full verify took 92 minutes here on 30 December (61 before).
