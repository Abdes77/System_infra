# TIMPU3: where it rests (30 December 2026)

Closed and pushed: 7 of 8 steps (TIMPU3S01 to TIMPU3S06). Half built: TIMPU3S07, only a draft of its documents. The run is paused between two steps. This folder is deleted when the track closes.

## Owed

- **The review of TIMPU3S06 was cut short by the usage limit.** Not looked at: estimate.ts, bundle.ts, picture-pages.ts, picture-request.ts, model.ts, large parts of extract.ts, model-files.ts beyond its changed lines (TIMPU3S06.review.md). It repaired two faults in `withDoubt` (join.ts) and `repair` (picture-loop.ts); nobody has read those repairs since. Before the track closes, an agent that did not see the work reads both (opus, high).
- No full verify has covered these two repairs; the one of TIMPU3S07 does.

## Next

1. Merge main first (between two steps, order 1199), `pnpm install`, `pnpm db:setup`.
2. If TIMPUR's repair (pull request 331) is in main and the chain session confirms it: `hiddenText` may go live (page-source.ts hands on what `drawCuts` says), and the overlap: `LIMITS.bandOverlapRows` = 150, `expect.lost` out of picture-scan-03 and picture-scan-11. That is code: a step of its own before TIMPU3S07 (plan.json, `replan`), with a build, a full verify and a review. The owed reading above can be done in that review.
3. `node autobuild/ab.mjs resume`, `next`: TIMPU3S07. Its draft: `git apply --3way autobuild/handoff/TIMPU3/TIMPU3S07.patch && git reset -q`; blanks and doubts in TIMPU3S07-NOTES.md. It was written before TIMPU3S06 ended: correct it by TIMPU3S06.md and TIMPU3S06.review.md, and by point 2 if that came first; measure the ceiling figures again.
4. The closing by CHAIN.md, step 6.

A full verify takes about 90 minutes here since the merge of 30 December.
