# TIMPS: hand-over, 30 December 2026, 20:25 UTC

The week's usage reached 94 percent; the track rests until Tuesday 5 January 2027, 21:03 UTC.
Branch `claude/final-build-timps`, main c7222eda3e merged in (typecheck, lint and check green after it).

## Closed, 14 of 19, each reviewed

S01, S02, S03, S07a, S06, S07, S04, S05, S08b, S08a, S09, S08, S09b, S10b.

- The contract of preview, load and report is stable and in use by other tracks (since f8d3c62224). A change of `preview.ts`, `load.ts` or `report.ts` in `packages/api-contract/src/contract/intake` is told to the chain session first.
- S10b holds what TIMPC needs (003d051cbb): an ended and settled load has `counts.objects` for each table and `batch_import_id` null, in one write. TIMPC has the commit.
- Last full run: S09b's, exit 0, 172,743 tests, before main 9a262aa7a4 and c7222eda3e and before S10b. S13 holds the next one.

## Half built

Nothing. S10 was issued and its builder stopped in its first minute, with no change.

## Next, in this order

1. Merge main between two steps, `pnpm install`, migrate, typecheck, lint, check.
2. `node autobuild/ab.mjs resume`, `takeover --lean`, `watchdog trig_01Qs526rWaqzk2uXKLfu5HGG`, `start`: S10 (exactly once, and speed), with its detached run of KIMP4 and KIMP5.
3. S12a (the independent review of rights and isolation), S13a (documents, measurements).
4. S11 only when TIMPS2 is in main: else pause and tell the chain session. S11's brief has the test owed by both tracks: the old preview is refused while an undo runs and after one that stopped half-way.
5. S13: the closing full run on merged main, then "ready".

## Waits for a person

`packages/server/test/intake/zz-review.test.ts` is a scratch file of S10b's reviewer. A safety check refused its delete, so nobody else deleted it either; the owner of the session was asked. Harmless: four tests in a workspace of their own that print. S13a counts it only if it is still there.
