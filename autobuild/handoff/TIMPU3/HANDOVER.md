# TIMPU3: where it rests (30 December 2026)

5 of 8 steps are closed and pushed; the run is paused (`node autobuild/ab.mjs resume`, then `next`: TIMPU3S05B). Its unproven draft is TIMPU3S05B.patch: after `next` run `git apply --3way autobuild/handoff/TIMPU3/TIMPU3S05B.patch && git reset -q`, add the lines below to the end of docs/DECISIONS.md, and give the builder these notes. This folder is deleted when the track closes.

## Notes

- Assertions changed in tools/kpi/test/intake-extract.test.ts: only the brief's four (GUARD_MIN 22 -> 38: 24 text + 14 picture guard cases that are not live-only; shares 95.45 -> 97.37, 95.65 -> 97.44).
- cli.test.ts: added tests only, and `afterAll(endReader)`: picture runs otherwise leave the reading process alive.
- Too few picture documents: KIMP34 is null "not live", not a refusal, so KIMP33 still reads.
- Stand-in sizes (13 s): 896 = 52 turns, 106,046 tokens, 138/142 rows; 448 = 76 turns, 127,541 tokens, 136/142. At 448: scan-03 10/14, scan-11 9/10, scan-14 10/12.
- cli.ts has the same 4 type errors as before (the step's limit is 4).
- Not run: vitest, typecheck/lint/check as a whole, verify, ai:eval, kpi.
- From the review of TIMPU3S05: a live run fails scan-03 and scan-11 whatever the model does until the band overlap is raised (150 rows, track TIMPUR's commit); the loss is ours, not the model's. When it comes: LIMITS.bandOverlapRows, and `expect.lost` out of both cases, in the same merge.
- The draft was written before that review changed intake-extract-picture-checks.ts.

## Lines for docs/DECISIONS.md

- TIMPU3S05B: without a key the bands of the design stay (`bandRows` 896), as Q40.439 was settled: nothing was measured with a real model, and the stand-in's seconds mean nothing. `intake-extract-picture-sizes.ts --live` compares them with 448 once a key exists (the live run belongs to TIMPU3S07).
- TIMPU3S05B: `GUARD_MIN` of tools/kpi/intake-extract.mjs is 38, not the 36 the brief counts on: the two files hold 24 guard cases of text and 14 of pictures that are not live-only.
- TIMPU3S05B: a live report with picture figures of fewer than 11 scans and photos, or of none of their rows, gives KIMP34 no value ("not live") and is not refused: KIMP33 of the same report is read as before. A report whose figures are not whole numbers is refused, as for KIMP33.
- TIMPU3S05B: the picture runs are kept out of every member `reading` had before; the figures of a row (runs, share passed, tokens, price, seconds) and `cases` count them, since they are cases of the task.
