# TIMPS: hand-over, 1 January 2027, 02:50 UTC

Parked by chain E (board order 1343). Work goes on from 5 January (chains A, C, D) or 7 January, 21:00 UTC (chain E's account).
Branch `claude/final-build-timps-e`, from `claude/final-build-timps` at d38aece367. Its head is the commit that holds this file; the last code is edda0f61c7 (review of S12a). Main 2efc83bb8f is merged in. No pull request yet. The run is paused in `autobuild/state.json`.

## Closed, 16 of 19, each reviewed

S01, S02, S03, S07a, S06, S07, S04, S05, S08b, S08a, S09, S08, S09b, S10b, **S10**, **S12a**.

- After the merge of main the preview leaves default values to the import's dry check (6525813c23; reviewed with S10).
- S10: KIMP4 (seeds 1 to 3, 100 stops each) 0 lost, 0 doubled. KIMP5: 100,000 records in 15.9 min (target 60), preview 10.4 s (target 10 min), on 4 CPUs with PostgreSQL's fsync off. Both were measured **before** the repairs of S12a changed the load, so S13a measures them again.
- S12a: the whole track was reviewed on Fable at 77d23010b1 (`autobuild/reports/TIMPSS12a.fable.md`) and its repairs on Fable at 62c187dab8: no MUST open. K1 0 leaks, K2 100 % (the gate's runs, on the reviewed code). Not read on Fable yet: the change of `known.ts` in edda0f61c7; the review after the small repair covers it.
- The contract of preview, load and report is unchanged. A load can now end with the error code `quota_exceeded` (a plain text in the contract): the screens' tracks need a sentence for it.

## Half built

Nothing. The small repair of `NEXT-REPAIR.md` is described, not begun.

## Next, in this order

1. `git fetch --unshallow origin` if the clone is shallow. Merge main (07ecfa14fa or newer), `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, typecheck, lint, check.
2. `NEXT-REPAIR.md`: one builder, then one short review on Fable.
3. **The whole run that is due** (the third step since S09b's): open the track's DRAFT pull request and let GitHub run it on the pushed head, at most one run. Last whole run: S09b's, exit 0, 172,743 tests.
4. Only then, in the session that takes over: own check-in, `node autobuild/ab.mjs takeover --lean`, `watchdog <id>`, `resume`, `start`: S13a. Takeover comes AFTER the commits of 1 and 2: it takes the guard's copy of the protected files anew. A commit to a protected path (S13a protects `packages` and `autobuild/steps`) between the issue of a step and its gate is taken for the builder's and put back; that cost S12a an attempt.
   The range a gate prints for a review may begin before a merge of main: give the reviewer the step's own commit instead.
   S13a measures KIMP4 and KIMP5 again, and should run KIMP5 once with `limits.enforce` on.
5. S11 only when TIMPS2 is in main: else pause and tell the chain session. Its brief has the test owed by both tracks.
6. S13: the closing whole run on merged main, then READY.

## For READY

- Quota, asked by the chain session: several loads at once did end above the limit (6 records at 5, tried); repaired, each batch asks again. Left: a waiting `upsert` import that is not a load's is not counted.
- Not measured: an import that updates existing records; the speed on a database with fsync on.
- There are points for the chain session that stand in no file. Chain E has them (repairs 20).

## Waits for a person

`packages/server/test/intake/zz-review.test.ts`, a scratch file of S10b's reviewer: a safety check refused its deletion, so it stays where it is and is named in READY. Harmless.
