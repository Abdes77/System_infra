STATUS: DONE

# TVSP2S07 · What is left, by cause, towards two whole verify runs of at most 850 s

**The 850 s target is missed**: 872.7 s cold, 899.8 s warm. Every test passes in all six runs. The bound is used up (6 of 6 runs, 10 of 10 files), and the brief says a missed target does not block the step then.

**What happened with runs 3 and 4.** They ran on one tree and were meant as the final pair (819.8 s cold, 770.4 s warm, both under the target). The split run after them failed on a flaky test, which I had to repair. That changed the tree, so runs 5 and 6 became the final pair, and only they decide the target. In the first attempt `s07-report.mjs` refused run 4 for standing on the same tree as run 3, and the step ended `BLOCKED` on that alone. The coordinator has since corrected the check: it accepts a cold and warm pair that a later repair replaced (line "TVSP2, check of step TVSP2S07" in `docs/DECISIONS.md`). This second attempt changed no code and took no run; the tree is still that of runs 5 and 6 (`94c51b4f7953`).

## Whole runs

Verify run 1: 950.7 s | log .tmp/tvsp2/s07-verify-1.log | tenants 0 | db 24.8 MB | cold
Verify run 2: 812.1 s | log .tmp/tvsp2/s07-verify-2.log | tenants 0 | db 24.6 MB | cold
Verify run 3: 819.8 s | log .tmp/tvsp2/s07-verify-3.log | tenants 0 | db 24.5 MB | cold
Verify run 4: 770.4 s | log .tmp/tvsp2/s07-verify-4.log | tenants 0 | db 24.7 MB | warm
Verify run 5: 872.7 s | log .tmp/tvsp2/s07-verify-5.log | tenants 0 | db 24.7 MB | cold
Verify run 6: 899.8 s | log .tmp/tvsp2/s07-verify-6.log | tenants 0 | db 24.8 MB | warm

Target: missed, 872.7 s cold and 899.8 s warm; left: the tests' own time, 1,858 s summed over all files in run 5. Chain A's files hold 326 s of it (`packages/server/test/isolation/` 227 s, the other named files 99 s), `index-plan`, the permission matrices and `builder-grants` 117 s, the inbox 105 s, the restore tests 96 s, the frozen contract tests 48 s, the two `node-alone` files 35 s (they run last, with two workers idle), and the other 1,358 files 1,131 s, under a second each on average.

- Run 1 is the tree before any change. Run 2 has the first ten repairs, runs 3 and 4 a shorter keep time for connections, runs 5 and 6 the repaired flaky test in place of the `k1.test.ts` change.
- **The machine's speed varies more than what is missing.** Between runs 4 and 6 only `prune-test-tenants.test.ts` (0.5 s longer) and `k1.test.ts` (1.3 s longer) differ, yet run 6 took 129 s more and the median file 16 % more.
- **I did not find the cause of that.** A fixed piece of CPU work took the same time before run 5 and before run 6 (1.04 and 1.03 s), and a disk sync afterwards took about 50 µs. Nothing I looked at had piled up between runs.
- **So the gain of this step is not proven by whole runs.** Cold runs read 950.7 s before and 812.1, 819.8 and 872.7 s after, on a machine that moves by about 100 s by itself. What is proven are the times per file below.

test:split: 984 s | passed, over its 960 s limit
test:legacy: 204 s | passed, limit 250 s

- Both are on the final tree. Three split readings: 898 s (keep time 1 s), 976 s (failed, see the flaky test), 984 s. The gate runs split in three shards of 960 s each.
- The brief asks for split's slowest files to be repaired when it is over 960 s. The bound of ten files was used up by then.
- Connections in split, sampled every 2 s: at most 75 of the server's 100 on the final tree.

## Repairs

Times are the file alone, unless said otherwise.

Repaired: packages/db/src/testing.ts: `createTestTenant`, `purgeTenant` and `grantTenantFeature` opened 2 to 4 connections for each of a run's 2,500 or so tenants -> one connection per role and database, kept for 200 ms after its last use, inside this file only (time for ten new tenants), 0.11 s -> 0.02 s
Repaired: packages/records/test/index-fill.test.ts: every seeded record was a transaction of its own -> the same records with `insertRawRecords`, 500 to a change, 10.36 s -> 7.24 s
Repaired: packages/records/test/index-end-to-end.test.ts: every seeded record was a transaction of its own -> the same records with `insertRawRecords`, 7.63 s -> 4.62 s
Repaired: tools/records/test/index-fill-step.test.ts: every seeded record was a transaction of its own -> the same records with `insertRawRecords`, 4.56 s -> 2.72 s
Repaired: packages/records/test/formula/load.test.ts: every seeded record was a transaction of its own -> the same records with `insertRawRecords`, 3.57 s -> 1.85 s
Repaired: packages/server/test/procedures/support.ts: each CRM workspace compared the whole template again and signed its five members in one after another -> the template version is asked once per worker, the five sign in side by side (time for one workspace), 0.22 s -> 0.15 s
Repaired: packages/server/test/inbox/support.ts: each inbox tenant seeded the template again -> the same version, asked once per worker (`ingest.test.ts`, median of three readings each, taken in turn), 10.31 s -> 9.14 s
Repaired: packages/jobs/test/rebuild.test.ts: slept 4 s until a delayed event was due -> that event and its pointer move back by the same 4 s in the database, one row each, checked, 4.76 s -> 1.02 s
Repaired: packages/jobs/test/run.test.ts: slept 2.5 s past the expiry of a fetched job -> `scratch.age(id, 2.5)`, as in TVSP2S05, 5.06 s -> 2.80 s
Repaired: tools/db/prune-test-tenants.test.ts: flaky, a sign-in of any other test file deletes the expired codes this file plants -> each code has a twin that shows such a sweep, and the reading is then taken again, 19.45 s -> 19.94 s

- **The flaky test.** "deleteOldTestRows refuses each case too, …" failed in the second split run, and the next case failed on the rows it left. The race is older than this step. With a sweep every 0.4 s the old file fails in the same two cases; the new one passed 3 of 3. No assertion changed. Full output: `.tmp/tvsp2/s07-split-final-failed.log`.
- **New helper.** `insertRawRecords` in `packages/records/src/testing.ts` serves four of the repairs. `raw-records.test.ts` compares its rows with those of `insertRawRecord`, column by column.
- **`withConn` is unchanged.** Its frozen contract says it closes its connection, and tests that ask what a fresh session sees rely on that.
- **Keep time.** With 1 s, split reached 89 of 100 connections, up to 13 of them kept ones, so I shortened it to 200 ms.

events.test.ts: never failed; its 14 tests passed in all six runs, 0.6 to 0.9 s.

## Done when

- `node autobuild/checks/s07-report.mjs`: run on this report as the last action; it reads the target as missed.
- `guards`, `loosening` (`flags 0 -> 0`), `scripts` and `layout-frozen`: ok, run again in this attempt. `vitest.config.ts` is unchanged.
- `count.mjs --compare tools/test/count-baseline.json` on runs 5 and 6: exit 0, additions only.
- `sensitive-k ok: K1 and K2 at target, coverage not below the measured one` (first attempt, same tree).
- Typecheck, lint, check and every test on the final tree: runs 5 and 6, 57,632 passed, 48 skipped.
- `docs/DECISIONS.md` ends with twelve `- TVSP2S07:` lines.
- `clean-db.mjs` ran last, before this report.
- Left to the gate: the ordinary, split and legacy shards.

Changed product files: packages/db/src/testing.ts, packages/records/src/testing.ts (both test helpers; no product code imports them)
Changed sensitive files: packages/db/src/testing.ts, packages/records/src/testing.ts, packages/db/test/kept-conn.test.ts, packages/records/test/raw-records.test.ts, packages/records/test/index-fill.test.ts, packages/records/test/index-end-to-end.test.ts, packages/records/test/formula/load.test.ts

Two new test files prove the new helpers: `packages/db/test/kept-conn.test.ts` and `packages/records/test/raw-records.test.ts`. No source of tenant isolation, sign-in or permissions changed.

Deviations:
- **More long runs than the six logs.** To find causes I also ran vitest alone: once over every project, once over the node projects, and several single projects and shards. None was a `pnpm verify`, and none is counted as a reading.
- Split and legacy were taken three times instead of once, because the tree changed after the first and the second.
- An eleventh repair, `tools/kpi/test/k1.test.ts` (5.82 s -> 4.53 s), was taken out again to stay within ten files.
- One shard failed while I had a temporary probe in `packages/db/src/testing.ts`. I had not kept that first output, so I reproduced it: the probe's own `await` caused it. Without the probe the shard passed, and so did 300 rounds of parallel calls timed around the 200 ms close.
- Rule 14: no search; only platform test helpers were changed.

Skipped: none.

For the chain session:
1. **The largest files left are chain A's**: `isolation/procedures.test.ts` 44 s, `worker.test.ts` 26 s and `isolation/jobs.test.ts` 24 s in run 6.
2. **`packages/db/test/records-revert.test.ts`** waits out a 10 s lock timeout of `packages/db/src/records-split.ts` (guarded), as TVSP2S05 noted.
3. **Restore tests slow down as the test database grows.** One capture (`tools/tenant-restore/capture.ts`, guarded) takes 1.7 s on a clean database, 2.3 s after the shared node files and 5.5 s after several runs without a clean-up.
4. **For TVSP2S08:** runs on this machine can differ by 100 s or more on nearly the same tree, so one reading over or under 850 s says little.
